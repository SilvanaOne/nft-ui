"use client";

import type {
  CollectionInfo,
  NftInfo,
  TokenHolder,
  TransactionData,
} from "@silvana-one/api";
import type React from "react";
import { type ReactNode, createContext, useContext, useReducer } from "react";
import type { TokenAction } from "@/lib/token";

export interface NFTDetailsState {
  info?: NftInfo;
  transactions?: TransactionData[];
  action?: TokenAction;
}

export interface CollectionDetailsState {
  info?: CollectionInfo;
  holders?: TokenHolder[];
  transactions?: TransactionData[];
  action?: TokenAction;
}

export interface UserDetailsState {
  avatar?: { collectionAddress: string; tokenAddress: string };
  nfts?: { collectionAddress: string; tokenAddress: string }[];
  transactions?: TransactionData[];
}

interface TokenDetailsStates {
  nfts: {
    [collectionAddress: string]: { [tokenAddress: string]: NFTDetailsState };
  };
  collections: { [collectionAddress: string]: CollectionDetailsState };
  users: { [userAddress: string]: UserDetailsState };
  list: NftInfo[];
  favorites: string[];
}

type Action =
  | {
      type: "SET_NFT_INFO";
      payload: {
        collectionAddress: string;
        tokenAddress: string;
        info: NftInfo;
      };
    }
  | {
      type: "SET_COLLECTION_INFO";
      payload: { collectionAddress: string; info: CollectionInfo };
    }
  | {
      type: "SET_HOLDERS";
      payload: { collectionAddress: string; holders: TokenHolder[] };
    }
  | {
      type: "SET_NFT_TRANSACTIONS";
      payload: {
        collectionAddress: string;
        tokenAddress: string;
        transactions: TransactionData[];
      };
    }
  | {
      type: "SET_COLLECTION_TRANSACTIONS";
      payload: {
        collectionAddress: string;
        transactions: TransactionData[];
      };
    }
  | {
      type: "SET_NFT_ACTION";
      payload: {
        collectionAddress: string;
        tokenAddress: string;
        action: TokenAction | undefined;
      };
    }
  | {
      type: "SET_COLLECTION_ACTION";
      payload: { collectionAddress: string; action: TokenAction | undefined };
    }
  | {
      type: "SET_ITEMS";
      payload: { items: NftInfo[] };
    }
  | {
      type: "SET_FAVORITES";
      payload: { favorites: string[] };
    }
  | {
      type: "SET_USER_AVATAR";
      payload: {
        userAddress: string;
        avatar: { collectionAddress: string; tokenAddress: string };
      };
    }
  | {
      type: "SET_USER_NFTS";
      payload: {
        userAddress: string;
        nfts: { collectionAddress: string; tokenAddress: string }[];
      };
    }
  | {
      type: "SET_USER_TRANSACTIONS";
      payload: {
        userAddress: string;
        transactions: TransactionData[];
      };
    }
  | {
      type: "ADD_USER_TRANSACTIONS";
      payload: {
        userAddress: string;
        transactions: TransactionData[];
      };
    };

const initialState: TokenDetailsStates = {
  nfts: {},
  collections: {},
  list: [],
  favorites: [],
  users: {},
};

const TokenDetailsContext = createContext<{
  state: TokenDetailsStates;
  dispatch: React.Dispatch<Action>;
}>({
  state: initialState,
  dispatch: () => {},
});

