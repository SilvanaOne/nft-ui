import { type StoreApi, createStore } from "zustand/vanilla";
import type { SignedActionPayload } from "@/components/nft/lib/build";
import {
  type TimeLineItem,
  type TimelineGroup,
  type TimelineGroupDated,
  type TimelineItemStatus,
  addTimelineGroup,
  deleteTimelineGroup,
  updateTimelineGroup,
  updateTimelineItem,
} from "@/components/timeline/TimeLine";
import type { TokenActionData } from "@/lib/token";

type TabId = string;
type TokenAddress = string;

export interface ActionTab {
  tokenAddress: TokenAddress;
  collectionAddress: string;
  tab: TabId;
}

export interface TokenActionFormData {
  addresses: string[];
  amount?: number;
  price?: number;
  salePrice?: number;
}

export type TokenActionStatistics = { [key in TimelineItemStatus]: number };

export interface ActionRecoveryMeta {
  canRetryFresh: boolean;
  hasSigned: boolean;
  isCompleted: boolean;
  isInFlight: boolean;
  updatedPriceRaw: string | null;
  retrySignedPayload: SignedActionPayload | null;
  hasRetriedSigned: boolean;
  waitingJob: { jobId: string; groupId: string; txHash?: string } | null;
  senderAddress: string | null;
}

export interface TransactionTokenState extends ActionTab {
  tokenAddress: TokenAddress;
  collectionAddress: string;
  tab: TabId;
  timelineItems: TimelineGroupDated[];
  formData: TokenActionFormData;
  tokenData: TokenActionData;
  isProcessing: boolean;
  statistics: TokenActionStatistics;
  isErrorNow: boolean;
  recovery: ActionRecoveryMeta;
}

export interface SetFormDataAction extends ActionTab {
  formData: TokenActionFormData;
}

export interface AddTimelineGroupAction extends ActionTab {
  timelineGroup: TimelineGroup;
}

export interface UpdateTimelineGroupAction extends ActionTab {
  groupId: string;
  update: Partial<TimelineGroup>;
}

export interface UpdateTimelineItemAction extends ActionTab {
  groupId: string;
  update: TimeLineItem;
  replaceWaitingLines?: boolean;
}

export interface DeleteTimelineGroupAction extends ActionTab {
  groupId: string;
}

export interface SetProcessingAction extends ActionTab {
  isProcessing: boolean;
}

export interface PatchRecoveryAction extends ActionTab {
  patch: Partial<ActionRecoveryMeta>;
}

function defaultRecoveryMeta(): ActionRecoveryMeta {
  return {
    canRetryFresh: false,
    hasSigned: false,
    isCompleted: false,
    isInFlight: false,
    updatedPriceRaw: null,
    retrySignedPayload: null,
    hasRetriedSigned: false,
    waitingJob: null,
    senderAddress: null,
  };
}

function calculateStatistics(timelineItems: TimelineGroup[] = []): {
  statistics: TokenActionStatistics;
  isErrorNow: boolean;
} {
  const items = timelineItems.filter((item) => item.groupId.startsWith("tx"));
  const newStatistics: TokenActionStatistics = {
    success: 0,
    error: 0,
    waiting: 0,
    warning: 0,
  };
  for (const item of items) {
    if (item.status === "success") {
      newStatistics.success += 1;
    } else if (item.status === "error") {
      newStatistics.error += 1;
    } else if (item.status === "waiting") {
      newStatistics.waiting += 1;
    } else if (item.status === "warning") {
      newStatistics.warning += 1;
    }
  }
  return { statistics: newStatistics, isErrorNow: newStatistics.error > 0 };
}

type TransactionStates = {
  transactionStates: {
    [collectionAddress: string]: {
      [tokenAddress: TokenAddress]: {
        [tab: TabId]: TransactionTokenState;
      };
    };
  };
};

export type TransactionActions = {
  setTokenData: (payload: TransactionTokenState) => void;
  setFormData: (payload: SetFormDataAction) => void;
  addTimelineGroup: (payload: AddTimelineGroupAction) => void;
  updateTimelineGroup: (payload: UpdateTimelineGroupAction) => void;
  updateTimelineItem: (payload: UpdateTimelineItemAction) => void;
  deleteTimelineGroup: (payload: DeleteTimelineGroupAction) => void;
  setIsProcessing: (payload: SetProcessingAction) => void;
  patchRecovery: (payload: PatchRecoveryAction) => void;
  resetTab: (payload: ActionTab) => void;
};

