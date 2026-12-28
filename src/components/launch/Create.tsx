"use client";

import type React from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  KeyBackupDialog,
  type KeyBackupOutcome,
  type KeyBackupRequest,
} from "@/components/launch/KeyBackupDialog";
import type { TimeLineItem, TimelineGroup } from "@/components/timeline/TimeLine";
import { type LaunchBackupArtifacts, useLaunchToken } from "@/context/launch";
import { proveTransaction } from "@/lib/api";
import { LOST_OUTCOME_WARNING } from "@/lib/api-errors";
import type { LaunchCollectionData } from "@/lib/token";
import { LaunchForm } from "./LaunchForm";
import { TokenProgress } from "./TokenProgress";
import { finalizeProvedLaunch, launchNFT, stopCelebration } from "./lib/launch";
import { renderUnknownOutcomeNotice } from "./lib/mina-tx";
import type { SignedProvePayload } from "./lib/mint";

const LaunchToken: React.FC = () => {
  const { state, dispatch } = useLaunchToken();

  const [backupRequest, setBackupRequest] = useState<KeyBackupRequest | null>(
    null
  );
  const backupResolverRef = useRef<((outcome: KeyBackupOutcome) => void) | null>(
    null
  );
  const inFlightRef = useRef(false);
  const [isActionBusy, setIsActionBusy] = useState(false);

  // Cancel pending key-backup dialog and active confetti cleanly if component unmounts
  useEffect(() => {
    return () => {
      stopCelebration();
      const resolver = backupResolverRef.current;
      backupResolverRef.current = null;
      resolver?.({ proceed: false, downloaded: false });
    };
  }, []);

  const requestKeyBackup = useCallback(
    (request: KeyBackupRequest): Promise<KeyBackupOutcome> =>
      new Promise((resolve) => {
        backupResolverRef.current = resolve;
        setBackupRequest(request);
      }),
    []
  );

  const handleBackupResolve = useCallback((outcome: KeyBackupOutcome) => {
    const resolver = backupResolverRef.current;
    backupResolverRef.current = null;
    setBackupRequest(null);
    resolver?.(outcome);
  }, []);

  const addLog = useCallback(
    (item: TimelineGroup) => {
      dispatch({ type: "ADD_TIMELINE_GROUP", payload: item });
    },
    [dispatch]
  );

  const updateTimelineItem = useCallback(
    (params: { groupId: string; update: TimeLineItem }) => {
      dispatch({ type: "UPDATE_TIMELINE_ITEM", payload: params });
    },
    [dispatch]
  );

  const setCollectionAddress = useCallback(
    (addr: string) => {
      dispatch({ type: "SET_COLLECTION_ADDRESS", payload: addr });
    },
    [dispatch]
  );

  const setTokenAddress = useCallback(
    (addr: string) => {
      dispatch({ type: "SET_TOKEN_ADDRESS", payload: addr });
    },
    [dispatch]
  );

  const setSenderAddress = useCallback(
    (addr: string) => {
      dispatch({ type: "SET_SENDER_ADDRESS", payload: addr });
    },
    [dispatch]
  );

  const setBackupArtifacts = useCallback(
    (artifacts: LaunchBackupArtifacts) => {
      dispatch({ type: "SET_BACKUP_ARTIFACTS", payload: artifacts });
    },
    [dispatch]
  );

  const setIsCompleted = useCallback(
    (done: boolean) => {
      dispatch({ type: "SET_IS_COMPLETED", payload: done });
      dispatch({ type: "SET_IS_LAUNCHED", payload: done });
    },
    [dispatch]
  );

  const setIsInFlight = useCallback(
    (inFlight: boolean) => {
      dispatch({ type: "SET_IS_IN_FLIGHT", payload: inFlight });
    },
    [dispatch]
  );

  const setCanRetryFresh = useCallback(
    (can: boolean) => {
      dispatch({ type: "SET_CAN_RETRY_FRESH", payload: can });
    },
    [dispatch]
  );

  const setWaitingJobId = useCallback(
    (jobId: string | null) => {
      dispatch({ type: "SET_WAITING_JOB_ID", payload: jobId });
    },
    [dispatch]
  );

  const setRetrySignedPayload = useCallback(
    (payload: SignedProvePayload | null) => {
      dispatch({ type: "SET_RETRY_SIGNED_PAYLOAD", payload });
    },
    [dispatch]
  );

  const setHasRetriedSameSigned = useCallback(
    (retried: boolean) => {
      dispatch({ type: "SET_HAS_RETRIED_SAME_SIGNED", payload: retried });
    },
    [dispatch]
  );

  const onImageUploaded = useCallback(
    (url: string) => {
      dispatch({ type: "SET_UPLOADED_IMAGE_URL", payload: url });
    },
    [dispatch]
  );

  const handleLaunchButtonClick = (data: LaunchCollectionData) => {
    if (inFlightRef.current || state.isInFlight) return;
    inFlightRef.current = true;
    dispatch({ type: "RESET_LAUNCH", payload: { keepFormData: false } });
    dispatch({ type: "SET_TOKEN_DATA", payload: data });
    window.scrollTo({ top: 0, behavior: "instant" });

    void launchNFT({
      data,
      addLog,
      updateTimelineItem,
      setCollectionAddress,
      setTokenAddress,
      setSenderAddress,
      setBackupArtifacts,
      setIsCompleted,
      setIsInFlight,
      setCanRetryFresh,
      setWaitingJobId,
      setRetrySignedPayload,
      onImageUploaded,
      requestKeyBackup,
    }).finally(() => {
      inFlightRef.current = false;
    });
  };

  // D1: Retry at most once with the exact same signed transaction payload (same nonce, never building a new tx)
  const handleRetrySameSignedTx = async () => {
    const payload = state.retrySignedPayload;
    if (
      !payload ||
      !state.tokenData ||
      inFlightRef.current ||
      isActionBusy ||
      state.isInFlight
    ) {
      return;
    }
    inFlightRef.current = true;
    setIsActionBusy(true);
    setIsInFlight(true);
    updateTimelineItem({
      groupId: "deploy",
      update: {
        lineId: "txProved",
        content: "Resubmitting the same signed transaction for proving...",
        status: "waiting",
      },
    });
    try {
      let proveReply: Awaited<ReturnType<typeof proveTransaction>> | null = null;
      let transportFailed = false;
      try {
        proveReply = await proveTransaction({
          tx: payload.tx,
          signedData: payload.signedData,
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
        // Site-own rate limit did not send anything upstream -> safe to keep the exact same payload retryable
        if (errorReply?.rateLimitedLocally) {
          updateTimelineItem({
            groupId: "deploy",
            update: {
              lineId: "txProved",
              content: errorReply.error,
              status: "warning",
            },
          });
          setCanRetryFresh(false);
          return;
        }

        // Otherwise this manual retry is consumed: never allow unbounded retries or a fresh tx with a new nonce
        setHasRetriedSameSigned(true);
        setRetrySignedPayload(null);
        setCanRetryFresh(false);

        const isUnknownOutcome =
          !errorReply ||
          errorReply.recoveryAction === "retry_same_signed_tx" ||
          errorReply.recoveryAction === "warn_unknown_outcome";

        updateTimelineItem({
          groupId: "deploy",
          update: {
            lineId: "txProved",
            content: isUnknownOutcome
              ? renderUnknownOutcomeNotice({
                  message: LOST_OUTCOME_WARNING,
                  senderAddress: state.senderAddress || undefined,
                })
              : errorReply.error,
            status: isUnknownOutcome ? "warning" : "error",
          },
        });
        return;
      }

      setHasRetriedSameSigned(true);
      setRetrySignedPayload(null);
      await finalizeProvedLaunch({
        jobId: proveReply.jobId,
        mintType: state.tokenData.mintType,
        collectionAddress: payload.collectionAddress,
        nftAddress: payload.nftAddress,
        senderAddress: state.senderAddress || undefined,
        updateTimelineItem,
        setCollectionAddress,
        setTokenAddress,
        setIsCompleted,
        setCanRetryFresh,
        setWaitingJobId,
      });
    } catch {
      setRetrySignedPayload(null);
      setCanRetryFresh(false);
      updateTimelineItem({
        groupId: "deploy",
        update: {
          lineId: "txProved",
          content: renderUnknownOutcomeNotice({
            message: LOST_OUTCOME_WARNING,
            senderAddress: state.senderAddress || undefined,
          }),
          status: "warning",
        },
      });
    } finally {
      setIsInFlight(false);
      setIsActionBusy(false);
      inFlightRef.current = false;
    }
  };

  // C6: Poll the same jobId again after the 15-minute window
  const handleCheckJobAgain = async () => {
    if (
      !state.waitingJobId ||
      !state.tokenData ||
      inFlightRef.current ||
      isActionBusy ||
      state.isInFlight
    ) {
      return;
    }
    inFlightRef.current = true;
    setIsActionBusy(true);
    setIsInFlight(true);
    try {
      await finalizeProvedLaunch({
        jobId: state.waitingJobId,
        mintType: state.tokenData.mintType,
        collectionAddress: state.collectionAddress,
        nftAddress: state.tokenAddress,
        senderAddress: state.senderAddress || undefined,
        updateTimelineItem,
        setCollectionAddress,
        setTokenAddress,
        setIsCompleted,
        setCanRetryFresh,
        setWaitingJobId,
      });
    } catch {
      updateTimelineItem({
        groupId: "deploy",
        update: {
          lineId: "txProved",
          content: renderUnknownOutcomeNotice({
            message:
              "Could not reach the server to re-check proof status. Use Check again shortly.",
            senderAddress: state.senderAddress || undefined,
          }),
          status: "warning",
        },
      });
    } finally {
      setIsInFlight(false);
      setIsActionBusy(false);
      inFlightRef.current = false;
    }
  };

  const handleTryAgainFresh = () => {
    if (inFlightRef.current || state.isInFlight) return;
    dispatch({ type: "RESET_LAUNCH", payload: { keepFormData: true } });
  };

  const handleCreateAnother = () => {
    if (inFlightRef.current || state.isInFlight) return;
    dispatch({ type: "RESET_LAUNCH", payload: { keepFormData: false } });
  };

  const showingProgress =
    state.tokenData !== null && state.timelineItems.length > 0;

  return (
    <>
      {showingProgress && state.tokenData ? (
        <TokenProgress
          caption={
            state.isCompleted
              ? state.tokenData.mintType === "collection"
                ? "NFT Collection Launched"
                : "NFT Minted"
              : state.tokenData.mintType === "collection"
                ? "Launching NFT Collection"
                : "Minting NFT"
          }
          mintType={state.tokenData.mintType}
          collectionAddress={state.collectionAddress}
          tokenAddress={state.tokenAddress}
          items={state.timelineItems}
          image={state.tokenData.imageURL}
          imageFile={state.tokenData.image}
          name={state.tokenData.name || state.tokenData.symbol}
          symbol={state.tokenData.symbol}
          backupArtifacts={state.backupArtifacts}
          isCompleted={state.isCompleted}
          canRetryFresh={state.canRetryFresh}
          canRetrySameSignedTx={state.retrySignedPayload !== null}
          waitingJobId={state.waitingJobId}
          isActionBusy={isActionBusy || state.isInFlight}
          onRetrySameSignedTx={() => {
            void handleRetrySameSignedTx();
          }}
          onCheckJobAgain={() => {
            void handleCheckJobAgain();
          }}
          onTryAgainFresh={handleTryAgainFresh}
          onCreateAnother={handleCreateAnother}
        />
      ) : (
        <LaunchForm
          initialData={state.tokenData}
          onLaunch={handleLaunchButtonClick}
        />
      )}

      <KeyBackupDialog
        open={backupRequest !== null}
        request={backupRequest}
        onResolve={handleBackupResolve}
      />
    </>
  );
};

export default LaunchToken;
