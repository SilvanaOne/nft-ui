"use client";

import type {
  LaunchNftCollectionStandardAdminParams,
  NftMintTransactionParams,
  NftTransaction,
} from "@silvana-one/api";
import type {
  KeyBackupOutcome,
  KeyBackupRequest,
} from "@/components/launch/KeyBackupDialog";
import type { LaunchBackupArtifacts } from "@/context/launch";
import {
  type MintTransaction,
  buildCollectionLaunchTransaction,
  buildMintTransaction,
  proveTransaction,
} from "@/lib/api";
import {
  type ApiRecoveryAction,
  LOST_OUTCOME_WARNING,
  extractBackendErrorMessage,
  formatAuroError,
} from "@/lib/api-errors";
import { getChainId } from "@/lib/chain";
import { log } from "@/lib/log";
import {
  type LaunchCollectionData,
  buildCollectionDataPayload,
  buildNftDataPayload,
  validateNftPermissionsCombination,
} from "@/lib/token";
import { truncateUtf8Bytes } from "@/lib/validation";
import { getAuroProvider } from "@/lib/wallet";
import {
  type GroupId,
  type UpdateTimelineItemFunction,
  messages,
} from "./messages";
import { renderUnknownOutcomeNotice } from "./mina-tx";

export interface SignedProvePayload {
  tx: NftTransaction;
  signedData: string;
  collectionAddress: string;
  nftAddress: string;
  privateMetadata: string;
  metadataFileName: string;
  encryptedKeysJson?: string;
  keysFileName?: string;
}

export type MintNftResult =
  | {
      success: true;
      jobId: string;
      collectionAddress: string;
      nftAddress: string;
      privateMetadata: string;
      metadataFileName: string;
      encryptedKeysJson?: string;
      keysFileName?: string;
    }
  | {
      success: false;
      error: string;
      signedByUser: boolean;
      cancelled?: boolean;
      rateLimitedLocally?: boolean;
      recoveryAction?: ApiRecoveryAction;
      retrySignedPayload?: SignedProvePayload;
    };

