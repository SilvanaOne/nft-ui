"use client";

import confetti from "canvas-confetti";
import type {
  KeyBackupOutcome,
  KeyBackupRequest,
} from "@/components/launch/KeyBackupDialog";
import type { TimelineGroup } from "@/components/timeline/TimeLine";
import {
  type LaunchBackupArtifacts,
  type PersistedLaunchStatus,
  clearPersistedLaunchProgress,
  writePersistedLaunchProgress,
} from "@/context/launch";
import { checkProveQuota } from "@/lib/api";
import {
  LOST_OUTCOME_WARNING,
  extractBackendErrorMessage,
} from "@/lib/api-errors";
import { explorerAccountUrl, getChain } from "@/lib/chain";
import { ensureIpfsImageUrl } from "@/lib/ipfs-client";
import { log } from "@/lib/log";
import type { LaunchCollectionData, SourceDraftRef } from "@/lib/token";
import { toSafeHttpsUrl } from "@/lib/validation";
import { connectWallet, getWalletInfo } from "@/lib/wallet";
import {
  type GroupId,
  type UpdateTimelineItemFunction,
  messages,
} from "./messages";
import {
  type ProveWaitOutcome,
  renderUnknownOutcomeNotice,
  waitForContractVerification,
  waitForProveJob,
} from "./mina-tx";
import { type SignedProvePayload, mintNFT } from "./mint";

let activeConfettiTimer: ReturnType<typeof setInterval> | null = null;

export function stopCelebration(): void {
  if (activeConfettiTimer !== null) {
    clearInterval(activeConfettiTimer);
    activeConfettiTimer = null;
  }
  if (typeof window !== "undefined") {
    confetti.reset();
  }
}

export function celebrateSuccessIfAllowed(): void {
  if (typeof window === "undefined") return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    return;
  }
  if (activeConfettiTimer !== null) {
    clearInterval(activeConfettiTimer);
    activeConfettiTimer = null;
  }
  const end = Date.now() + 4000;
  activeConfettiTimer = setInterval(() => {
    if (Date.now() > end || document.visibilityState === "hidden") {
      if (activeConfettiTimer !== null) {
        clearInterval(activeConfettiTimer);
        activeConfettiTimer = null;
      }
      return;
    }
    void confetti({
      particleCount: 40,
      startVelocity: 25,
      spread: 260,
      origin: {
        x: Math.random(),
        y: Math.random() * 0.6,
      },
    });
  }, 300);
}

