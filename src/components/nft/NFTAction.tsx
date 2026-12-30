"use client";

import type {
  CollectionInfo,
  NftApproveTransactionParams,
  NftBuyTransactionParams,
  NftInfo,
  NftSellTransactionParams,
  NftTransferTransactionParams,
} from "@silvana-one/api";
import { RefreshCw, RotateCcw } from "lucide-react";
import { useContext, useRef, useState } from "react";
import { renderUnknownOutcomeNotice } from "@/components/launch/lib/mina-tx";
import { TokenActionForm } from "@/components/nft/NFTActionForm";
import { TimeLine } from "@/components/timeline/TimeLine";
import { Button } from "@/components/ui/button";
import {
  type ActionRecoveryMeta,
  type TokenActionFormData,
  emptyTabState,
} from "@/context/action";
import { AddressContext } from "@/context/address";
import {
  TransactionStoreContext,
  useTransactionStore,
} from "@/context/tx-provider";
import { proveTransaction } from "@/lib/api";
import { LOST_OUTCOME_WARNING, isActiveNftActionTab } from "@/lib/api-errors";
import { explorerAccountUrl } from "@/lib/chain";
import { getNftActionLabels } from "@/lib/nft-action-labels";
import type {
  TokenAction,
  TokenActionData,
  TokenActionTransactionParams,
} from "@/lib/token";
import { tokenAction, waitActionJob } from "./lib/action";

function buildTokenActionData(params: {
  nftInfo: NftInfo;
  collectionInfo: CollectionInfo | undefined;
  sender: string;
  tab: TokenAction;
  formData: TokenActionFormData;
  isSecondButton: boolean;
  overrideBuyPrice?: number;
}): TokenActionData | null {
  const {
    nftInfo,
    collectionInfo,
    sender,
    tab,
    formData,
    isSecondButton,
    overrideBuyPrice,
  } = params;
  const txs: TokenActionTransactionParams[] = [];

  switch (tab) {
    case "transfer": {
      const recipient = formData.addresses[0]?.trim();
      if (!recipient) return null;
      const tx: NftTransferTransactionParams = {
        nftAddress: nftInfo.tokenAddress,
        collectionAddress: nftInfo.collectionAddress,
        sender,
        txType: "nft:transfer",
        nftTransferParams: {
          from: nftInfo.owner,
          to: recipient,
          requireApproval: Boolean(collectionInfo?.requireTransferApproval),
        },
      };
      txs.push(tx);
      break;
    }
    case "approve": {
      const toAddress = isSecondButton
        ? undefined
        : formData.addresses[0]?.trim();
      if (!isSecondButton && !toAddress) return null;
      const tx: NftApproveTransactionParams = {
        nftAddress: nftInfo.tokenAddress,
        collectionAddress: nftInfo.collectionAddress,
        sender,
        txType: "nft:approve",
        nftApproveParams: {
          ...(toAddress ? { to: toAddress } : {}),
        },
      };
      txs.push(tx);
      break;
    }
    case "sell": {
      if (isSecondButton) {
        const tx: NftApproveTransactionParams = {
          nftAddress: nftInfo.tokenAddress,
          collectionAddress: nftInfo.collectionAddress,
          sender,
          txType: "nft:approve",
          nftApproveParams: {},
        };
        txs.push(tx);
      } else {
        const salePrice = formData.salePrice;
        if (
          typeof salePrice !== "number" ||
          !Number.isFinite(salePrice) ||
          salePrice <= 0
        ) {
          return null;
        }
        const tx: NftSellTransactionParams = {
          nftAddress: nftInfo.tokenAddress,
          collectionAddress: nftInfo.collectionAddress,
          sender,
          txType: "nft:sell",
          nftSellParams: {
            price: salePrice,
          },
        };
        txs.push(tx);
      }
      break;
    }
    case "buy": {
      const confirmedPrice = overrideBuyPrice ?? nftInfo.price;
      if (
        typeof confirmedPrice !== "number" ||
        !Number.isFinite(confirmedPrice) ||
        confirmedPrice <= 0
      ) {
        return null;
      }
      const tx: NftBuyTransactionParams = {
        nftAddress: nftInfo.tokenAddress,
        collectionAddress: nftInfo.collectionAddress,
        sender,
        txType: "nft:buy",
        nftBuyParams: {
          price: confirmedPrice,
        },
      };
      txs.push(tx);
      break;
    }
    default:
      return null;
  }

  return {
    nftName: nftInfo.name,
    collectionName: nftInfo.collectionName,
    nftAddress: nftInfo.tokenAddress,
    collectionAddress: nftInfo.collectionAddress,
    txs,
  };
}

