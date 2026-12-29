"use client";

import type React from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "react-toastify";
import {
  KeyBackupDialog,
  type KeyBackupOutcome,
  type KeyBackupRequest,
} from "@/components/launch/KeyBackupDialog";
import type {
  TimeLineItem,
  TimelineGroup,
  TimelineGroupDated,
} from "@/components/timeline/TimeLine";
import {
  type LaunchBackupArtifacts,
  type PersistedLaunchProgress,
  clearPersistedLaunchProgress,
  readPersistedLaunchProgress,
  useLaunchToken,
  writePersistedLaunchProgress,
} from "@/context/launch";
import { proveTransaction } from "@/lib/api";
import { LOST_OUTCOME_WARNING } from "@/lib/api-errors";
import { explorerAccountUrl, explorerTransactionUrl } from "@/lib/chain";
import { extractPositiveDraftId } from "@/lib/cms";
import { signAndDeleteDraft } from "@/lib/draft-delete";
import type { LaunchCollectionData, SourceDraftRef } from "@/lib/token";
import { LaunchForm } from "./LaunchForm";
import { TokenProgress } from "./TokenProgress";
import { finalizeProvedLaunch, launchNFT, stopCelebration } from "./lib/launch";
import { renderUnknownOutcomeNotice } from "./lib/mina-tx";
import type { SignedProvePayload } from "./lib/mint";

function buildHydratedTimeline(
  progress: PersistedLaunchProgress
): TimelineGroupDated[] {
  const displayAddress =
    progress.mintType === "collection"
      ? progress.collectionAddress
      : progress.tokenAddress;

  const lines: TimeLineItem[] = [
    {
      lineId: "txPrepared",
      content:
        progress.mintType === "collection"
          ? "Collection launch transaction built"
          : "NFT mint transaction built",
      status: "success",
    },
    {
      lineId: "txSigned",
      content: "Transaction signed in Auro Wallet",
      status: "success",
    },
    {
      lineId: "tokenAddress",
      content: (
        <>
          {progress.mintType === "collection" ? "Collection" : "NFT"} address:{" "}
          <a
            href={`${explorerAccountUrl()}${encodeURIComponent(displayAddress)}`}
            className="break-all font-mono text-xs text-accent hover:underline dark:text-accent-light"
            target="_blank"
            rel="noopener noreferrer"
          >
            {displayAddress}
          </a>
        </>
      ),
      status: "success",
    },
  ];

  if (progress.status === "completed") {
    lines.push(
      {
        lineId: "txProved",
        content: "Transaction is proved",
        status: "success",
      },
      {
        lineId: "txSent",
        content: progress.txHash ? (
          <>
            Transaction is{" "}
            <a
              href={`${explorerTransactionUrl()}${encodeURIComponent(progress.txHash)}`}
              className="text-accent hover:underline dark:text-accent-light"
              target="_blank"
              rel="noopener noreferrer"
            >
              sent
            </a>{" "}
            (
            <span className="font-mono text-xs">
              {progress.txHash.slice(0, 14)}…
            </span>
            )
          </>
        ) : (
          "Transaction is sent"
        ),
        status: "success",
      },
      {
        lineId: "txIncluded",
        content: progress.txHash ? (
          <>
            Transaction is{" "}
            <a
              href={`${explorerTransactionUrl()}${encodeURIComponent(progress.txHash)}`}
              className="text-accent hover:underline dark:text-accent-light"
              target="_blank"
              rel="noopener noreferrer"
            >
              included
            </a>{" "}
            in the block
          </>
        ) : (
          "Transaction confirmed on Mina."
        ),
        status: "success",
      },
      {
        lineId: "minted",
        content: "Transaction confirmed on Mina.",
        status: "success",
      }
    );
  } else if (progress.status === "proving") {
    lines.push({
      lineId: "txProved",
      content: "Resuming status check for your signed transaction...",
      status: "waiting",
    });
  } else {
    lines.push({
      lineId: "txProved",
      content: renderUnknownOutcomeNotice({
        message:
          progress.lastError ||
          `Job ID: ${progress.jobId}. Use Check again to re-check status.`,
        senderAddress: progress.senderAddress,
        txHash: progress.txHash,
      }),
      status: "warning",
    });
  }

  return [
    {
      groupId: "deploy",
      status:
        progress.status === "completed"
          ? "success"
          : progress.status === "proving"
            ? "waiting"
            : "warning",
      title:
        progress.mintType === "collection"
          ? `Launching collection ${progress.name}`
          : `Minting NFT ${progress.name}`,
      successTitle:
        progress.mintType === "collection"
          ? `Collection ${progress.name} launched`
          : `NFT ${progress.name} minted`,
      errorTitle:
        progress.mintType === "collection"
          ? `Failed to launch collection ${progress.name}`
          : `Failed to mint NFT ${progress.name}`,
      requiredForSuccess: [
        "txPrepared",
        "txSigned",
        "txProved",
        "minted",
      ],
      lines,
      time: Date.now(),
    },
  ];
}

