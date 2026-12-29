"use client";

import type { CollectionInfo, NftInfo } from "@silvana-one/api";
import { ArrowLeftRight, CheckCircle, ShoppingBag, Tag } from "lucide-react";
import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { AddressContext } from "@/context/address";
import type { TokenAction } from "@/lib/token";
import { NftActionComponent } from "./NFTAction";

function formatBalance(num: number | undefined): string {
  if (num === undefined) return "0";
  const fixed = num.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return fixed.endsWith(".00") ? fixed.slice(0, -3) : fixed;
}

const ACTION_TABS: {
  action: string;
  tab: Exclude<TokenAction, "mint">;
  icon: typeof ShoppingBag;
}[] = [
  { action: "Buy", tab: "buy", icon: ShoppingBag },
  { action: "Transfer", tab: "transfer", icon: ArrowLeftRight },
  { action: "Sell", tab: "sell", icon: Tag },
  { action: "Approve", tab: "approve", icon: CheckCircle },
];

export type NftActionsTabProps = {
  tokenAddress: string;
  collectionAddress: string;
  nftInfo: NftInfo | undefined;
  collectionInfo: CollectionInfo | undefined;
  selectedAction?: Exclude<TokenAction, "mint">;
  onSelectAction?: (tab: Exclude<TokenAction, "mint">) => void;
  onActionApplied?: () => Promise<void>;
};

export function NftActionsTab({
  tokenAddress,
  collectionAddress,
  nftInfo,
  collectionInfo,
  selectedAction,
  onSelectAction,
  onActionApplied,
}: NftActionsTabProps) {
  const [internalTab, setInternalTab] =
    useState<Exclude<TokenAction, "mint">>("buy");
  const activeTab = selectedAction ?? internalTab;

  const setTab = (next: Exclude<TokenAction, "mint">) => {
    setInternalTab(next);
    onSelectAction?.(next);
  };

  const { address } = useContext(AddressContext);
  const latestAddressRef = useRef(address);
  latestAddressRef.current = address;
  const tokenBalance =
    address && nftInfo ? (nftInfo.owner === address ? 1 : 0) : undefined;
  const [minaBalance, setMinaBalance] = useState<number | undefined>(undefined);
  const [minaBalanceLoaded, setMinaBalanceLoaded] = useState(false);
  const balanceReqIdRef = useRef(0);
  const balanceAbortRef = useRef<AbortController | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      balanceReqIdRef.current += 1;
      balanceAbortRef.current?.abort();
      balanceAbortRef.current = null;
    };
  }, []);

  // D2: Fetch balance via Route Handler (/api/balance) instead of a Server Action so it runs in parallel
  // with getNFTInfo rather than waiting in Next.js's sequential Server Action queue.
  const fetchBalance = useCallback(async () => {
    if (!isMountedRef.current) return;
    const reqId = ++balanceReqIdRef.current;
    balanceAbortRef.current?.abort();
    const currentAddress = latestAddressRef.current;
    if (!currentAddress) {
      balanceAbortRef.current = null;
      setMinaBalance(undefined);
      setMinaBalanceLoaded(false);
      return;
    }

    const controller = new AbortController();
    balanceAbortRef.current = controller;

    try {
      const response = await fetch("/api/balance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ address: currentAddress }),
        cache: "no-store",
        signal: controller.signal,
      });
      if (
        !isMountedRef.current ||
        balanceReqIdRef.current !== reqId ||
        latestAddressRef.current !== currentAddress
      ) {
        return;
      }
      if (!response.ok) return;
      const minaBalanceRes = (await response.json()) as {
        success?: boolean;
        balance?: number;
        hasAccount?: boolean;
      };
      if (
        !isMountedRef.current ||
        balanceReqIdRef.current !== reqId ||
        latestAddressRef.current !== currentAddress
      ) {
        return;
      }
      if (minaBalanceRes.success) {
        setMinaBalance(
          typeof minaBalanceRes.balance === "number"
            ? minaBalanceRes.balance / 10 ** 9
            : 0
        );
        setMinaBalanceLoaded(true);
      }
    } catch {
      // Non-fatal: preserve current balance (or loading "..." state) on transient transport drop
    }
  }, []);

  useEffect(() => {
    setMinaBalance(undefined);
    setMinaBalanceLoaded(false);
    if (!address) {
      balanceReqIdRef.current += 1;
      balanceAbortRef.current?.abort();
      balanceAbortRef.current = null;
      return;
    }
    void fetchBalance();
  }, [address, fetchBalance]);

  const handlePostActionRefresh = useCallback(
    async (applied?: boolean) => {
      if (applied && onActionApplied) {
        try {
          await onActionApplied();
        } catch {
          // Still refresh balance even if NFT info refresh fails
        }
      }
      await fetchBalance();
    },
    [onActionApplied, fetchBalance]
  );

  return (
    <div className="rounded-xl border border-jacarta-100 bg-white dark:border-jacarta-600 dark:bg-jacarta-800">
      <div className="border-b border-jacarta-100 bg-light-base px-4 pb-3 pt-4 dark:border-jacarta-600 dark:bg-jacarta-800">
        <div className="flex flex-wrap gap-2">
          {ACTION_TABS.map((elm) => {
            const Icon = elm.icon;
            const isSelected = activeTab === elm.tab;
            return (
              <button
                key={elm.tab}
                type="button"
                aria-pressed={isSelected}
                onClick={() => setTab(elm.tab)}
                className={
                  isSelected
                    ? "inline-flex items-center gap-2 rounded-xl border border-transparent bg-accent px-4 py-2.5 text-sm font-medium text-white hover:bg-accent-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 dark:focus-visible:ring-offset-jacarta-800"
                    : "inline-flex items-center gap-2 rounded-xl border border-jacarta-100 bg-white px-4 py-2.5 text-sm font-medium text-jacarta-700 hover:border-accent hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:border-jacarta-600 dark:bg-jacarta-700 dark:text-white dark:hover:border-accent-light dark:hover:text-accent-light"
                }
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                <span>{elm.action}</span>
              </button>
            );
          })}
        </div>

        {address && (
          <p className="mt-3 text-sm tabular-nums text-jacarta-600 dark:text-jacarta-200">
            Your balance:{" "}
            {tokenBalance !== undefined
              ? `${formatBalance(tokenBalance)} ${nftInfo?.name ?? ""} NFT`
              : "... NFT"}{" "}
            and{" "}
            {minaBalanceLoaded
              ? `${formatBalance(minaBalance ?? 0)} MINA`
              : "... MINA"}
          </p>
        )}
      </div>

      <div className="p-4 sm:p-6">
        <NftActionComponent
          key={`tokenActionComponent-${tokenAddress}-${activeTab}`}
          tokenAddress={tokenAddress}
          collectionAddress={collectionAddress}
          nftInfo={nftInfo}
          collectionInfo={collectionInfo}
          tab={activeTab}
          onBalanceUpdate={handlePostActionRefresh}
        />
      </div>
    </div>
  );
}
