"use client";

import type React from "react";
import { type ReactNode, createContext, useContext, useReducer } from "react";
import type { SignedProvePayload } from "@/components/launch/lib/mint";
import {
  type TimeLineItem,
  type TimelineGroup,
  type TimelineGroupDated,
  addTimelineGroup,
  deleteTimelineGroup,
  updateTimelineGroup,
  updateTimelineItem,
} from "@/components/timeline/TimeLine";
import { getChain } from "@/lib/chain";
import type { LaunchCollectionData } from "@/lib/token";
import {
  isAllowedPinataIpfsUrl,
  isValidMinaAddress,
} from "@/lib/validation";

const LAUNCH_PROGRESS_TTL_MS = 24 * 60 * 60 * 1000;

function getLaunchProgressStorageKey(): string {
  return `minanft:launch-progress:${getChain()}:v1`;
}

export type PersistedLaunchStatus =
  | "proving"
  | "still_waiting"
  | "unknown_outcome"
  | "completed";

export interface PersistedLaunchProgress {
  version: 1;
  chain: "mina:mainnet" | "mina:devnet";
  savedAt: number;
  jobId: string;
  txHash?: string;
  mintType: "collection" | "nft";
  collectionAddress: string;
  tokenAddress: string;
  senderAddress: string;
  name: string;
  symbol: string;
  imageURL?: string;
  sourceDraftId?: number;
  sourceDraftName?: string;
  status: PersistedLaunchStatus;
  lastError?: string;
}

export function readPersistedLaunchProgress(): PersistedLaunchProgress | null {
  if (typeof window === "undefined") return null;
  const storageKey = getLaunchProgressStorageKey();
  const activeChain = getChain();
  try {
    const raw = window.sessionStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      window.sessionStorage.removeItem(storageKey);
      return null;
    }
    const obj = parsed as Record<string, unknown>;
    if (obj.version !== 1 || obj.chain !== activeChain) {
      window.sessionStorage.removeItem(storageKey);
      return null;
    }
    if (
      typeof obj.savedAt !== "number" ||
      !Number.isFinite(obj.savedAt) ||
      Date.now() - obj.savedAt > LAUNCH_PROGRESS_TTL_MS ||
      obj.savedAt > Date.now() + 60_000
    ) {
      window.sessionStorage.removeItem(storageKey);
      return null;
    }
    if (
      typeof obj.jobId !== "string" ||
      obj.jobId.trim().length === 0 ||
      obj.jobId.trim().length > 128
    ) {
      window.sessionStorage.removeItem(storageKey);
      return null;
    }
    if (obj.mintType !== "collection" && obj.mintType !== "nft") {
      window.sessionStorage.removeItem(storageKey);
      return null;
    }
    if (
      !isValidMinaAddress(obj.collectionAddress) ||
      !isValidMinaAddress(obj.tokenAddress) ||
      !isValidMinaAddress(obj.senderAddress)
    ) {
      window.sessionStorage.removeItem(storageKey);
      return null;
    }
    if (
      typeof obj.name !== "string" ||
      obj.name.trim().length === 0 ||
      obj.name.trim().length > 128
    ) {
      window.sessionStorage.removeItem(storageKey);
      return null;
    }
    if (typeof obj.symbol !== "string" || obj.symbol.trim().length > 32) {
      window.sessionStorage.removeItem(storageKey);
      return null;
    }
    if (
      obj.status !== "proving" &&
      obj.status !== "still_waiting" &&
      obj.status !== "unknown_outcome" &&
      obj.status !== "completed"
    ) {
      window.sessionStorage.removeItem(storageKey);
      return null;
    }
    const imageURL =
      typeof obj.imageURL === "string" && isAllowedPinataIpfsUrl(obj.imageURL)
        ? obj.imageURL
        : undefined;
    const txHash =
      typeof obj.txHash === "string" &&
      obj.txHash.trim().length > 0 &&
      obj.txHash.trim().length <= 128
        ? obj.txHash.trim()
        : undefined;
    const lastError =
      typeof obj.lastError === "string" && obj.lastError.trim().length > 0
        ? obj.lastError.trim().slice(0, 1000)
        : undefined;
    const sourceDraftId =
      typeof obj.sourceDraftId === "number" &&
      Number.isSafeInteger(obj.sourceDraftId) &&
      obj.sourceDraftId > 0
        ? obj.sourceDraftId
        : undefined;
    const sourceDraftName =
      typeof obj.sourceDraftName === "string" &&
      obj.sourceDraftName.trim().length > 0 &&
      obj.sourceDraftName.trim().length <= 128
        ? obj.sourceDraftName.trim()
        : undefined;
    return {
      version: 1,
      chain: activeChain,
      savedAt: obj.savedAt,
      jobId: obj.jobId.trim(),
      txHash,
      mintType: obj.mintType,
      collectionAddress: obj.collectionAddress,
      tokenAddress: obj.tokenAddress,
      senderAddress: obj.senderAddress,
      name: obj.name.trim(),
      symbol: obj.symbol.trim() || "NFT",
      imageURL,
      ...(sourceDraftId !== undefined ? { sourceDraftId } : {}),
      ...(sourceDraftId !== undefined && sourceDraftName
        ? { sourceDraftName }
        : {}),
      status: obj.status,
      lastError,
    };
  } catch {
    try {
      window.sessionStorage.removeItem(storageKey);
    } catch {
      // Ignore cleanup failure
    }
    return null;
  }
}