export async function mintNFT(params: {
  data: LaunchCollectionData;
  image: string;
  banner: string | undefined;
  sender: string;
  groupId: GroupId;
  updateTimelineItem: UpdateTimelineItemFunction;
  requestKeyBackup: (request: KeyBackupRequest) => Promise<KeyBackupOutcome>;
  onBackupReady?: (artifacts: LaunchBackupArtifacts) => void;
  onSigned?: () => void;
  isCancelled?: () => boolean;
}): Promise<MintNftResult> {
  const {
    data,
    image,
    banner,
    sender,
    groupId,
    updateTimelineItem,
    requestKeyBackup,
    onBackupReady,
    onSigned,
    isCancelled,
  } = params;
  const { symbol, description, traits, mintType } = data;
  let signedPayload: SignedProvePayload | undefined;

  try {
    const mina = getAuroProvider();
    if (!mina?.sendTransaction) {
      updateTimelineItem({
        groupId,
        update: messages.noAuroWallet,
      });
      return {
        success: false,
        error: "Auro Wallet was not found in this browser.",
        signedByUser: false,
      };
    }

    let reply: MintTransaction | undefined;

    if (mintType === "collection") {
      const collectionName = data.name.trim();
      const masterNftData = buildNftDataPayload({
        nftPermissions: data.nftPermissions,
        owner: sender,
      });
      const permCheck = validateNftPermissionsCombination(masterNftData);
      if (!permCheck.valid) {
        updateTimelineItem({
          groupId,
          update: {
            lineId: "error",
            content: permCheck.error,
            status: "error",
          },
        });
        return {
          success: false,
          error: permCheck.error,
          signedByUser: false,
        };
      }
      const collectionLaunchParams: LaunchNftCollectionStandardAdminParams = {
        txType: "nft:launch",
        collectionName,
        collectionData: buildCollectionDataPayload(data.collectionPermissions),
        sender,
        adminContract: "standard",
        symbol: symbol.trim() || "NFT",
        masterNFT: {
          name: collectionName,
          data: masterNftData,
          metadata: {
            name: collectionName,
            image,
            banner,
            description,
            traits: traits.map((trait) => ({
              key: trait.key.trim(),
              value: trait.value.trim(),
              isPrivate: trait.isPrivate,
              type: "string",
            })),
          },
        },
      };

      const launchReply = await buildCollectionLaunchTransaction(
        collectionLaunchParams
      );
      if (!launchReply.success) {
        log.error("launch_collection_build_failed", {
          message: launchReply.error,
        });
        updateTimelineItem({
          groupId,
          update: {
            lineId: "error",
            content: launchReply.error,
            status: "error",
          },
        });
        return {
          success: false,
          error: launchReply.error,
          signedByUser: false,
          recoveryAction: launchReply.recoveryAction,
        };
      }
      reply = launchReply.tx;
    } else {
      if (!data.collectionAddress) {
        const errorMsg = "Collection address is not set.";
        updateTimelineItem({
          groupId,
          update: { lineId: "error", content: errorMsg, status: "error" },
        });
        return { success: false, error: errorMsg, signedByUser: false };
      }

      const trimmedNftName = data.name.trim();
      const nftData = buildNftDataPayload({
        nftPermissions: data.nftPermissions,
        owner: sender,
      });
      const permCheck = validateNftPermissionsCombination(nftData);
      if (!permCheck.valid) {
        updateTimelineItem({
          groupId,
          update: {
            lineId: "error",
            content: permCheck.error,
            status: "error",
          },
        });
        return {
          success: false,
          error: permCheck.error,
          signedByUser: false,
        };
      }
      const mintParams: NftMintTransactionParams = {
        txType: "nft:mint",
        memo: truncateUtf8Bytes(`mint NFT ${trimmedNftName}`, 32),
        sender,
        collectionAddress: data.collectionAddress,
        nftMintParams: {
          name: trimmedNftName,
          data: nftData,
          metadata: {
            name: trimmedNftName,
            image,
            banner,
            description,
            traits: traits.map((trait) => ({
              key: trait.key.trim(),
              value: trait.value.trim(),
              isPrivate: trait.isPrivate,
              type: "string",
            })),
          },
        },
      };

      const mintReply = await buildMintTransaction(mintParams);
      if (!mintReply.success) {
        log.error("mint_nft_build_failed", { message: mintReply.error });
        updateTimelineItem({
          groupId,
          update: {
            lineId: "error",
            content: mintReply.error,
            status: "error",
          },
        });
        return {
          success: false,
          error: mintReply.error,
          signedByUser: false,
          recoveryAction: mintReply.recoveryAction,
        };
      }
      reply = mintReply.tx;
    }

    if (isCancelled?.()) {
      return {
        success: false,
        error: "Launch cancelled.",
        signedByUser: false,
        cancelled: true,
      };
    }

    updateTimelineItem({
      groupId,
      update: {
        lineId: "txPrepared",
        content:
          mintType === "collection"
            ? "Collection launch transaction built"
            : "NFT mint transaction built",
        status: "success",
      },
    });

    // S7 / D8: Gate wallet signing behind encrypted key backup dialog (or explicit opt-out checkbox)
    updateTimelineItem({
      groupId,
      update: messages.privateKeysSaved,
    });

    const backupOutcome = await requestKeyBackup({
      mintType: reply.mintType,
      collectionAddress: reply.collectionAddress,
      ...(reply.mintType === "nft" ? { nftAddress: reply.nftAddress } : {}),
      privateKeysJson: reply.privateKeys,
      keysFileName: reply.keysFileName,
    });

    if (!backupOutcome.proceed) {
      updateTimelineItem({
        groupId,
        update: {
          lineId: "privateKeysSaved",
          content: "Cancelled before wallet signing.",
          status: "error",
        },
      });
      return {
        success: false,
        error: "Cancelled before wallet signing.",
        signedByUser: false,
        cancelled: true,
      };
    }

    onBackupReady?.({
      encryptedKeysJson: backupOutcome.encryptedKeysJson,
      keysFileName: backupOutcome.keysFileName,
      privateMetadata: reply.privateMetadata,
      metadataFileName: reply.metadataFileName,
    });

    updateTimelineItem({
      groupId,
      update: {
        lineId: "privateKeysSaved",
        content: backupOutcome.downloaded
          ? "Encrypted private-key JSON file downloaded."
          : "Continued without downloading key backup (confirmed by user).",
        status: backupOutcome.downloaded ? "success" : "warning",
      },
    });

    updateTimelineItem({
      groupId,
      update: messages.txSigned,
    });

    const expectedChain = getChainId();
    if (mina.requestNetwork) {
      let currentNetwork: string | undefined;
      try {
        currentNetwork = (await mina.requestNetwork())?.networkID;
      } catch {
        currentNetwork = undefined;
      }
      if (currentNetwork !== expectedChain) {
        const errorMsg = `Please switch Auro Wallet to ${expectedChain} and try again.`;
        updateTimelineItem({
          groupId,
          update: {
            lineId: "txSigned",
            content: errorMsg,
            status: "error",
          },
        });
        return {
          success: false,
          error: errorMsg,
          signedByUser: false,
        };
      }
    }

    const payloads: NftTransaction = { ...reply.tx };
    const walletTx = payloads.walletPayload?.transaction;
    if (!walletTx) {
      const errorMsg = "Backend did not return a signable wallet transaction.";
      updateTimelineItem({
        groupId,
        update: {
          lineId: "txSigned",
          content: errorMsg,
          status: "error",
        },
      });
      return {
        success: false,
        error: errorMsg,
        signedByUser: false,
      };
    }

    let signedData: string | undefined;
    try {
      const txResult = await mina.sendTransaction({
        ...payloads.walletPayload,
        onlySign: true,
        transaction: walletTx,
      });
      signedData = txResult?.signedData;
    } catch (walletErr: unknown) {
      const errorMsg = formatAuroError(walletErr);
      updateTimelineItem({
        groupId,
        update: {
          lineId: "txSigned",
          content: errorMsg,
          status: "error",
        },
      });
      return {
        success: false,
        error: errorMsg,
        signedByUser: false,
      };
    }

    if (!signedData) {
      updateTimelineItem({
        groupId,
        update: messages.noUserSignature,
      });
      return {
        success: false,
        error: "No wallet signature received.",
        signedByUser: false,
      };
    }

    signedPayload = {
      tx: payloads,
      signedData,
      collectionAddress: reply.collectionAddress,
      nftAddress: reply.nftAddress,
      privateMetadata: reply.privateMetadata,
      metadataFileName: reply.metadataFileName,
      encryptedKeysJson: backupOutcome.encryptedKeysJson,
      keysFileName: backupOutcome.keysFileName,
    };
    onSigned?.();

    updateTimelineItem({
      groupId,
      update: {
        lineId: "txSigned",
        content: "Transaction signed in Auro Wallet",
        status: "success",
      },
    });

    updateTimelineItem({
      groupId,
      update: messages.txProved,
    });

    let proveReply: Awaited<ReturnType<typeof proveTransaction>>;
    try {
      proveReply = await proveTransaction({
        tx: payloads,
        signedData,
        sendTransaction: true,
      });
    } catch {
      updateTimelineItem({
        groupId,
        update: {
          lineId: "txProved",
          content: renderUnknownOutcomeNotice({
            message: LOST_OUTCOME_WARNING,
            senderAddress: sender,
          }),
          status: "warning",
        },
      });
      log.error("mint_nft_prove_transport_error", {
        message: LOST_OUTCOME_WARNING,
      });
      return {
        success: false,
        error: LOST_OUTCOME_WARNING,
        signedByUser: true,
        recoveryAction: "retry_same_signed_tx",
        retrySignedPayload: signedPayload,
      };
    }

    if (!proveReply.success) {
      const isRetryableSameTx =
        proveReply.recoveryAction === "retry_same_signed_tx";
      const isUnknownOutcome =
        proveReply.recoveryAction === "warn_unknown_outcome";
      updateTimelineItem({
        groupId,
        update: {
          lineId: "txProved",
          content: renderUnknownOutcomeNotice({
            message: proveReply.error,
            senderAddress: sender,
          }),
          status: isRetryableSameTx || isUnknownOutcome ? "warning" : "error",
        },
      });
      log.error("mint_nft_prove_failed", { message: proveReply.error });
      return {
        success: false,
        error: proveReply.error,
        signedByUser: true,
        rateLimitedLocally: proveReply.rateLimitedLocally,
        recoveryAction: proveReply.recoveryAction,
        ...(isRetryableSameTx ? { retrySignedPayload: signedPayload } : {}),
      };
    }

    return {
      success: true,
      jobId: proveReply.jobId,
      collectionAddress: reply.collectionAddress,
      nftAddress: reply.nftAddress,
      privateMetadata: reply.privateMetadata,
      metadataFileName: reply.metadataFileName,
      encryptedKeysJson: backupOutcome.encryptedKeysJson,
      keysFileName: backupOutcome.keysFileName,
    };
  } catch (error: unknown) {
    if (signedPayload) {
      updateTimelineItem({
        groupId,
        update: {
          lineId: "txProved",
          content: renderUnknownOutcomeNotice({
            message: LOST_OUTCOME_WARNING,
            senderAddress: sender,
          }),
          status: "warning",
        },
      });
      log.error("mint_nft_post_sign_exception", {
        message: LOST_OUTCOME_WARNING,
      });
      return {
        success: false,
        error: LOST_OUTCOME_WARNING,
        signedByUser: true,
        recoveryAction: "retry_same_signed_tx",
        retrySignedPayload: signedPayload,
      };
    }
    const errorMsg = extractBackendErrorMessage(
      error,
      "Unexpected error during launch."
    );
    log.error("mint_nft_unexpected_error", { message: errorMsg });
    updateTimelineItem({
      groupId,
      update: { lineId: "error", content: errorMsg, status: "error" },
    });
    return {
      success: false,
      error: errorMsg,
      signedByUser: false,
    };
  }
}
