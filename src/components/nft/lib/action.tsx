"use client";

import type { CollectionInfo, NftInfo } from "@silvana-one/api";
import { celebrateSuccessIfAllowed } from "@/components/launch/lib/launch";
import {
  type UpdateTimelineItemFunction,
  messages,
} from "@/components/launch/lib/messages";
import {
  type ProveWaitOutcome,
  renderUnknownOutcomeNotice,
  waitForProveJob,
} from "@/components/launch/lib/mina-tx";
import type { TimeLineItem, TimelineGroup } from "@/components/timeline/TimeLine";
import type { TransactionStoreApi } from "@/context/tx-provider";
import {
  LOST_OUTCOME_WARNING,
  extractBackendErrorMessage,
} from "@/lib/api-errors";
import { explorerAccountUrl, getChainId } from "@/lib/chain";
import { log } from "@/lib/log";
import { getNftActionLabels } from "@/lib/nft-action-labels";
import type {
  TokenAction,
  TokenActionData,
  TokenActionTransactionParams,
} from "@/lib/token";
import { truncateUtf8Bytes } from "@/lib/validation";
import { connectWallet, getAuroProvider, getWalletInfo } from "@/lib/wallet";
import { type SignedActionPayload, buildNftTransaction } from "./build";

export interface TokenActionRunOutcome {
  status:
    | "applied"
    | "failed"
    | "still_waiting"
    | "reconfirm_price"
    | "retry_signed"
    | "unknown_outcome";
  canRetryFresh: boolean;
  signedByUser?: boolean;
  senderAddress?: string;
  waitingJobId?: string;
  waitingGroupId?: string;
  waitingTxHash?: string;
  updatedPriceRaw?: string;
  retrySignedPayload?: SignedActionPayload;
}

export async function waitActionJob(params: {
  store: TransactionStoreApi;
  collectionAddress: string;
  nftAddress: string;
  tab: TokenAction;
  tx?: TokenActionTransactionParams;
  jobId: string;
  groupId: string;
  senderAddress?: string;
  knownTxHash?: string;
  onTxHash?: (hash: string) => void;
  onBalanceUpdate: (applied?: boolean) => Promise<void>;
}): Promise<ProveWaitOutcome> {
  const {
    store,
    collectionAddress,
    nftAddress,
    tab,
    tx,
    jobId,
    groupId,
    senderAddress,
    knownTxHash,
    onTxHash,
    onBalanceUpdate,
  } = params;

  let latestTxHash = knownTxHash;
  const updateTimelineItem: UpdateTimelineItemFunction = ({
    groupId: gId,
    update,
    replaceWaitingLines,
  }) => {
    store.getState().updateTimelineItem({
      collectionAddress,
      tokenAddress: nftAddress,
      tab,
      groupId: gId,
      update,
      replaceWaitingLines,
    });
  };

  const outcome = await waitForProveJob({
    jobId,
    groupId,
    updateTimelineItem,
    type: tab,
    senderAddress,
    knownTxHash,
    onTxHash: (hash) => {
      latestTxHash = hash;
      onTxHash?.(hash);
    },
  });

  try {
    await onBalanceUpdate(outcome.status === "applied");
  } catch {
    // Non-fatal UI refresh failure
  }

  if (outcome.status === "applied") {
    const resolvedTx =
      tx ??
      store.getState().transactionStates[collectionAddress]?.[nftAddress]?.[tab]
        ?.tokenData?.txs?.[0];
    const labels = getNftActionLabels(tab, resolvedTx);
    updateTimelineItem({
      groupId: "mint",
      update: {
        lineId: "minted",
        content: (
          <>
            {labels.completedPrefix}{" "}
            <a
              href={`${explorerAccountUrl()}${encodeURIComponent(nftAddress)}`}
              className="text-accent hover:underline dark:text-accent-light"
              target="_blank"
              rel="noopener noreferrer"
            >
              NFT
            </a>
            .
          </>
        ),
        status: "success",
      },
    });
    // H6: Only trigger confetti if the user is still viewing this NFT page
    if (
      typeof window !== "undefined" &&
      window.location.pathname === `/nft/${collectionAddress}/${nftAddress}`
    ) {
      celebrateSuccessIfAllowed();
    }
  } else if (outcome.status === "failed") {
    updateTimelineItem({
      groupId: "mint",
      update: {
        lineId: "minted",
        content: outcome.error,
        status: "error",
      },
    });
  } else if (outcome.status === "still_waiting") {
    updateTimelineItem({
      groupId: "mint",
      update: {
        lineId: "minted",
        content:
          "Proof generation is taking longer than usual. Use Check again to re-check the same job.",
        status: "warning",
      },
    });
  } else {
    updateTimelineItem({
      groupId: "mint",
      update: {
        lineId: "minted",
        content: renderUnknownOutcomeNotice({
          message: outcome.error,
          senderAddress,
          txHash: outcome.txHash ?? latestTxHash,
        }),
        status: "warning",
      },
    });
  }

  if (outcome.status === "unknown_outcome" && !outcome.txHash && latestTxHash) {
    return { ...outcome, txHash: latestTxHash };
  }
  return outcome;
}