export type TransactionStore = TransactionStates & TransactionActions;

export const defaultInitState: TransactionStates = { transactionStates: {} };

export function emptyTabState(tab: ActionTab): TransactionTokenState {
  return {
    tokenAddress: tab.tokenAddress,
    collectionAddress: tab.collectionAddress,
    tab: tab.tab,
    timelineItems: [],
    formData: { addresses: [] },
    tokenData: {
      nftName: "",
      collectionName: "",
      nftAddress: tab.tokenAddress,
      collectionAddress: tab.collectionAddress,
      txs: [],
    },
    isProcessing: false,
    statistics: { success: 0, error: 0, waiting: 0, warning: 0 },
    isErrorNow: false,
    recovery: defaultRecoveryMeta(),
  };
}

function updateTabState(
  state: TransactionStates,
  tab: ActionTab,
  updater: (current: TransactionTokenState) => TransactionTokenState
): TransactionStates {
  const collectionBucket = state.transactionStates[tab.collectionAddress] ?? {};
  const tokenBucket = collectionBucket[tab.tokenAddress] ?? {};
  const current = tokenBucket[tab.tab] ?? emptyTabState(tab);
  const nextTab = updater(current);
  return {
    transactionStates: {
      ...state.transactionStates,
      [tab.collectionAddress]: {
        ...collectionBucket,
        [tab.tokenAddress]: {
          ...tokenBucket,
          [tab.tab]: nextTab,
        },
      },
    },
  };
}

export const createTransactionStore = (
  initState: TransactionStates = defaultInitState
): StoreApi<TransactionStore> =>
  createStore<TransactionStore>()((set) => ({
    ...initState,
    setTokenData: (payload) =>
      set((state) => updateTabState(state, payload, () => payload)),
    setFormData: (payload) =>
      set((state) =>
        updateTabState(state, payload, (current) => ({
          ...current,
          formData: payload.formData,
        }))
      ),
    addTimelineGroup: (payload) =>
      set((state) =>
        updateTabState(state, payload, (current) => {
          const updatedItems = addTimelineGroup({
            item: payload.timelineGroup,
            items: current.timelineItems,
          });
          const { statistics, isErrorNow } = calculateStatistics(updatedItems);
          return {
            ...current,
            timelineItems: updatedItems,
            statistics,
            isErrorNow,
          };
        })
      ),
    updateTimelineGroup: (payload) =>
      set((state) =>
        updateTabState(state, payload, (current) => {
          const updatedItems = updateTimelineGroup({
            groupId: payload.groupId,
            update: payload.update,
            items: current.timelineItems,
          });
          const { statistics, isErrorNow } = calculateStatistics(updatedItems);
          return {
            ...current,
            timelineItems: updatedItems,
            statistics,
            isErrorNow,
          };
        })
      ),
    updateTimelineItem: (payload) =>
      set((state) =>
        updateTabState(state, payload, (current) => {
          const updatedItems = updateTimelineItem({
            items: current.timelineItems,
            groupId: payload.groupId,
            update: payload.update,
            replaceWaitingLines: payload.replaceWaitingLines,
          });
          const { statistics, isErrorNow } = calculateStatistics(updatedItems);
          return {
            ...current,
            timelineItems: updatedItems,
            statistics,
            isErrorNow,
          };
        })
      ),
    deleteTimelineGroup: (payload) =>
      set((state) =>
        updateTabState(state, payload, (current) => {
          const updatedItems = deleteTimelineGroup({
            groupId: payload.groupId,
            items: current.timelineItems,
          });
          const { statistics, isErrorNow } = calculateStatistics(updatedItems);
          return {
            ...current,
            timelineItems: updatedItems,
            statistics,
            isErrorNow,
          };
        })
      ),
    setIsProcessing: (payload) =>
      set((state) =>
        updateTabState(state, payload, (current) => ({
          ...current,
          isProcessing: payload.isProcessing,
        }))
      ),
    patchRecovery: (payload) =>
      set((state) =>
        updateTabState(state, payload, (current) => ({
          ...current,
          recovery: {
            ...current.recovery,
            ...payload.patch,
          },
        }))
      ),
    resetTab: (payload) =>
      set((state) =>
        updateTabState(state, payload, (current) => ({
          ...emptyTabState(payload),
          formData: current.formData,
        }))
      ),
  }));