export async function finalizeProvedLaunch(params: {
  jobId: string;
  mintType: "collection" | "nft";
  collectionAddress: string;
  nftAddress: string;
  senderAddress?: string;
  name?: string;
  symbol?: string;
  imageURL?: string;
  sourceDraft?: SourceDraftRef;
  initialTxHash?: string;
  updateTimelineItem: UpdateTimelineItemFunction;
  setCollectionAddress: (addr: string) => void;
  setTokenAddress: (addr: string) => void;
  setActiveJobId?: (jobId: string | null) => void;
  setTxHash?: (hash: string) => void;
  setIsCompleted: (done: boolean) => void;
  setCanRetryFresh: (can: boolean) => void;
  setWaitingJobId: (jobId: string | null) => void;
  isCancelled?: () => boolean;
}): Promise<ProveWaitOutcome> {
  const {
    jobId,
    mintType,
    collectionAddress,
    nftAddress,
    senderAddress,
    name,
    symbol,
    imageURL,
    sourceDraft,
    initialTxHash,
    updateTimelineItem,
    setCollectionAddress,
    setTokenAddress,
    setActiveJobId,
    setTxHash,
    setIsCompleted,
    setCanRetryFresh,
    setWaitingJobId,
    isCancelled,
  } = params;

  const displayAddress =
    mintType === "collection" ? collectionAddress : nftAddress;
  setCollectionAddress(collectionAddress);
  setTokenAddress(displayAddress);
  setActiveJobId?.(jobId);

  let latestTxHash: string | undefined = initialTxHash;
  if (latestTxHash) {
    setTxHash?.(latestTxHash);
  }
  const persistStatus = (status: PersistedLaunchStatus, lastError?: string) => {
    if (!senderAddress || !name) return;
    writePersistedLaunchProgress({
      version: 1,
      jobId,
      txHash: latestTxHash,
      mintType,
      collectionAddress,
      tokenAddress: displayAddress,
      senderAddress,
      name,
      symbol: symbol || "NFT",
      imageURL,
      ...(sourceDraft?.cmsId !== undefined
        ? { sourceDraftId: sourceDraft.cmsId }
        : {}),
      ...(sourceDraft?.nftName ? { sourceDraftName: sourceDraft.nftName } : {}),
      status,
      lastError,
    });
  };
  persistStatus("proving");

  updateTimelineItem({
    groupId: "deploy",
    update: {
      lineId: "tokenAddress",
      content: (
        <>
          {mintType === "collection" ? "Collection" : "NFT"} address:{" "}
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
  });

  updateTimelineItem({
    groupId: "deploy",
    update: {
      lineId: "txProved",
      content:
        "Proving transaction (this usually takes a few minutes)...",
      status: "waiting",
    },
  });

  const outcome = await waitForProveJob({
    jobId,
    groupId: "deploy",
    updateTimelineItem,
    type: "launch",
    senderAddress,
    knownTxHash: latestTxHash,
    isCancelled,
    onTxHash: (hash) => {
      latestTxHash = hash;
      setTxHash?.(hash);
      persistStatus("proving");
    },
  });

  if (isCancelled?.()) {
    return outcome;
  }

  if (outcome.status === "still_waiting") {
    setWaitingJobId(outcome.jobId);
    setCanRetryFresh(false);
    persistStatus("still_waiting");
    return outcome;
  }

  if (outcome.status === "failed") {
    setWaitingJobId(null);
    setCanRetryFresh(true);
    clearPersistedLaunchProgress();
    return outcome;
  }

  if (outcome.status === "unknown_outcome") {
    setWaitingJobId(outcome.jobId ?? null);
    setCanRetryFresh(false);
    if (outcome.txHash) {
      latestTxHash = outcome.txHash;
      setTxHash?.(outcome.txHash);
    }
    persistStatus("unknown_outcome", outcome.error);
    return outcome;
  }

  setWaitingJobId(null);
  const verified = await waitForContractVerification({
    groupId: "deploy",
    updateTimelineItem,
    collectionAddress,
    nftAddress: mintType === "nft" ? nftAddress : undefined,
    isCancelled,
  });

  if (isCancelled?.() || !verified) {
    return outcome;
  }

  setIsCompleted(true);
  setCanRetryFresh(false);
  persistStatus("completed");
  celebrateSuccessIfAllowed();
  return outcome;
}

export async function launchNFT(params: {
  data: LaunchCollectionData;
  addLog: (item: TimelineGroup) => void;
  updateTimelineItem: UpdateTimelineItemFunction;
  setCollectionAddress: (addr: string) => void;
  setTokenAddress: (addr: string) => void;
  setSenderAddress: (addr: string) => void;
  setActiveJobId: (jobId: string | null) => void;
  setTxHash: (hash: string) => void;
  setHasSigned: (signed: boolean) => void;
  setBackupArtifacts: (artifacts: LaunchBackupArtifacts) => void;
  setIsCompleted: (done: boolean) => void;
  setIsInFlight: (inFlight: boolean) => void;
  setCanRetryFresh: (can: boolean) => void;
  setWaitingJobId: (jobId: string | null) => void;
  setRetrySignedPayload: (payload: SignedProvePayload | null) => void;
  onImageUploaded?: (url: string) => void;
  requestKeyBackup: (request: KeyBackupRequest) => Promise<KeyBackupOutcome>;
  isCancelled?: () => boolean;
}): Promise<void> {
  const {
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
    isCancelled,
  } = params;

  const { name, image, imageURL, banner, bannerURL, adminAddress, mintType } =
    data;
  const chain = getChain();
  let signedByUser = false;
  let resolvedSender = adminAddress;
  let submittedJobId: string | undefined;
  let latestTxHash: string | undefined;
  let deployStarted = false;

  setIsInFlight(true);
  try {
    addLog({
      groupId: "verify",
      status: "waiting",
      title: `Verifying ${mintType === "collection" ? "collection" : "NFT"} data`,
      successTitle: "Data verified",
      errorTitle: "Verification failed",
      lines: [messages.verifyData],
      requiredForSuccess: ["verifyData"],
    });

    if (!adminAddress) {
      updateTimelineItem({ groupId: "verify", update: messages.adminRequired });
      setCanRetryFresh(true);
      return;
    }

    let walletInfo = await getWalletInfo();
    let connectError: string | undefined;
    if (!walletInfo.address || walletInfo.network !== chain) {
      const connectRes = await connectWallet();
      if (!connectRes.success) {
        connectError = connectRes.error;
      }
      walletInfo = await getWalletInfo();
    }

    if (!walletInfo.address || walletInfo.network !== chain) {
      updateTimelineItem({
        groupId: "verify",
        update: {
          lineId: "verifyData",
          content:
            connectError ||
            `Connect Auro Wallet on ${chain} and try again.`,
          status: "error",
        },
      });
      setCanRetryFresh(true);
      return;
    }

    if (walletInfo.address !== adminAddress) {
      updateTimelineItem({
        groupId: "verify",
        update: messages.adminAddressDoNotMatch,
      });
      setCanRetryFresh(true);
      return;
    }

    resolvedSender = walletInfo.address;
    setSenderAddress(walletInfo.address);

    updateTimelineItem({
      groupId: "verify",
      update: {
        lineId: "verifyData",
        content: `Connected wallet verified on ${chain}.`,
        status: "success",
      },
    });

    if (isCancelled?.()) return;

    const deployGroup: GroupId = "deploy";
    deployStarted = true;
    addLog({
      groupId: deployGroup,
      status: "waiting",
      title:
        mintType === "collection"
          ? `Launching collection ${name}`
          : `Minting NFT ${name}`,
      successTitle:
        mintType === "collection"
          ? `Collection ${name} launched`
          : `NFT ${name} minted`,
      errorTitle:
        mintType === "collection"
          ? `Failed to launch collection ${name}`
          : `Failed to mint NFT ${name}`,
      requiredForSuccess: [
        "txPrepared",
        "txSigned",
        "txProved",
        "minted",
      ],
      lines: [messages.txPrepared],
    });

    const willUploadMedia =
      (mintType === "collection" && Boolean(banner) && !bannerURL) ||
      (Boolean(image) && !imageURL);
    if (willUploadMedia) {
      let quotaCheck: Awaited<ReturnType<typeof checkProveQuota>> | null = null;
      try {
        quotaCheck = await checkProveQuota();
      } catch {
        quotaCheck = null;
      }
      if (isCancelled?.()) return;
      if (quotaCheck && !quotaCheck.success && quotaCheck.rateLimitedLocally) {
        updateTimelineItem({
          groupId: deployGroup,
          update: {
            lineId: "txPrepared",
            content: quotaCheck.error,
            status: "error",
          },
        });
        setCanRetryFresh(true);
        return;
      }
    }

    let finalBannerUrl: string | undefined;
    if (mintType === "collection") {
      updateTimelineItem({ groupId: deployGroup, update: messages.banner });
      const bannerUpload = await ensureIpfsImageUrl({
        file: banner,
        existingUrl: bannerURL,
      });
      if (isCancelled?.()) return;
      if (!bannerUpload.success || !bannerUpload.url) {
        updateTimelineItem({
          groupId: deployGroup,
          update: {
            lineId: "banner",
            content: bannerUpload.error || "Failed to upload banner to IPFS.",
            status: "error",
          },
        });
        setCanRetryFresh(true);
        return;
      }
      finalBannerUrl = bannerUpload.url;
      const safeBannerHref = toSafeHttpsUrl(finalBannerUrl);
      updateTimelineItem({
        groupId: deployGroup,
        update: {
          lineId: "banner",
          content: safeBannerHref ? (
            <>
              <a
                href={safeBannerHref}
                className="text-accent hover:underline dark:text-accent-light"
                target="_blank"
                rel="noopener noreferrer"
              >
                Banner
              </a>{" "}
              is ready on IPFS
            </>
          ) : (
            "Banner is ready on IPFS"
          ),
          status: "success",
        },
      });
    }

    updateTimelineItem({ groupId: deployGroup, update: messages.image });
    const imageUpload = await ensureIpfsImageUrl({
      file: image,
      existingUrl: imageURL,
    });
    if (isCancelled?.()) return;
    if (!imageUpload.success || !imageUpload.url) {
      updateTimelineItem({
        groupId: deployGroup,
        update: {
          lineId: "image",
          content: imageUpload.error || "Failed to upload image to IPFS.",
          status: "error",
        },
      });
      setCanRetryFresh(true);
      return;
    }

    const finalImageUrl = imageUpload.url;
    onImageUploaded?.(finalImageUrl);
    const safeImageHref = toSafeHttpsUrl(finalImageUrl);
    updateTimelineItem({
      groupId: deployGroup,
      update: {
        lineId: "image",
        content: safeImageHref ? (
          <>
            <a
              href={safeImageHref}
              className="text-accent hover:underline dark:text-accent-light"
              target="_blank"
              rel="noopener noreferrer"
            >
              Image
            </a>{" "}
            is ready on IPFS
          </>
        ) : (
          "Image is ready on IPFS"
        ),
        status: "success",
      },
    });

    const mintResult = await mintNFT({
      data,
      image: finalImageUrl,
      banner: finalBannerUrl,
      sender: walletInfo.address,
      groupId: deployGroup,
      updateTimelineItem,
      requestKeyBackup,
      onBackupReady: setBackupArtifacts,
      onSigned: () => {
        signedByUser = true;
        setHasSigned(true);
      },
      isCancelled,
    });

    if (mintResult.success || mintResult.signedByUser) {
      signedByUser = true;
      setHasSigned(true);
    }

    if (!mintResult.success) {
      if (isCancelled?.() && !mintResult.signedByUser) return;
      if (mintResult.retrySignedPayload) {
        setRetrySignedPayload(mintResult.retrySignedPayload);
        setBackupArtifacts({
          encryptedKeysJson: mintResult.retrySignedPayload.encryptedKeysJson,
          keysFileName: mintResult.retrySignedPayload.keysFileName,
          privateMetadata: mintResult.retrySignedPayload.privateMetadata,
          metadataFileName: mintResult.retrySignedPayload.metadataFileName,
        });
      }
      // D1: Only allow building a brand-new transaction if the user never signed
      setCanRetryFresh(!mintResult.signedByUser);
      return;
    }

    submittedJobId = mintResult.jobId;
    setBackupArtifacts({
      encryptedKeysJson: mintResult.encryptedKeysJson,
      keysFileName: mintResult.keysFileName,
      privateMetadata: mintResult.privateMetadata,
      metadataFileName: mintResult.metadataFileName,
    });

    await finalizeProvedLaunch({
      jobId: mintResult.jobId,
      mintType,
      collectionAddress: mintResult.collectionAddress,
      nftAddress: mintResult.nftAddress,
      senderAddress: walletInfo.address,
      name,
      symbol: data.symbol,
      imageURL: finalImageUrl,
      sourceDraft: data.sourceDraft,
      updateTimelineItem,
      setCollectionAddress,
      setTokenAddress,
      setActiveJobId,
      setTxHash: (hash) => {
        latestTxHash = hash;
        setTxHash(hash);
      },
      setIsCompleted,
      setCanRetryFresh,
      setWaitingJobId,
      isCancelled,
    });
  } catch (error: unknown) {
    const errorMsg = extractBackendErrorMessage(
      error,
      "Unexpected error during launch."
    );
    log.error("launch_nft_unexpected_error", { message: errorMsg });
    if (isCancelled?.()) return;
    if (signedByUser) {
      setCanRetryFresh(false);
      if (submittedJobId) {
        setWaitingJobId(submittedJobId);
      }
      if (deployStarted) {
        updateTimelineItem({
          groupId: "deploy",
          update: {
            lineId: "txProved",
            content: renderUnknownOutcomeNotice({
              message: LOST_OUTCOME_WARNING,
              senderAddress: resolvedSender || undefined,
              txHash: latestTxHash,
            }),
            status: "warning",
          },
          replaceWaitingLines: true,
        });
      } else {
        addLog({
          groupId: "error",
          status: "warning",
          title: "Check launch status",
          lines: [
            {
              lineId: "error",
              content: renderUnknownOutcomeNotice({
                message: LOST_OUTCOME_WARNING,
                senderAddress: resolvedSender || undefined,
                txHash: latestTxHash,
              }),
              status: "warning",
            },
          ],
        });
      }
    } else {
      setCanRetryFresh(true);
      if (deployStarted) {
        updateTimelineItem({
          groupId: "deploy",
          update: { lineId: "error", content: errorMsg, status: "error" },
          replaceWaitingLines: true,
        });
      } else {
        addLog({
          groupId: "error",
          status: "error",
          title: "Launch error",
          lines: [{ lineId: "error", content: errorMsg, status: "error" }],
        });
      }
    }
  } finally {
    if (!isCancelled?.()) {
      setIsInFlight(false);
    }
  }
}
