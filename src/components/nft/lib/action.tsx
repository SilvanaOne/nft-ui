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
import { explorerAccountUrl, getChainId } from "@/lib/chain";
import { log } from "@/lib/log";
import type { TokenAction, TokenActionData } from "@/lib/token";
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
  senderAddress?: string;
  waitingJobId?: string;
  waitingGroupId?: string;
  updatedPriceRaw?: string;
  retrySignedPayload?: SignedActionPayload;
}

export async function waitActionJob(params: {
  store: TransactionStoreApi;
  collectionAddress: string;
  nftAddress: string;
  tab: TokenAction;
  jobId: string;
  groupId: string;
  senderAddress?: string;
  onBalanceUpdate: () => Promise<void>;
}): Promise<ProveWaitOutcome> {
  const {
    store,
    collectionAddress,
    nftAddress,
    tab,
    jobId,
    groupId,
    senderAddress,
    onBalanceUpdate,
  } = params;

  const updateTimelineItem: UpdateTimelineItemFunction = ({
    groupId: gId,
    update,
  }) => {
    store.getState().updateTimelineItem({
      collectionAddress,
      tokenAddress: nftAddress,
      tab,
      groupId: gId,
      update,
    });
  };

  const outcome = await waitForProveJob({
    jobId,
    groupId,
    updateTimelineItem,
    type: tab,
    senderAddress,
  });

  try {
    await onBalanceUpdate();
  } catch {
    // Non-fatal UI refresh failure
  }

  if (outcome.status === "applied") {
    updateTimelineItem({
      groupId: "mint",
      update: {
        lineId: "minted",
        content: (
          <>
            Successfully completed {tab} transaction for{" "}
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
    celebrateSuccessIfAllowed();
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
        }),
        status: "warning",
      },
    });
  }

  return outcome;
}

export async function tokenAction(params: {
  store: TransactionStoreApi;
  nftInfo: NftInfo;
  collectionInfo: CollectionInfo | undefined;
  tokenData: TokenActionData;
  tab: TokenAction;
  onBalanceUpdate: () => Promise<void>;
}): Promise<TokenActionRunOutcome> {
  const { store, nftInfo, tokenData, tab, onBalanceUpdate } = params;
  const { nftAddress, collectionAddress, txs } = tokenData;
  const chainId = getChainId();

  const updateTimelineItem: UpdateTimelineItemFunction = ({
    groupId,
    update,
  }) => {
    store.getState().updateTimelineItem({
      collectionAddress,
      tokenAddress: nftAddress,
      tab,
      groupId,
      update,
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

  try {
    addLog({
      groupId: "mint",
      status: "waiting",
      title: `Processing ${tab} transaction`,
      successTitle: `Completed ${tab} transaction`,
      errorTitle: `Could not complete ${tab} transaction`,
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
    const actionLabel = item.txType.split(":")[1] || tab;
    const itemWithMemo = {
      ...item,
      memo: truncateUtf8Bytes(`${actionLabel} NFT ${tokenData.nftName}`, 32),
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
      title: `${actionLabel.charAt(0).toUpperCase()}${actionLabel.slice(1)} NFT`,
      successTitle: `NFT ${actionLabel} completed`,
      errorTitle: `Failed to ${actionLabel} NFT`,
      lines: [messages.txPrepared, addressLine],
      requiredForSuccess: ["txIncluded"],
    });

    const buildResult = await buildNftTransaction({
      sender: senderAddress,
      nftOwner: nftInfo.owner,
      updateTimelineItem,
      groupId,
      data: itemWithMemo,
    });

    if (!buildResult.success) {
      // Preserve specific backend error message (never overwrite build.tsx's lineId: "error")
      updateTimelineItem({
        groupId: "mint",
        update: {
          lineId: "build",
          content: buildResult.error,
          status:
            buildResult.recoveryAction === "reconfirm_price" ||
            buildResult.recoveryAction === "retry_same_signed_tx" ||
            buildResult.recoveryAction === "warn_unknown_outcome"
              ? "warning"
              : "error",
        },
      });
      try {
        await onBalanceUpdate();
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
          senderAddress,
          updatedPriceRaw: buildResult.updatedPriceRaw,
        };
      }
      if (buildResult.retrySignedPayload) {
        return {
          status: "retry_signed",
          canRetryFresh: false,
          senderAddress,
          retrySignedPayload: buildResult.retrySignedPayload,
        };
      }
      if (buildResult.recoveryAction === "warn_unknown_outcome") {
        return {
          status: "unknown_outcome",
          canRetryFresh: false,
          senderAddress,
        };
      }
      return {
        status: "failed",
        canRetryFresh: !buildResult.signedByUser,
        senderAddress,
      };
    }

    updateTimelineItem({
      groupId: "mint",
      update: {
        lineId: "build",
        content: (
          <>
            Submitted {tab} transaction for{" "}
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
      jobId: buildResult.jobId,
      groupId,
      senderAddress,
      onBalanceUpdate,
    });

    if (waitOutcome.status === "applied") {
      return { status: "applied", canRetryFresh: false, senderAddress };
    }
    if (waitOutcome.status === "still_waiting") {
      return {
        status: "still_waiting",
        canRetryFresh: false,
        senderAddress,
        waitingJobId: waitOutcome.jobId,
        waitingGroupId: groupId,
      };
    }
    if (waitOutcome.status === "failed") {
      return { status: "failed", canRetryFresh: true, senderAddress };
    }
    return { status: "unknown_outcome", canRetryFresh: false, senderAddress };
  } catch (error: unknown) {
    const errorMsg =
      error instanceof Error ? error.message : "Unexpected error.";
    log.error("nft_action_exception", { code: tab, message: errorMsg });
    addLog({
      groupId: "error",
      status: "error",
      title: `Error during ${tab}`,
      lines: [{ lineId: "catch", content: errorMsg, status: "error" }],
    });
    try {
      await onBalanceUpdate();
    } catch {
      // Non-fatal
    }
    return { status: "failed", canRetryFresh: false };
  }
}