const tokenDetailsReducer = (
  state: TokenDetailsStates,
  action: Action
): TokenDetailsStates => {
  switch (action.type) {
    case "SET_NFT_INFO": {
      const col = state.nfts[action.payload.collectionAddress] ?? {};
      const existing = col[action.payload.tokenAddress] ?? {};
      return {
        ...state,
        nfts: {
          ...state.nfts,
          [action.payload.collectionAddress]: {
            ...col,
            [action.payload.tokenAddress]: {
              ...existing,
              info: action.payload.info,
            },
          },
        },
      };
    }
    case "SET_COLLECTION_INFO":
      return {
        ...state,
        collections: {
          ...state.collections,
          [action.payload.collectionAddress]: {
            ...(state.collections[action.payload.collectionAddress] ?? {}),
            info: action.payload.info,
          },
        },
      };
    case "SET_HOLDERS":
      return {
        ...state,
        collections: {
          ...state.collections,
          [action.payload.collectionAddress]: {
            ...(state.collections[action.payload.collectionAddress] ?? {}),
            holders: action.payload.holders,
          },
        },
      };
    case "SET_NFT_TRANSACTIONS": {
      const col = state.nfts[action.payload.collectionAddress] ?? {};
      const existing = col[action.payload.tokenAddress] ?? {};
      return {
        ...state,
        nfts: {
          ...state.nfts,
          [action.payload.collectionAddress]: {
            ...col,
            [action.payload.tokenAddress]: {
              ...existing,
              transactions: action.payload.transactions,
            },
          },
        },
      };
    }
    case "SET_COLLECTION_TRANSACTIONS":
      return {
        ...state,
        collections: {
          ...state.collections,
          [action.payload.collectionAddress]: {
            ...(state.collections[action.payload.collectionAddress] ?? {}),
            transactions: action.payload.transactions,
          },
        },
      };
    case "SET_NFT_ACTION": {
      const col = state.nfts[action.payload.collectionAddress] ?? {};
      const existing = col[action.payload.tokenAddress] ?? {};
      return {
        ...state,
        nfts: {
          ...state.nfts,
          [action.payload.collectionAddress]: {
            ...col,
            [action.payload.tokenAddress]: {
              ...existing,
              action: action.payload.action,
            },
          },
        },
      };
    }
    case "SET_COLLECTION_ACTION":
      return {
        ...state,
        collections: {
          ...state.collections,
          [action.payload.collectionAddress]: {
            ...(state.collections[action.payload.collectionAddress] ?? {}),
            action: action.payload.action,
          },
        },
      };
    case "SET_FAVORITES":
      return {
        ...state,
        favorites: action.payload.favorites,
      };
    case "SET_ITEMS":
      return {
        ...state,
        list: action.payload.items,
      };
    case "SET_USER_AVATAR":
      return {
        ...state,
        users: {
          ...state.users,
          [action.payload.userAddress]: {
            ...(state.users[action.payload.userAddress] ?? {}),
            avatar: action.payload.avatar,
          },
        },
      };
    case "SET_USER_NFTS":
      return {
        ...state,
        users: {
          ...state.users,
          [action.payload.userAddress]: {
            ...(state.users[action.payload.userAddress] ?? {}),
            nfts: action.payload.nfts,
          },
        },
      };
    case "SET_USER_TRANSACTIONS":
      return {
        ...state,
        users: {
          ...state.users,
          [action.payload.userAddress]: {
            ...(state.users[action.payload.userAddress] ?? {}),
            transactions: action.payload.transactions,
          },
        },
      };
    case "ADD_USER_TRANSACTIONS": {
      const existingTxs =
        state.users[action.payload.userAddress]?.transactions ?? [];
      return {
        ...state,
        users: {
          ...state.users,
          [action.payload.userAddress]: {
            ...(state.users[action.payload.userAddress] ?? {}),
            transactions: [
              ...existingTxs.filter(
                (existingTx) =>
                  !action.payload.transactions.some(
                    (newTx) => newTx.hash === existingTx.hash
                  )
              ),
              ...action.payload.transactions,
            ],
          },
        },
      };
    }
    default:
      return state;
  }
};

export const TokenDetailsProvider: React.FC<{ children: ReactNode }> = ({
  children,
}) => {
  const [state, dispatch] = useReducer(tokenDetailsReducer, initialState);

  return (
    <TokenDetailsContext.Provider value={{ state, dispatch }}>
      {children}
    </TokenDetailsContext.Provider>
  );
};

export const useTokenDetails = () => useContext(TokenDetailsContext);