export function writePersistedLaunchProgress(
  progress: Omit<PersistedLaunchProgress, "chain" | "savedAt"> & {
    chain?: "mina:mainnet" | "mina:devnet";
    savedAt?: number;
  }
): void {
  if (typeof window === "undefined") return;
  try {
    const activeChain = getChain();
    // Strictly persist only non-secret public tracking fields — never keys, passwords, or signed payloads
    const sanitizedDraftId =
      typeof progress.sourceDraftId === "number" &&
      Number.isSafeInteger(progress.sourceDraftId) &&
      progress.sourceDraftId > 0
        ? progress.sourceDraftId
        : undefined;
    const sanitized: PersistedLaunchProgress = {
      version: 1,
      chain: activeChain,
      savedAt: progress.savedAt ?? Date.now(),
      jobId: progress.jobId.slice(0, 128),
      ...(progress.txHash ? { txHash: progress.txHash.slice(0, 128) } : {}),
      mintType: progress.mintType,
      collectionAddress: progress.collectionAddress,
      tokenAddress: progress.tokenAddress,
      senderAddress: progress.senderAddress,
      name: progress.name.slice(0, 128),
      symbol: (progress.symbol || "NFT").slice(0, 32),
      ...(progress.imageURL && isAllowedPinataIpfsUrl(progress.imageURL)
        ? { imageURL: progress.imageURL }
        : {}),
      ...(sanitizedDraftId !== undefined
        ? { sourceDraftId: sanitizedDraftId }
        : {}),
      ...(sanitizedDraftId !== undefined &&
      progress.sourceDraftName &&
      progress.sourceDraftName.trim().length > 0
        ? { sourceDraftName: progress.sourceDraftName.trim().slice(0, 128) }
        : {}),
      status: progress.status,
      ...(progress.lastError
        ? { lastError: progress.lastError.slice(0, 1000) }
        : {}),
    };
    window.sessionStorage.setItem(
      getLaunchProgressStorageKey(),
      JSON.stringify(sanitized)
    );
  } catch {
    // Ignore storage quota or private-mode failures
  }
}

export function clearPersistedLaunchProgress(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(getLaunchProgressStorageKey());
  } catch {
    // Ignore storage failures
  }
}

export interface LaunchBackupArtifacts {
  encryptedKeysJson?: string;
  keysFileName?: string;
  privateMetadata?: string;
  metadataFileName?: string;
}

export interface LaunchTokenState {
  timelineItems: TimelineGroupDated[];
  tokenData: LaunchCollectionData | null;
  totalSupply: number;
  collectionAddress: string;
  tokenAddress: string;
  senderAddress: string;
  activeJobId: string | null;
  txHash: string;
  hasSigned: boolean;
  isLaunched: boolean;
  isCompleted: boolean;
  isInFlight: boolean;
  canRetryFresh: boolean;
  waitingJobId: string | null;
  retrySignedPayload: SignedProvePayload | null;
  hasRetriedSameSigned: boolean;
  backupArtifacts: LaunchBackupArtifacts;
}

