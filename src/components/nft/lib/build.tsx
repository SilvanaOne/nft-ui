"use client";

import type { NftTransaction } from "@silvana-one/api";
import {
  type UpdateTimelineItemFunction,
  messages,
} from "@/components/launch/lib/messages";
import { renderUnknownOutcomeNotice } from "@/components/launch/lib/mina-tx";
import { buildTransaction, proveTransaction } from "@/lib/api";
import {
  type ApiRecoveryAction,
  LOST_OUTCOME_WARNING,
  extractBackendErrorMessage,
  formatAuroError,
} from "@/lib/api-errors";
import { getChainId } from "@/lib/chain";
import { log } from "@/lib/log";
import type { TokenActionTransactionParams } from "@/lib/token";
import { getAuroProvider } from "@/lib/wallet";

export interface SignedActionPayload {
  tx: NftTransaction;
  signedData: string;
  groupId: string;
}

export type BuildNftTransactionResult =
  | {
      success: true;
      jobId: string;
      collectionAddress: string;
    }
  | {
      success: false;
      error: string;
      signedByUser: boolean;
      rateLimitedLocally?: boolean;
      recoveryAction?: ApiRecoveryAction;
      updatedPriceRaw?: string;
      retrySignedPayload?: SignedActionPayload;
    };

export async function buildNftTransaction(params: {
  data: TokenActionTransactionParams;
  sender: string;
  nftOwner?: string;
  updateTimelineItem: UpdateTimelineItemFunction;
  groupId: string;
  onSigned?: () => void;
}): Promise<BuildNftTransactionResult> {
  const { data, sender, nftOwner, updateTimelineItem, groupId, onSigned } =
    params;
  let signedPayload: SignedActionPayload | undefined;

  try {
    const mina = getAuroProvider();
    if (!mina?.sendTransaction) {
      updateTimelineItem({
        groupId,
        update: {
          lineId: "error",
          content: "Auro Wallet was not found in this browser.",
          status: "error",
        },
      });
      return {
        success: false,
        error: "Auro Wallet was not found in this browser.",
        signedByUser: false,
      };
    }

    const txParams: TokenActionTransactionParams =
      data.txType === "nft:transfer"
        ? {
            ...data,
            sender,
            nftTransferParams: {
              ...data.nftTransferParams,
              from: data.nftTransferParams.from || nftOwner || sender,
            },
          }
        : {
            ...data,
            sender,
          };

    const txReply = await buildTransaction(txParams);
    if (!txReply.success) {
      log.error("nft_action_build_failed", {
        code: txParams.txType,
        message: txReply.error,
      });
      updateTimelineItem({
        groupId,
        update: {
          lineId: "txPrepared",
          content: txReply.error,
          status:
            txReply.recoveryAction === "reconfirm_price" ? "warning" : "error",
        },
      });
      return {
        success: false,
        error: txReply.error,
        signedByUser: false,
        recoveryAction: txReply.recoveryAction,
        updatedPriceRaw: txReply.updatedPriceRaw,
      };
    }

    const built = txReply.tx;
    updateTimelineItem({
      groupId,
      update: {
        lineId: "txPrepared",
        content:
          txParams.txType === "nft:transfer"
            ? "NFT transfer transaction built"
            : txParams.txType === "nft:approve"
              ? "NFT approve transaction built"
              : txParams.txType === "nft:sell"
                ? "NFT sell transaction built"
                : "NFT buy transaction built",
        status: "success",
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

    const payloads: NftTransaction = { ...built.tx };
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

    signedPayload = { tx: payloads, signedData, groupId };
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
      log.error("nft_action_prove_transport_error", {
        code: txParams.txType,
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
      log.error("nft_action_prove_failed", {
        code: txParams.txType,
        message: proveReply.error,
      });
      return {
        success: false,
        error: proveReply.error,
        signedByUser: true,
        rateLimitedLocally: proveReply.rateLimitedLocally,
        recoveryAction: proveReply.recoveryAction,
        ...(isRetryableSameTx ? { retrySignedPayload: signedPayload } : {}),
      };
    }

    // Plain text job ID without retired third-party explorer link
    updateTimelineItem({
      groupId,
      update: {
        lineId: "txProved",
        content:
          "Proving transaction (this usually takes a few minutes)...",
        status: "waiting",
      },
    });

    return {
      success: true,
      jobId: proveReply.jobId,
      collectionAddress: built.collectionAddress,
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
      log.error("nft_action_post_sign_exception", {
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
      "Unexpected transaction error."
    );
    log.error("nft_action_build_exception", { message: errorMsg });
    updateTimelineItem({
      groupId,
      update: {
        lineId: "error",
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
