"use client";

import type { CollectionInfo, NftInfo } from "@silvana-one/api";
import { ArrowLeftRight, CheckCircle, ShoppingBag, Tag } from "lucide-react";
import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { AddressContext } from "@/context/address";
import { balance } from "@/lib/api";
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
  const tokenBalance = address ? (nftInfo?.owner === address ? 1 : 0) : undefined;
  const [minaBalance, setMinaBalance] = useState<number | undefined>(undefined);
  const balanceReqIdRef = useRef(0);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      balanceReqIdRef.current += 1;
    };
  }, []);

  const fetchBalance = useCallback(async () => {
    if (!isMountedRef.current) return;
    const reqId = ++balanceReqIdRef.current;
    const currentAddress = latestAddressRef.current;
    if (!currentAddress) {
      setMinaBalance(undefined);
      return;
    }

    try {
      const minaBalanceRes = await balance(currentAddress);
      if (
        !isMountedRef.current ||
        balanceReqIdRef.current !== reqId ||
        latestAddressRef.current !== currentAddress
      ) {
        return;
      }
      if (minaBalanceRes.success) {
        setMinaBalance(
          minaBalanceRes.balance !== undefined
            ? minaBalanceRes.balance / 10 ** 9
            : undefined
        );
      }
    } catch {
      // Non-fatal: preserve current balance on transient transport drop
    }
  }, []);

  useEffect(() => {
    setMinaBalance(undefined);
    if (!address) return;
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

        {(tokenBalance !== undefined || minaBalance !== undefined) && (
          <p className="mt-3 text-sm tabular-nums text-jacarta-600 dark:text-jacarta-200">
            Your balance: {formatBalance(tokenBalance)} {nftInfo?.name ?? ""}{" "}
            NFT and {formatBalance(minaBalance)} MINA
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