type Action =
  | { type: "SET_TOKEN_DATA"; payload: LaunchCollectionData | null }
  | { type: "SET_TIMELINE_GROUPS"; payload: TimelineGroupDated[] }
  | { type: "ADD_TIMELINE_GROUP"; payload: TimelineGroup }
  | {
      type: "UPDATE_TIMELINE_GROUP";
      payload: { groupId: string; update: Partial<TimelineGroup> };
    }
  | {
      type: "UPDATE_TIMELINE_ITEM";
      payload: {
        groupId: string;
        update: TimeLineItem;
        replaceWaitingLines?: boolean;
      };
    }
  | { type: "DELETE_TIMELINE_GROUP"; payload: string }
  | { type: "SET_TOTAL_SUPPLY"; payload: number }
  | { type: "SET_TOKEN_ADDRESS"; payload: string }
  | { type: "SET_COLLECTION_ADDRESS"; payload: string }
  | { type: "SET_SENDER_ADDRESS"; payload: string }
  | { type: "SET_ACTIVE_JOB_ID"; payload: string | null }
  | { type: "SET_TX_HASH"; payload: string }
  | { type: "SET_HAS_SIGNED"; payload: boolean }
  | { type: "SET_IS_LAUNCHED"; payload: boolean }
  | { type: "SET_IS_COMPLETED"; payload: boolean }
  | { type: "SET_IS_IN_FLIGHT"; payload: boolean }
  | { type: "SET_CAN_RETRY_FRESH"; payload: boolean }
  | { type: "SET_WAITING_JOB_ID"; payload: string | null }
  | { type: "SET_RETRY_SIGNED_PAYLOAD"; payload: SignedProvePayload | null }
  | { type: "SET_HAS_RETRIED_SAME_SIGNED"; payload: boolean }
  | { type: "SET_BACKUP_ARTIFACTS"; payload: LaunchBackupArtifacts }
  | { type: "SET_UPLOADED_IMAGE_URL"; payload: string }
  | {
      type: "HYDRATE_PERSISTED_LAUNCH";
      payload: {
        progress: PersistedLaunchProgress;
        timelineGroups: TimelineGroupDated[];
      };
    }
  | { type: "RESET_LAUNCH"; payload?: { keepFormData?: boolean } };

const initialState: LaunchTokenState = {
  tokenData: null,
  timelineItems: [],
  totalSupply: 0,
  collectionAddress: "",
  tokenAddress: "",
  senderAddress: "",
  activeJobId: null,
  txHash: "",
  hasSigned: false,
  isLaunched: false,
  isCompleted: false,
  isInFlight: false,
  canRetryFresh: false,
  waitingJobId: null,
  retrySignedPayload: null,
  hasRetriedSameSigned: false,
  backupArtifacts: {},
};

const LaunchTokenContext = createContext<{
  state: LaunchTokenState;
  dispatch: React.Dispatch<Action>;
}>({
  state: initialState,
  dispatch: () => {},
});

