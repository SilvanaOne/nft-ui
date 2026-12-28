"use client";

import { type ReactNode, createContext, useContext, useState } from "react";
import { useStore } from "zustand";
import { type TransactionStore, createTransactionStore } from "./action";

export type TransactionStoreApi = ReturnType<typeof createTransactionStore>;

export const TransactionStoreContext = createContext<
  TransactionStoreApi | undefined
>(undefined);

export interface TransactionStoreProviderProps {
  children: ReactNode;
}

export const TransactionStoreProvider = ({
  children,
}: TransactionStoreProviderProps) => {
  const [store] = useState<TransactionStoreApi>(() => createTransactionStore());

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