export async function tokenAction(params: {
  store: TransactionStoreApi;
  nftInfo: NftInfo;
  collectionInfo: CollectionInfo | undefined;
  tokenData: TokenActionData;
  tab: TokenAction;
  onBalanceUpdate: (applied?: boolean) => Promise<void>;
}): Promise<TokenActionRunOutcome> {
  const { store, nftInfo, tokenData, tab, onBalanceUpdate } = params;
  const { nftAddress, collectionAddress, txs } = tokenData;
  const chainId = getChainId();
  let signedByUser = false;
  let resolvedSenderAddress: string | undefined;
  let submittedJobId: string | undefined;
  let submittedGroupId: string | undefined;
  let latestTxHash: string | undefined;

  const updateTimelineItem: UpdateTimelineItemFunction = ({
    groupId,
    update,
    replaceWaitingLines,
  }) => {
    store.getState().updateTimelineItem({
      collectionAddress,
      tokenAddress: nftAddress,
      tab,
      groupId,
      update,
      replaceWaitingLines,
    });
  };

  const addLog = (timelineGroup: TimelineGroup) => {
    store.getState().addTimelineGroup({
      collectionAddress,
      tokenAddress: nftAddress,
      tab,
      timelineGroup,
    });
  };

  const primaryTx = txs[0];
  const labels = getNftActionLabels(tab, primaryTx);

  try {
    addLog({
      groupId: "mint",
      status: "waiting",
      title: labels.summaryWaitingTitle,
      successTitle: labels.summarySuccessTitle,
      errorTitle: labels.summaryErrorTitle,
      lines: [
        {
          lineId: "build",
          content: (
            <>
              Building {txs.length}{" "}
              <a
                href={`${explorerAccountUrl()}${encodeURIComponent(nftAddress)}`}
                className="text-accent hover:underline dark:text-accent-light"
                target="_blank"
                rel="noopener noreferrer"
              >
                NFT
              </a>{" "}
              transaction...
            </>
          ),
          status: "waiting",
        },
      ],
      requiredForSuccess: ["build", "minted"],
      keepOnTop: true,
    });

    let walletInfo = await getWalletInfo();
    let connectError: string | undefined;
    if (!walletInfo.address || walletInfo.network !== chainId) {
      const connectRes = await connectWallet();
      if (!connectRes.success) {
        connectError = connectRes.error;
      }
      walletInfo = await getWalletInfo();
    }

    if (!walletInfo.address || walletInfo.network !== chainId) {
      updateTimelineItem({
        groupId: "mint",
        update: {
          lineId: "build",
          content:
            connectError ||
            `Connect Auro Wallet on ${chainId} and try again.`,
          status: "error",
        },
      });
      return { status: "failed", canRetryFresh: true };
    }

    const senderAddress = walletInfo.address;
    resolvedSenderAddress = senderAddress;

    // C2: Also enforce owner-buy guard after wallet connection/account switch
    if (tab === "buy" && senderAddress === nftInfo.owner) {
      updateTimelineItem({
        groupId: "mint",
        update: {
          lineId: "build",
          content: "You already own this NFT.",
          status: "error",
        },
      });
      return { status: "failed", canRetryFresh: true, senderAddress };
    }

    const mina = getAuroProvider();
    if (!mina?.sendTransaction) {
      updateTimelineItem({
        groupId: "mint",
        update: {
          lineId: "build",
          content: "Auro Wallet was not found in this browser.",
          status: "error",
        },
      });
      return { status: "failed", canRetryFresh: true, senderAddress };
    }

    const item = txs[0];
    if (!item?.txType) {
      updateTimelineItem({
        groupId: "mint",
        update: {
          lineId: "build",
          content: "Transaction parameters are missing.",
          status: "error",
        },
      });
      return { status: "failed", canRetryFresh: true, senderAddress };
    }

    const groupId = `tx-NFT-${tab}-0`;
    submittedGroupId = groupId;
    const itemWithMemo = {
      ...item,
      memo: truncateUtf8Bytes(`${labels.memoVerb} NFT ${tokenData.nftName}`, 32),
    };

    const addressLine: TimeLineItem = {
      lineId: "address",
      content: (
        <>
          NFT address:{" "}
          <a
            href={`${explorerAccountUrl()}${encodeURIComponent(item.nftAddress)}`}
            className="break-all font-mono text-xs text-accent hover:underline dark:text-accent-light"
            target="_blank"
            rel="noopener noreferrer"
          >
            {item.nftAddress}
          </a>
        </>
      ),
      status: "success",
    };

    addLog({
      groupId,
      status: "waiting",
      title: labels.stepWaitingTitle,
      successTitle: labels.stepSuccessTitle,
      errorTitle: labels.stepErrorTitle,
      lines: [messages.txPrepared, addressLine],
      requiredForSuccess: ["minted"],
    });

    const buildResult = await buildNftTransaction({
      sender: senderAddress,
      tab,
      nftOwner: nftInfo.owner,
      updateTimelineItem,
      groupId,
      data: itemWithMemo,
      onSigned: () => {
        signedByUser = true;
        store.getState().patchRecovery({
          collectionAddress,
          tokenAddress: nftAddress,
          tab,
          patch: { hasSigned: true, senderAddress },
        });
      },
    });

    if (buildResult.success || buildResult.signedByUser) {
      signedByUser = true;
      store.getState().patchRecovery({
        collectionAddress,
        tokenAddress: nftAddress,
        tab,
        patch: { hasSigned: true, senderAddress },
      });
    }

    if (!buildResult.success) {
      // Preserve specific backend error message (never overwrite build.tsx's lineId: "error")
      updateTimelineItem({
        groupId: "mint",
        update: {
          lineId: "build",
          content: buildResult.signedByUser
            ? renderUnknownOutcomeNotice({
                message: buildResult.error,
                senderAddress,
              })
            : buildResult.error,
          status:
            buildResult.recoveryAction === "reconfirm_price" ||
            buildResult.recoveryAction === "retry_same_signed_tx" ||
            buildResult.recoveryAction === "warn_unknown_outcome"
              ? "warning"
              : "error",
        },
      });
      try {
        await onBalanceUpdate(false);
      } catch {
        // Non-fatal
      }

      if (
        buildResult.recoveryAction === "reconfirm_price" &&
        buildResult.updatedPriceRaw
      ) {
        return {
          status: "reconfirm_price",
          canRetryFresh: true,
          signedByUser: false,
          senderAddress,
          updatedPriceRaw: buildResult.updatedPriceRaw,
        };
      }
      if (buildResult.retrySignedPayload) {
        return {
          status: "retry_signed",
          canRetryFresh: false,
          signedByUser: true,
          senderAddress,
          retrySignedPayload: buildResult.retrySignedPayload,
        };
      }
      if (buildResult.recoveryAction === "warn_unknown_outcome") {
        return {
          status: "unknown_outcome",
          canRetryFresh: false,
          signedByUser: true,
          senderAddress,
        };
      }
      return {
        status: "failed",
        canRetryFresh: !buildResult.signedByUser,
        signedByUser: buildResult.signedByUser,
        senderAddress,
      };
    }

    submittedJobId = buildResult.jobId;
    updateTimelineItem({
      groupId: "mint",
      update: {
        lineId: "build",
        content: (
          <>
            {labels.submittedPrefix}{" "}
            <a
              href={`${explorerAccountUrl()}${encodeURIComponent(nftAddress)}`}
              className="text-accent hover:underline dark:text-accent-light"
              target="_blank"
              rel="noopener noreferrer"
            >
              NFT
            </a>
            .
          </>
        ),
        status: "success",
      },
    });

    const waitOutcome = await waitActionJob({
      store,
      collectionAddress,
      nftAddress,
      tab,
      tx: itemWithMemo,
      jobId: buildResult.jobId,
      groupId,
      senderAddress,
      onTxHash: (hash) => {
        latestTxHash = hash;
      },
      onBalanceUpdate,
    });

    if (waitOutcome.status === "applied") {
      return {
        status: "applied",
        canRetryFresh: false,
        signedByUser: true,
        senderAddress,
      };
    }
    if (waitOutcome.status === "still_waiting") {
      return {
        status: "still_waiting",
        canRetryFresh: false,
        signedByUser: true,
        senderAddress,
        waitingJobId: waitOutcome.jobId,
        waitingGroupId: groupId,
        waitingTxHash: latestTxHash,
      };
    }
    if (waitOutcome.status === "failed") {
      return {
        status: "failed",
        canRetryFresh: true,
        signedByUser: true,
        senderAddress,
      };
    }
    return {
      status: "unknown_outcome",
      canRetryFresh: false,
      signedByUser: true,
      senderAddress,
      ...(waitOutcome.jobId
        ? {
            waitingJobId: waitOutcome.jobId,
            waitingGroupId: groupId,
            waitingTxHash: waitOutcome.txHash ?? latestTxHash,
          }
        : {}),
    };
  } catch (error: unknown) {
    const errorMsg = extractBackendErrorMessage(error, "Unexpected error.");
    log.error("nft_action_exception", { code: tab, message: errorMsg });
    if (signedByUser) {
      updateTimelineItem({
        groupId: "mint",
        update: {
          lineId: "minted",
          content: renderUnknownOutcomeNotice({
            message: LOST_OUTCOME_WARNING,
            senderAddress: resolvedSenderAddress,
            txHash: latestTxHash,
          }),
          status: "warning",
        },
        replaceWaitingLines: true,
      });
      if (submittedGroupId) {
        updateTimelineItem({
          groupId: submittedGroupId,
          update: {
            lineId: "txProved",
            content: renderUnknownOutcomeNotice({
              message: LOST_OUTCOME_WARNING,
              senderAddress: resolvedSenderAddress,
              txHash: latestTxHash,
            }),
            status: "warning",
          },
          replaceWaitingLines: true,
        });
      }
      try {
        await onBalanceUpdate(false);
      } catch {
        // Non-fatal
      }
      return {
        status: "unknown_outcome",
        canRetryFresh: false,
        signedByUser: true,
        senderAddress: resolvedSenderAddress,
        ...(submittedJobId && submittedGroupId
          ? {
              waitingJobId: submittedJobId,
              waitingGroupId: submittedGroupId,
              waitingTxHash: latestTxHash,
            }
          : {}),
      };
    }
    updateTimelineItem({
      groupId: "mint",
      update: { lineId: "build", content: errorMsg, status: "error" },
      replaceWaitingLines: true,
    });
    if (submittedGroupId) {
      updateTimelineItem({
        groupId: submittedGroupId,
        update: { lineId: "error", content: errorMsg, status: "error" },
        replaceWaitingLines: true,
      });
    }
    try {
      await onBalanceUpdate(false);
    } catch {
      // Non-fatal
    }
    return {
      status: "failed",
      canRetryFresh: true,
      signedByUser: false,
      senderAddress: resolvedSenderAddress,
    };
  }
}