export type NftActionProps = {
  tokenAddress: string;
  collectionAddress: string;
  nftInfo: NftInfo | undefined;
  collectionInfo: CollectionInfo | undefined;
  tab: TokenAction;
  onBalanceUpdate: (applied?: boolean) => Promise<void>;
};

export function NftActionComponent({
  tokenAddress,
  collectionAddress,
  nftInfo,
  collectionInfo,
  tab,
  onBalanceUpdate,
}: NftActionProps) {
  const store = useContext(TransactionStoreContext);
  const {
    transactionStates,
    setTokenData,
    setFormData,
    patchRecovery,
    resetTab,
  } = useTransactionStore((s) => s);
  const { address } = useContext(AddressContext);

  const inFlightRef = useRef(false);
  const [isBusy, setIsBusy] = useState(false);
  const [confirmDismissUnresolved, setConfirmDismissUnresolved] =
    useState(false);

  const nftTabsBucket = transactionStates[collectionAddress]?.[tokenAddress];
  const tabState = nftTabsBucket?.[tab];
  const activeTx = tabState?.tokenData?.txs?.[0];
  const activeLabels = getNftActionLabels(tab, activeTx);
  const otherActiveTabEntry = nftTabsBucket
    ? Object.entries(nftTabsBucket).find(
        ([otherTab, otherState]) =>
          otherTab !== tab &&
          isActiveNftActionTab(otherState, { includePreSignInFlight: true })
      )
    : undefined;
  const otherActiveTab = otherActiveTabEntry?.[0] as TokenAction | undefined;
  const otherActiveLabel = otherActiveTab
    ? getNftActionLabels(
        otherActiveTab,
        otherActiveTabEntry?.[1]?.tokenData?.txs?.[0]
      ).shortName
    : undefined;
  const isProcessing = tabState?.isProcessing ?? false;
  const timelineItems = tabState?.timelineItems ?? [];
  const formData: TokenActionFormData = tabState?.formData ?? {
    addresses: [""],
    salePrice: undefined,
  };
  const recovery: ActionRecoveryMeta =
    tabState?.recovery ??
    emptyTabState({ collectionAddress, tokenAddress, tab }).recovery;

  const updateRecovery = (patch: Partial<ActionRecoveryMeta>) => {
    patchRecovery({
      collectionAddress,
      tokenAddress,
      tab,
      patch,
    });
  };

  function handleFormChange(nextFormData: TokenActionFormData) {
    setFormData({
      tokenAddress,
      collectionAddress,
      tab,
      formData: nextFormData,
    });
  }

  // D1: Only allow dismissing the progress panel when no signed transaction is in flight or ambiguous
  const canClose =
    !recovery.isInFlight &&
    !isBusy &&
    (recovery.canRetryFresh || recovery.isCompleted);

  function handleClose() {
    if (!canClose) return;
    resetTab({ collectionAddress, tokenAddress, tab });
  }

  async function runAction(
    submittedFormData: TokenActionFormData,
    isSecondButton: boolean,
    overrideBuyPrice?: number
  ) {
    if (
      !nftInfo ||
      !store ||
      inFlightRef.current ||
      recovery.isInFlight ||
      otherActiveTab ||
      (tab === "buy" && Boolean(address && address === nftInfo.owner))
    ) {
      return;
    }
    const sender = address || nftInfo.owner;
    const tokenData = buildTokenActionData({
      nftInfo,
      collectionInfo,
      sender,
      tab,
      formData: submittedFormData,
      isSecondButton,
      overrideBuyPrice,
    });
    if (!tokenData) return;

    inFlightRef.current = true;
    setIsBusy(true);
    setConfirmDismissUnresolved(false);

    setTokenData({
      tokenAddress,
      collectionAddress,
      tab,
      tokenData,
      timelineItems: [],
      formData: submittedFormData,
      isProcessing: true,
      statistics: { success: 0, error: 0, waiting: 0, warning: 0 },
      isErrorNow: false,
      recovery: {
        canRetryFresh: false,
        hasSigned: false,
        isCompleted: false,
        isInFlight: true,
        updatedPriceRaw: null,
        retrySignedPayload: null,
        hasRetriedSigned: false,
        waitingJob: null,
        senderAddress: address ?? null,
      },
    });

    try {
      const outcome = await tokenAction({
        store,
        nftInfo,
        collectionInfo,
        tokenData,
        tab,
        onBalanceUpdate,
      });

      updateRecovery({
        canRetryFresh: outcome.canRetryFresh,
        hasSigned: Boolean(outcome.signedByUser),
        isCompleted: outcome.status === "applied",
        isInFlight: false,
        senderAddress: outcome.senderAddress ?? address ?? null,
        updatedPriceRaw:
          outcome.status === "reconfirm_price" && outcome.updatedPriceRaw
            ? outcome.updatedPriceRaw
            : null,
        retrySignedPayload:
          outcome.status === "retry_signed" && outcome.retrySignedPayload
            ? outcome.retrySignedPayload
            : null,
        waitingJob:
          (outcome.status === "still_waiting" ||
            outcome.status === "unknown_outcome") &&
          outcome.waitingJobId &&
          outcome.waitingGroupId
            ? {
                jobId: outcome.waitingJobId,
                groupId: outcome.waitingGroupId,
                ...(outcome.waitingTxHash
                  ? { txHash: outcome.waitingTxHash }
                  : {}),
              }
            : null,
      });
    } catch {
      const currentRecovery =
        store.getState().transactionStates[collectionAddress]?.[tokenAddress]?.[
          tab
        ]?.recovery;
      const alreadySigned = Boolean(currentRecovery?.hasSigned);
      updateRecovery({
        canRetryFresh: !alreadySigned,
        isInFlight: false,
      });
    } finally {
      updateRecovery({ isInFlight: false });
      setIsBusy(false);
      inFlightRef.current = false;
    }
  }

  // D1: Retry at most once with the exact same signed transaction payload (same nonce, never building a new tx)
  const handleRetrySameSignedTx = async () => {
    const payload = recovery.retrySignedPayload;
    if (
      !store ||
      !payload ||
      recovery.hasRetriedSigned ||
      inFlightRef.current ||
      isBusy ||
      recovery.isInFlight
    ) {
      return;
    }
    inFlightRef.current = true;
    setIsBusy(true);
    setConfirmDismissUnresolved(false);
    updateRecovery({ isInFlight: true });
    const { tx, signedData, groupId } = payload;
    store.getState().updateTimelineItem({
      collectionAddress,
      tokenAddress,
      tab,
      groupId: "mint",
      update: {
        lineId: "build",
        content: activeLabels.resubmittingLine,
        status: "waiting",
      },
    });
    store.getState().updateTimelineItem({
      collectionAddress,
      tokenAddress,
      tab,
      groupId,
      update: {
        lineId: "txProved",
        content: "Resubmitting the same signed transaction...",
        status: "waiting",
      },
    });
    let submittedJobId: string | undefined;
    let latestTxHash: string | undefined;
    try {
      let proveReply: Awaited<ReturnType<typeof proveTransaction>> | null = null;
      let transportFailed = false;
      try {
        proveReply = await proveTransaction({
          tx,
          signedData,
          sendTransaction: true,
        });
      } catch {
        transportFailed = true;
      }

      if (transportFailed || !proveReply || !proveReply.success) {
        const errorReply =
          !transportFailed && proveReply && !proveReply.success
            ? proveReply
            : null;
        // Site-own rate limit did not forward anything upstream -> safe to keep the exact same payload retryable
        if (errorReply?.rateLimitedLocally) {
          store.getState().updateTimelineItem({
            collectionAddress,
            tokenAddress,
            tab,
            groupId: "mint",
            update: {
              lineId: "build",
              content: errorReply.error,
              status: "warning",
            },
          });
          store.getState().updateTimelineItem({
            collectionAddress,
            tokenAddress,
            tab,
            groupId,
            update: {
              lineId: "txProved",
              content: errorReply.error,
              status: "warning",
            },
          });
          updateRecovery({ canRetryFresh: false });
          return;
        }

        // Manual retry consumed: clear retry payload and never unlock a fresh transaction with a new nonce
        updateRecovery({
          hasRetriedSigned: true,
          retrySignedPayload: null,
          canRetryFresh: false,
        });

        const isUnknownOutcome =
          !errorReply ||
          errorReply.recoveryAction === "retry_same_signed_tx" ||
          errorReply.recoveryAction === "warn_unknown_outcome";

        const noticeNode = renderUnknownOutcomeNotice({
          message: isUnknownOutcome
            ? LOST_OUTCOME_WARNING
            : errorReply.error,
          senderAddress: recovery.senderAddress ?? undefined,
        });
        const lineStatus = isUnknownOutcome ? "warning" : "error";

        store.getState().updateTimelineItem({
          collectionAddress,
          tokenAddress,
          tab,
          groupId: "mint",
          update: {
            lineId: "build",
            content: noticeNode,
            status: lineStatus,
          },
        });
        store.getState().updateTimelineItem({
          collectionAddress,
          tokenAddress,
          tab,
          groupId,
          update: {
            lineId: "txProved",
            content: noticeNode,
            status: lineStatus,
          },
        });
        return;
      }

      submittedJobId = proveReply.jobId;
      updateRecovery({
        hasRetriedSigned: true,
        retrySignedPayload: null,
      });
      store.getState().updateTimelineItem({
        collectionAddress,
        tokenAddress,
        tab,
        groupId: "mint",
        update: {
          lineId: "build",
          content: (
            <>
              {activeLabels.submittedPrefix}{" "}
              <a
                href={`${explorerAccountUrl()}${encodeURIComponent(tokenAddress)}`}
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
      store.getState().updateTimelineItem({
        collectionAddress,
        tokenAddress,
        tab,
        groupId,
        update: {
          lineId: "txProved",
          content:
            "Proving transaction (this usually takes a few minutes)...",
          status: "waiting",
        },
      });

      const waitOutcome = await waitActionJob({
        store,
        collectionAddress,
        nftAddress: tokenAddress,
        tab,
        tx: activeTx,
        jobId: submittedJobId,
        groupId,
        senderAddress: recovery.senderAddress ?? undefined,
        onTxHash: (hash) => {
          latestTxHash = hash;
        },
        onBalanceUpdate,
      });
      if (waitOutcome.status === "applied") {
        updateRecovery({
          isCompleted: true,
          canRetryFresh: false,
          waitingJob: null,
        });
      } else if (waitOutcome.status === "still_waiting") {
        updateRecovery({
          waitingJob: {
            jobId: waitOutcome.jobId,
            groupId,
            ...(latestTxHash ? { txHash: latestTxHash } : {}),
          },
          canRetryFresh: false,
        });
      } else if (waitOutcome.status === "failed") {
        updateRecovery({ canRetryFresh: true, waitingJob: null });
      } else {
        const hash = waitOutcome.txHash ?? latestTxHash;
        updateRecovery({
          waitingJob: waitOutcome.jobId
            ? {
                jobId: waitOutcome.jobId,
                groupId,
                ...(hash ? { txHash: hash } : {}),
              }
            : null,
          canRetryFresh: false,
        });
      }
    } catch {
      updateRecovery({
        retrySignedPayload: null,
        canRetryFresh: false,
        ...(submittedJobId
          ? {
              waitingJob: {
                jobId: submittedJobId,
                groupId,
                ...(latestTxHash ? { txHash: latestTxHash } : {}),
              },
            }
          : {}),
      });
      const noticeNode = renderUnknownOutcomeNotice({
        message: LOST_OUTCOME_WARNING,
        senderAddress: recovery.senderAddress ?? undefined,
        txHash: latestTxHash,
      });
      store.getState().updateTimelineItem({
        collectionAddress,
        tokenAddress,
        tab,
        groupId: "mint",
        update: {
          lineId: "minted",
          content: noticeNode,
          status: "warning",
        },
        replaceWaitingLines: true,
      });
      store.getState().updateTimelineItem({
        collectionAddress,
        tokenAddress,
        tab,
        groupId,
        update: {
          lineId: "txProved",
          content: noticeNode,
          status: "warning",
        },
        replaceWaitingLines: true,
      });
    } finally {
      updateRecovery({ isInFlight: false });
      setIsBusy(false);
      inFlightRef.current = false;
    }
  };

  const handleCheckJobAgain = async () => {
    const waiting = recovery.waitingJob;
    if (!store || !waiting || inFlightRef.current || isBusy || recovery.isInFlight) {
      return;
    }
    inFlightRef.current = true;
    setIsBusy(true);
    setConfirmDismissUnresolved(false);
    updateRecovery({ isInFlight: true });
    store.getState().updateTimelineItem({
      collectionAddress,
      tokenAddress,
      tab,
      groupId: waiting.groupId,
      update: {
        lineId: "txProved",
        content: "Re-checking transaction proof and on-chain status...",
        status: "waiting",
      },
    });
    store.getState().updateTimelineItem({
      collectionAddress,
      tokenAddress,
      tab,
      groupId: "mint",
      update: {
        lineId: "minted",
        content: "Re-checking transaction status...",
        status: "waiting",
      },
    });
    let latestTxHash = waiting.txHash;
    try {
      const outcome = await waitActionJob({
        store,
        collectionAddress,
        nftAddress: tokenAddress,
        tab,
        tx: activeTx,
        jobId: waiting.jobId,
        groupId: waiting.groupId,
        senderAddress: recovery.senderAddress ?? undefined,
        knownTxHash: waiting.txHash,
        onTxHash: (hash) => {
          latestTxHash = hash;
        },
        onBalanceUpdate,
      });
      if (outcome.status === "still_waiting") {
        updateRecovery({
          waitingJob: {
            jobId: outcome.jobId,
            groupId: waiting.groupId,
            ...(latestTxHash ? { txHash: latestTxHash } : {}),
          },
          canRetryFresh: false,
        });
      } else if (outcome.status === "unknown_outcome") {
        const hash = outcome.txHash ?? latestTxHash;
        updateRecovery({
          waitingJob: outcome.jobId
            ? {
                jobId: outcome.jobId,
                groupId: waiting.groupId,
                ...(hash ? { txHash: hash } : {}),
              }
            : null,
          isCompleted: false,
          canRetryFresh: false,
        });
      } else {
        updateRecovery({
          waitingJob: null,
          isCompleted: outcome.status === "applied",
          canRetryFresh: outcome.status === "failed",
        });
      }
    } catch {
      const noticeNode = renderUnknownOutcomeNotice({
        message:
          "Could not reach the server to re-check proof status. Use Check again shortly.",
        senderAddress: recovery.senderAddress ?? undefined,
        txHash: latestTxHash,
      });
      store.getState().updateTimelineItem({
        collectionAddress,
        tokenAddress,
        tab,
        groupId: "mint",
        update: {
          lineId: "minted",
          content: noticeNode,
          status: "warning",
        },
        replaceWaitingLines: true,
      });
      store.getState().updateTimelineItem({
        collectionAddress,
        tokenAddress,
        tab,
        groupId: waiting.groupId,
        update: {
          lineId: "txProved",
          content: noticeNode,
          status: "warning",
        },
        replaceWaitingLines: true,
      });
    } finally {
      updateRecovery({ isInFlight: false });
      setIsBusy(false);
      inFlightRef.current = false;
    }
  };

  const isOwnNft = Boolean(address && nftInfo && address === nftInfo.owner);

  const isDisabled =
    !nftInfo ||
    Boolean(otherActiveTab) ||
    (tab === "buy" &&
      (nftInfo.price === undefined || nftInfo.price <= 0 || isOwnNft)) ||
    (tab === "transfer" &&
      (!address ||
        (address !== nftInfo.owner &&
          (!nftInfo.approved || address !== nftInfo.approved)))) ||
    (tab === "approve" && (!address || address !== nftInfo.owner)) ||
    (tab === "sell" && (!address || address !== nftInfo.owner));

  const disabledHint = !nftInfo
    ? "Loading NFT details..."
    : otherActiveTab
      ? `Another action (${otherActiveLabel ?? otherActiveTab}) for this NFT is still in progress or needs a status check before starting a new transaction.`
      : tab === "buy" && (!nftInfo.price || nftInfo.price <= 0)
        ? "This NFT is not currently listed for sale."
        : tab === "buy" && isOwnNft
          ? "You already own this NFT."
          : !address
            ? "Connect Auro Wallet to perform this action."
            : isDisabled
              ? "Only the current NFT owner (or approved address for transfers) can perform this action."
              : undefined;

  const busy = isBusy || recovery.isInFlight;
  const canDismissUnresolved =
    isProcessing &&
    !busy &&
    !recovery.isCompleted &&
    !recovery.canRetryFresh &&
    !recovery.retrySignedPayload &&
    !recovery.updatedPriceRaw &&
    (recovery.hasSigned || recovery.waitingJob !== null);

  return (
    <div className="rounded-xl border border-jacarta-100 p-4 dark:border-jacarta-600 sm:p-6">
      {isProcessing ? (
        <div>
          <TimeLine
            items={timelineItems}
            dark={true}
            headingLevel="h3"
            onClose={canClose ? handleClose : undefined}
          />

          <div className="mt-4 flex flex-wrap items-center gap-3">
            {recovery.updatedPriceRaw && (
              <div
                role="alert"
                className="flex flex-wrap items-center gap-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100"
              >
                <span>
                  The offer price changed to{" "}
                  <strong className="tabular-nums">
                    {recovery.updatedPriceRaw} MINA
                  </strong>
                  . Confirm to buy at this exact price.
                </span>
                <Button
                  variant="primary"
                  size="sm"
                  disabled={busy || Boolean(otherActiveTab)}
                  onClick={() => {
                    const exactPrice = Number(recovery.updatedPriceRaw);
                    if (Number.isFinite(exactPrice) && exactPrice > 0) {
                      void runAction(formData, false, exactPrice);
                    }
                  }}
                >
                  Confirm buy at {recovery.updatedPriceRaw} MINA
                </Button>
              </div>
            )}

            {recovery.retrySignedPayload && (
              <Button
                variant="primary"
                size="sm"
                disabled={busy}
                onClick={() => {
                  void handleRetrySameSignedTx();
                }}
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                Retry submitting the same signed transaction
              </Button>
            )}

            {recovery.waitingJob && (
              <Button
                variant="primary"
                size="sm"
                disabled={busy}
                onClick={() => {
                  void handleCheckJobAgain();
                }}
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                Check again
              </Button>
            )}

            {canDismissUnresolved && !confirmDismissUnresolved && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setConfirmDismissUnresolved(true)}
              >
                Dismiss after checking Minascan
              </Button>
            )}

            {recovery.canRetryFresh && !recovery.updatedPriceRaw && !busy && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  resetTab({ collectionAddress, tokenAddress, tab });
                }}
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                Back to form
              </Button>
            )}
          </div>

          {confirmDismissUnresolved && canDismissUnresolved && (
            <div
              role="alert"
              className="mt-4 space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100"
            >
              <p className="font-medium">
                Only dismiss this screen after you have checked your account on
                Minascan and confirmed the previous transaction did not go
                through, otherwise starting a new transaction could pay twice.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setConfirmDismissUnresolved(false)}
                >
                  Keep checking this transaction
                </Button>
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={() => {
                    setConfirmDismissUnresolved(false);
                    resetTab({ collectionAddress, tokenAddress, tab });
                  }}
                >
                  I checked Minascan — start over
                </Button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <TokenActionForm
          key={`tokenAction-${collectionAddress}-${tokenAddress}-${tab}`}
          onSubmit={(d, isSecond) => {
            void runAction(d, isSecond);
          }}
          onChange={handleFormChange}
          data={formData}
          buttonText={tab.charAt(0).toUpperCase() + tab.slice(1)}
          showPrice={tab === "sell"}
          showAmount={false}
          showAddMore={false}
          showAddress={tab === "transfer" || tab === "approve"}
          showSalePrice={tab === "buy"}
          price={nftInfo?.price}
          disableButton={isDisabled}
          disabledHint={disabledHint}
          showSecondButton={
            (tab === "sell" &&
              nftInfo?.price !== undefined &&
              nftInfo.price > 0 &&
              address === nftInfo?.owner) ||
            (tab === "approve" &&
              Boolean(nftInfo?.approved) &&
              address === nftInfo?.owner)
          }
          secondButtonText={
            tab === "sell"
              ? "Cancel sale"
              : tab === "approve"
                ? "Revoke approval"
                : undefined
          }
        />
      )}
    </div>
  );
}