const LaunchToken: React.FC = () => {
  const { state, dispatch } = useLaunchToken();

  const [backupRequest, setBackupRequest] = useState<KeyBackupRequest | null>(
    null
  );
  const backupResolverRef = useRef<((outcome: KeyBackupOutcome) => void) | null>(
    null
  );
  const inFlightRef = useRef(false);
  const hydratedRef = useRef(false);
  const didHydrateRef = useRef(false);
  const hasExistingLaunchRef = useRef(
    state.tokenData !== null || state.timelineItems.length > 0
  );
  hasExistingLaunchRef.current =
    state.tokenData !== null || state.timelineItems.length > 0;
  const isMountedRef = useRef(true);
  const [isActionBusy, setIsActionBusy] = useState(false);
  const [deletingMintedDraft, setDeletingMintedDraft] = useState(false);
  const [mintedDraftDeleted, setMintedDraftDeleted] = useState(false);
  const [mintedDraftDismissed, setMintedDraftDismissed] = useState(false);
  const [mintedDraftError, setMintedDraftError] = useState<string | undefined>(
    undefined
  );
  const draftDeleteGenRef = useRef(0);
  const deletingMintedDraftRef = useRef(false);

  const resetMintedDraftPrompt = useCallback(() => {
    draftDeleteGenRef.current += 1;
    deletingMintedDraftRef.current = false;
    setDeletingMintedDraft(false);
    setMintedDraftDeleted(false);
    setMintedDraftDismissed(false);
    setMintedDraftError(undefined);
  }, []);

  // Cancel pending key-backup dialog, polling, and active confetti cleanly if component unmounts
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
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
    (params: {
      groupId: string;
      update: TimeLineItem;
      replaceWaitingLines?: boolean;
    }) => {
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

  const setActiveJobId = useCallback(
    (jobId: string | null) => {
      dispatch({ type: "SET_ACTIVE_JOB_ID", payload: jobId });
    },
    [dispatch]
  );

  const setTxHash = useCallback(
    (hash: string) => {
      dispatch({ type: "SET_TX_HASH", payload: hash });
    },
    [dispatch]
  );

  const setHasSigned = useCallback(
    (signed: boolean) => {
      dispatch({ type: "SET_HAS_SIGNED", payload: signed });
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

  // B3: Warn before leaving/reloading while signed launch is actively in progress, holds a retry payload,
  // or holds in-memory backup downloads that would be lost (once persisted to sessionStorage and idle, closing is safe).
  useEffect(() => {
    const hasUnsavedInMemoryState =
      state.isInFlight ||
      state.retrySignedPayload !== null ||
      Boolean(
        state.backupArtifacts.encryptedKeysJson ||
          state.backupArtifacts.privateMetadata
      ) ||
      !state.activeJobId;
    const shouldWarnBeforeUnload =
      state.hasSigned &&
      !state.isCompleted &&
      !state.canRetryFresh &&
      hasUnsavedInMemoryState;
    if (!shouldWarnBeforeUnload) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, [
    state.hasSigned,
    state.isCompleted,
    state.canRetryFresh,
    state.isInFlight,
    state.retrySignedPayload,
    state.backupArtifacts.encryptedKeysJson,
    state.backupArtifacts.privateMetadata,
    state.activeJobId,
  ]);

  // B3: Restore non-secret launch tracking from sessionStorage after leaving/reloading /create
  useEffect(() => {
    if (!hydratedRef.current) {
      hydratedRef.current = true;
      if (hasExistingLaunchRef.current) {
        return undefined;
      }

      const initialPersisted = readPersistedLaunchProgress();
      if (!initialPersisted) {
        return undefined;
      }

      dispatch({
        type: "HYDRATE_PERSISTED_LAUNCH",
        payload: {
          progress: initialPersisted,
          timelineGroups: buildHydratedTimeline(initialPersisted),
        },
      });
      if (initialPersisted.status === "completed") {
        clearPersistedLaunchProgress();
        return undefined;
      }
      didHydrateRef.current = true;
    }

    if (!didHydrateRef.current) {
      return undefined;
    }

    const persisted = readPersistedLaunchProgress();
    if (persisted?.status !== "proving" || inFlightRef.current) {
      return undefined;
    }

    let effectCancelled = false;
    inFlightRef.current = true;
    setIsInFlight(true);
    const hydratedSourceDraft: SourceDraftRef | undefined =
      persisted.mintType === "nft" && persisted.sourceDraftId !== undefined
        ? {
            collectionAddress: persisted.collectionAddress,
            cmsId: persisted.sourceDraftId,
            ...(persisted.sourceDraftName
              ? { nftName: persisted.sourceDraftName }
              : {}),
          }
        : undefined;
    void finalizeProvedLaunch({
      jobId: persisted.jobId,
      mintType: persisted.mintType,
      collectionAddress: persisted.collectionAddress,
      nftAddress: persisted.tokenAddress,
      senderAddress: persisted.senderAddress,
      name: persisted.name,
      symbol: persisted.symbol,
      imageURL: persisted.imageURL,
      sourceDraft: hydratedSourceDraft,
      initialTxHash: persisted.txHash,
      updateTimelineItem,
      setCollectionAddress,
      setTokenAddress,
      setActiveJobId,
      setTxHash,
      setIsCompleted,
      setCanRetryFresh,
      setWaitingJobId,
      isCancelled: () => effectCancelled || !isMountedRef.current,
    })
      .catch(() => {
        if (effectCancelled || !isMountedRef.current) return;
        updateTimelineItem({
          groupId: "deploy",
          update: {
            lineId: "txProved",
            content: renderUnknownOutcomeNotice({
              message:
                "Could not reach the server to resume status check. Use Check again shortly.",
              senderAddress: persisted.senderAddress,
              txHash: persisted.txHash,
            }),
            status: "warning",
          },
          replaceWaitingLines: true,
        });
        writePersistedLaunchProgress({
          ...persisted,
          status: "unknown_outcome",
          lastError:
            "Could not reach the server to resume status check. Use Check again shortly.",
        });
        setWaitingJobId(persisted.jobId);
        setCanRetryFresh(false);
      })
      .finally(() => {
        if (!effectCancelled) {
          inFlightRef.current = false;
          if (isMountedRef.current) {
            setIsInFlight(false);
          }
        }
      });

    return () => {
      effectCancelled = true;
      inFlightRef.current = false;
    };
  }, [
    dispatch,
    setActiveJobId,
    setCanRetryFresh,
    setCollectionAddress,
    setIsCompleted,
    setIsInFlight,
    setTokenAddress,
    setTxHash,
    setWaitingJobId,
    updateTimelineItem,
  ]);

  // Round 3 Point 4: Keep one-shot completed launch cleanup consistent across BFCache (Browser Back) returns
  useEffect(() => {
    if (!state.isCompleted) return undefined;
    const handlePageShow = (event: PageTransitionEvent) => {
      if (!event.persisted || inFlightRef.current) return;
      const persisted = readPersistedLaunchProgress();
      if (persisted?.status === "completed") {
        clearPersistedLaunchProgress();
      } else if (!persisted) {
        resetMintedDraftPrompt();
        dispatch({ type: "RESET_LAUNCH", payload: { keepFormData: false } });
      }
    };
    window.addEventListener("pageshow", handlePageShow);
    return () => {
      window.removeEventListener("pageshow", handlePageShow);
    };
  }, [dispatch, resetMintedDraftPrompt, state.isCompleted]);

  const handleLaunchButtonClick = (data: LaunchCollectionData) => {
    if (inFlightRef.current || state.isInFlight) return;
    inFlightRef.current = true;
    resetMintedDraftPrompt();
    clearPersistedLaunchProgress();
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
      setActiveJobId,
      setTxHash,
      setHasSigned,
      setBackupArtifacts,
      setIsCompleted,
      setIsInFlight,
      setCanRetryFresh,
      setWaitingJobId,
      setRetrySignedPayload,
      onImageUploaded,
      requestKeyBackup,
      isCancelled: () => !isMountedRef.current,
    }).finally(() => {
      inFlightRef.current = false;
    });
  };

  // D1: Retry at most once with the exact same signed transaction payload (same nonce, never building a new tx)
  const handleRetrySameSignedTx = async () => {
    const payload = state.retrySignedPayload;
    if (
      !payload ||
      state.hasRetriedSameSigned ||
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
    let submittedJobId: string | undefined;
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
        if (!isMountedRef.current) return;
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
            content: renderUnknownOutcomeNotice({
              message: isUnknownOutcome
                ? LOST_OUTCOME_WARNING
                : errorReply.error,
              senderAddress: state.senderAddress || undefined,
            }),
            status: isUnknownOutcome ? "warning" : "error",
          },
        });
        return;
      }

      submittedJobId = proveReply.jobId;
      // Persist immediately even if component unmounts before finalizeProvedLaunch starts
      if (state.senderAddress) {
        writePersistedLaunchProgress({
          version: 1,
          jobId: submittedJobId,
          mintType: state.tokenData.mintType,
          collectionAddress: payload.collectionAddress,
          tokenAddress:
            state.tokenData.mintType === "collection"
              ? payload.collectionAddress
              : payload.nftAddress,
          senderAddress: state.senderAddress,
          name: state.tokenData.name,
          symbol: state.tokenData.symbol,
          imageURL: state.tokenData.imageURL,
          ...(state.tokenData.sourceDraft?.cmsId !== undefined
            ? { sourceDraftId: state.tokenData.sourceDraft.cmsId }
            : {}),
          ...(state.tokenData.sourceDraft?.nftName
            ? { sourceDraftName: state.tokenData.sourceDraft.nftName }
            : {}),
          status: "proving",
        });
      }
      if (!isMountedRef.current) return;

      setHasRetriedSameSigned(true);
      setRetrySignedPayload(null);
      await finalizeProvedLaunch({
        jobId: submittedJobId,
        mintType: state.tokenData.mintType,
        collectionAddress: payload.collectionAddress,
        nftAddress: payload.nftAddress,
        senderAddress: state.senderAddress || undefined,
        name: state.tokenData.name,
        symbol: state.tokenData.symbol,
        imageURL: state.tokenData.imageURL,
        sourceDraft: state.tokenData.sourceDraft,
        updateTimelineItem,
        setCollectionAddress,
        setTokenAddress,
        setActiveJobId,
        setTxHash,
        setIsCompleted,
        setCanRetryFresh,
        setWaitingJobId,
        isCancelled: () => !isMountedRef.current,
      });
    } catch {
      if (!isMountedRef.current) return;
      setRetrySignedPayload(null);
      setCanRetryFresh(false);
      if (submittedJobId) {
        setWaitingJobId(submittedJobId);
        if (state.senderAddress && state.tokenData) {
          writePersistedLaunchProgress({
            version: 1,
            jobId: submittedJobId,
            txHash: state.txHash || undefined,
            mintType: state.tokenData.mintType,
            collectionAddress: payload.collectionAddress,
            tokenAddress:
              state.tokenData.mintType === "collection"
                ? payload.collectionAddress
                : payload.nftAddress,
            senderAddress: state.senderAddress,
            name: state.tokenData.name,
            symbol: state.tokenData.symbol,
            imageURL: state.tokenData.imageURL,
            ...(state.tokenData.sourceDraft?.cmsId !== undefined
              ? { sourceDraftId: state.tokenData.sourceDraft.cmsId }
              : {}),
            ...(state.tokenData.sourceDraft?.nftName
              ? { sourceDraftName: state.tokenData.sourceDraft.nftName }
              : {}),
            status: "unknown_outcome",
            lastError: LOST_OUTCOME_WARNING,
          });
        }
      }
      updateTimelineItem({
        groupId: "deploy",
        update: {
          lineId: "txProved",
          content: renderUnknownOutcomeNotice({
            message: LOST_OUTCOME_WARNING,
            senderAddress: state.senderAddress || undefined,
            txHash: state.txHash || undefined,
          }),
          status: "warning",
        },
        replaceWaitingLines: true,
      });
    } finally {
      if (isMountedRef.current) {
        setIsInFlight(false);
        setIsActionBusy(false);
      }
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
        name: state.tokenData.name,
        symbol: state.tokenData.symbol,
        imageURL: state.tokenData.imageURL,
        sourceDraft: state.tokenData.sourceDraft,
        initialTxHash: state.txHash || undefined,
        updateTimelineItem,
        setCollectionAddress,
        setTokenAddress,
        setActiveJobId,
        setTxHash,
        setIsCompleted,
        setCanRetryFresh,
        setWaitingJobId,
        isCancelled: () => !isMountedRef.current,
      });
    } catch {
      if (!isMountedRef.current) return;
      updateTimelineItem({
        groupId: "deploy",
        update: {
          lineId: "txProved",
          content: renderUnknownOutcomeNotice({
            message:
              "Could not reach the server to re-check proof status. Use Check again shortly.",
            senderAddress: state.senderAddress || undefined,
            txHash: state.txHash || undefined,
          }),
          status: "warning",
        },
        replaceWaitingLines: true,
      });
    } finally {
      if (isMountedRef.current) {
        setIsInFlight(false);
        setIsActionBusy(false);
      }
      inFlightRef.current = false;
    }
  };

  const handleTryAgainFresh = () => {
    if (inFlightRef.current || state.isInFlight) return;
    resetMintedDraftPrompt();
    clearPersistedLaunchProgress();
    dispatch({ type: "RESET_LAUNCH", payload: { keepFormData: true } });
  };

  const handleCreateAnother = () => {
    if (inFlightRef.current || state.isInFlight) return;
    resetMintedDraftPrompt();
    clearPersistedLaunchProgress();
    dispatch({ type: "RESET_LAUNCH", payload: { keepFormData: false } });
  };

  // D3/E1/E2: Offer signed ID-based deletion of the saved draft after a successful NFT mint
  const handleDeleteMintedDraft = async () => {
    const sourceDraft = state.tokenData?.sourceDraft;
    const validDraftId = sourceDraft
      ? extractPositiveDraftId(sourceDraft.cmsId)
      : undefined;
    if (
      !sourceDraft ||
      validDraftId === undefined ||
      !state.isCompleted ||
      deletingMintedDraftRef.current ||
      deletingMintedDraft ||
      mintedDraftDeleted
    ) {
      return;
    }

    const myGen = ++draftDeleteGenRef.current;
    deletingMintedDraftRef.current = true;
    setDeletingMintedDraft(true);
    setMintedDraftError(undefined);

    try {
      const result = await signAndDeleteDraft({
        collectionAddress: sourceDraft.collectionAddress,
        id: validDraftId,
        nftName: sourceDraft.nftName,
        expectedAccount: state.senderAddress || undefined,
        isCancelled: () =>
          !isMountedRef.current || draftDeleteGenRef.current !== myGen,
      });

      if (!isMountedRef.current || draftDeleteGenRef.current !== myGen) return;

      if (result.status === "cancelled") return;

      if (result.status === "account_changed") {
        setMintedDraftError(
          "Switch Auro Wallet back to the account that created this draft to delete it."
        );
        return;
      }

      if (result.status === "error") {
        setMintedDraftError(result.error);
        return;
      }

      setMintedDraftDeleted(true);
      setMintedDraftError(undefined);
      clearPersistedLaunchProgress();
      toast.success(
        result.deleted === 0
          ? "Saved draft was already removed from the server."
          : "Saved draft deleted."
      );
    } finally {
      if (draftDeleteGenRef.current === myGen) {
        deletingMintedDraftRef.current = false;
        if (isMountedRef.current) {
          setDeletingMintedDraft(false);
        }
      }
    }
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
          hasSigned={state.hasSigned}
          isCompleted={state.isCompleted}
          canRetryFresh={state.canRetryFresh}
          canRetrySameSignedTx={state.retrySignedPayload !== null}
          waitingJobId={state.waitingJobId}
          isActionBusy={isActionBusy || state.isInFlight}
          sourceDraft={
            state.tokenData.mintType === "nft"
              ? state.tokenData.sourceDraft
              : undefined
          }
          draftDeleted={mintedDraftDeleted}
          draftDeleteDismissed={mintedDraftDismissed}
          deletingDraft={deletingMintedDraft}
          draftDeleteError={mintedDraftError}
          onDeleteDraft={() => {
            void handleDeleteMintedDraft();
          }}
          onDismissDeleteDraft={() => {
            setMintedDraftDismissed(true);
            setMintedDraftError(undefined);
          }}
          onRetrySameSignedTx={() => {
            void handleRetrySameSignedTx();
          }}
          onCheckJobAgain={() => {
            void handleCheckJobAgain();
          }}
          onTryAgainFresh={handleTryAgainFresh}
          onCreateAnother={handleCreateAnother}
          onDismissWaiting={handleCreateAnother}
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
