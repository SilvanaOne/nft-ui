"use client";

import {
  type ReactNode,
  createContext,
  useContext,
  useEffect,
  useState,
} from "react";
import { useStore } from "zustand";
import { type TransactionStore, createTransactionStore } from "./action";

export type TransactionStoreApi = ReturnType<typeof createTransactionStore>;

export const TransactionStoreContext = createContext<
  TransactionStoreApi | undefined
>(undefined);

export interface TransactionStoreProviderProps {
  children: ReactNode;
}

function hasActiveSignedTransaction(store: TransactionStore): boolean {
  for (const collectionBucket of Object.values(store.transactionStates)) {
    for (const tokenBucket of Object.values(collectionBucket)) {
      for (const tabState of Object.values(tokenBucket)) {
        const rec = tabState.recovery;
        if (!tabState.isProcessing || rec.isCompleted || rec.canRetryFresh) {
          continue;
        }
        if (
          (rec.hasSigned && rec.isInFlight) ||
          rec.retrySignedPayload !== null ||
          rec.waitingJob !== null
        ) {
          return true;
        }
      }
    }
  }
  return false;
}

export const TransactionStoreProvider = ({
  children,
}: TransactionStoreProviderProps) => {
  const [store] = useState<TransactionStoreApi>(() => createTransactionStore());

  // H6: Warn before reloading/closing the tab while any signed NFT action is in flight or unresolved
  useEffect(() => {
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!hasActiveSignedTransaction(store.getState())) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, [store]);

  return (
    <TransactionStoreContext.Provider value={store}>
      {children}
    </TransactionStoreContext.Provider>
  );
};

export const useTransactionStore = <T,>(
  selector: (store: TransactionStore) => T
): T => {
  const transactionStoreContext = useContext(TransactionStoreContext);
  if (!transactionStoreContext) {
    throw new Error(
      "useTransactionStore must be used within TransactionStoreProvider"
    );
  }
  return useStore(transactionStoreContext, selector);
};