const launchTokenReducer = (
  state: LaunchTokenState,
  action: Action
): LaunchTokenState => {
  switch (action.type) {
    case "SET_TOKEN_DATA":
      return { ...state, tokenData: action.payload };
    case "SET_TIMELINE_GROUPS":
      return { ...state, timelineItems: action.payload };
    case "ADD_TIMELINE_GROUP":
      return {
        ...state,
        timelineItems: addTimelineGroup({
          item: action.payload,
          items: state.timelineItems,
        }),
      };
    case "UPDATE_TIMELINE_GROUP":
      return {
        ...state,
        timelineItems: updateTimelineGroup({
          groupId: action.payload.groupId,
          update: action.payload.update,
          items: state.timelineItems,
        }),
      };
    case "UPDATE_TIMELINE_ITEM":
      return {
        ...state,
        timelineItems: updateTimelineItem({
          items: state.timelineItems,
          groupId: action.payload.groupId,
          update: action.payload.update,
          replaceWaitingLines: action.payload.replaceWaitingLines,
        }),
      };
    case "DELETE_TIMELINE_GROUP":
      return {
        ...state,
        timelineItems: deleteTimelineGroup({
          groupId: action.payload,
          items: state.timelineItems,
        }),
      };
    case "SET_TOTAL_SUPPLY":
      return { ...state, totalSupply: action.payload };
    case "SET_TOKEN_ADDRESS":
      return { ...state, tokenAddress: action.payload };
    case "SET_COLLECTION_ADDRESS":
      return { ...state, collectionAddress: action.payload };
    case "SET_SENDER_ADDRESS":
      return { ...state, senderAddress: action.payload };
    case "SET_ACTIVE_JOB_ID":
      return { ...state, activeJobId: action.payload };
    case "SET_TX_HASH":
      return { ...state, txHash: action.payload };
    case "SET_HAS_SIGNED":
      return { ...state, hasSigned: action.payload };
    case "SET_IS_LAUNCHED":
      return { ...state, isLaunched: action.payload };
    case "SET_IS_COMPLETED":
      return { ...state, isCompleted: action.payload };
    case "SET_IS_IN_FLIGHT":
      return { ...state, isInFlight: action.payload };
    case "SET_CAN_RETRY_FRESH":
      return { ...state, canRetryFresh: action.payload };
    case "SET_WAITING_JOB_ID":
      return { ...state, waitingJobId: action.payload };
    case "SET_RETRY_SIGNED_PAYLOAD":
      return { ...state, retrySignedPayload: action.payload };
    case "SET_HAS_RETRIED_SAME_SIGNED":
      return { ...state, hasRetriedSameSigned: action.payload };
    case "SET_BACKUP_ARTIFACTS":
      return {
        ...state,
        backupArtifacts: {
          ...state.backupArtifacts,
          ...action.payload,
        },
      };
    case "SET_UPLOADED_IMAGE_URL":
      return state.tokenData
        ? {
            ...state,
            tokenData: {
              ...state.tokenData,
              imageURL: action.payload,
            },
          }
        : state;
    case "HYDRATE_PERSISTED_LAUNCH": {
      const { progress, timelineGroups } = action.payload;
      const hydratedSourceDraft =
        progress.mintType === "nft" && progress.sourceDraftId !== undefined
          ? {
              collectionAddress: progress.collectionAddress,
              cmsId: progress.sourceDraftId,
              ...(progress.sourceDraftName
                ? { nftName: progress.sourceDraftName }
                : {}),
            }
          : undefined;
      return {
        ...initialState,
        tokenData: {
          symbol: progress.symbol,
          mintType: progress.mintType,
          collectionAddress:
            progress.mintType === "nft" ? progress.collectionAddress : undefined,
          name: progress.name,
          imageURL: progress.imageURL,
          adminAddress: progress.senderAddress,
          traits: [],
          ...(hydratedSourceDraft ? { sourceDraft: hydratedSourceDraft } : {}),
        },
        timelineItems: timelineGroups,
        collectionAddress: progress.collectionAddress,
        tokenAddress: progress.tokenAddress,
        senderAddress: progress.senderAddress,
        activeJobId: progress.jobId,
        txHash: progress.txHash ?? "",
        hasSigned: true,
        isLaunched: progress.status === "completed",
        isCompleted: progress.status === "completed",
        isInFlight: false,
        canRetryFresh: false,
        waitingJobId:
          progress.status === "still_waiting" ||
          progress.status === "unknown_outcome"
            ? progress.jobId
            : null,
      };
    }
    case "RESET_LAUNCH":
      return {
        ...initialState,
        tokenData: action.payload?.keepFormData ? state.tokenData : null,
      };
    default:
      return state;
  }
};

export const LaunchTokenProvider: React.FC<{ children: ReactNode }> = ({
  children,
}) => {
  const [state, dispatch] = useReducer(launchTokenReducer, initialState);

  return (
    <LaunchTokenContext.Provider value={{ state, dispatch }}>
      {children}
    </LaunchTokenContext.Provider>
  );
};

export const useLaunchToken = () => useContext(LaunchTokenContext);
