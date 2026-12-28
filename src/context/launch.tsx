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
import type { LaunchCollectionData } from "@/lib/token";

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
      };
    }
  | { type: "DELETE_TIMELINE_GROUP"; payload: string }
  | { type: "SET_TOTAL_SUPPLY"; payload: number }
  | { type: "SET_TOKEN_ADDRESS"; payload: string }
  | { type: "SET_COLLECTION_ADDRESS"; payload: string }
  | { type: "SET_SENDER_ADDRESS"; payload: string }
  | { type: "SET_IS_LAUNCHED"; payload: boolean }
  | { type: "SET_IS_COMPLETED"; payload: boolean }
  | { type: "SET_IS_IN_FLIGHT"; payload: boolean }
  | { type: "SET_CAN_RETRY_FRESH"; payload: boolean }
  | { type: "SET_WAITING_JOB_ID"; payload: string | null }
  | { type: "SET_RETRY_SIGNED_PAYLOAD"; payload: SignedProvePayload | null }
  | { type: "SET_HAS_RETRIED_SAME_SIGNED"; payload: boolean }
  | { type: "SET_BACKUP_ARTIFACTS"; payload: LaunchBackupArtifacts }
  | { type: "SET_UPLOADED_IMAGE_URL"; payload: string }
  | { type: "RESET_LAUNCH"; payload?: { keepFormData?: boolean } };

const initialState: LaunchTokenState = {
  tokenData: null,
  timelineItems: [],
  totalSupply: 0,
  collectionAddress: "",
  tokenAddress: "",
  senderAddress: "",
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
