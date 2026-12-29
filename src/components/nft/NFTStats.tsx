"use client";

import type { CollectionInfo, NftInfo, TransactionData } from "@silvana-one/api";
import { Activity, ArrowLeftRight, FileText } from "lucide-react";
import { TableRowsSkeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { TokenAction } from "@/lib/token";
import { NftActionsTab } from "./NFTActions";
import { NftStateTab } from "./NFTState";
import { NftStateTabLoading } from "./NFTStateLoading";
import { Transactions } from "./Transactions";

interface NftStatsProps {
  tokenAddress: string;
  collectionAddress: string;
  nftInfo: NftInfo | undefined;
  collectionInfo: CollectionInfo | undefined;
  transactions?: TransactionData[];
  transactionsLoading?: boolean;
  transactionsError?: string;
  activeTab: "actions" | "state" | "transactions";
  onActiveTabChange: (tab: "actions" | "state" | "transactions") => void;
  selectedAction: Exclude<TokenAction, "mint">;
  onSelectAction: (action: Exclude<TokenAction, "mint">) => void;
  onActionApplied?: () => Promise<void>;
}

export function NftStats({
  transactions,
  transactionsLoading = false,
  transactionsError,
  tokenAddress,
  collectionAddress,
  nftInfo,
  collectionInfo,
  activeTab,
  onActiveTabChange,
  selectedAction,
  onSelectAction,
  onActionApplied,
}: NftStatsProps) {
  return (
    <div id="nft-stats-section" className="mt-12">
      <Tabs
        value={activeTab}
        onValueChange={(value) => {
          if (
            value === "actions" ||
            value === "state" ||
            value === "transactions"
          ) {
            onActiveTabChange(value);
          }
        }}
      >
        <TabsList>
          <TabsTrigger value="actions">
            <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
            <span>Actions</span>
          </TabsTrigger>
          <TabsTrigger value="state">
            <FileText className="h-4 w-4" aria-hidden="true" />
            <span>State</span>
          </TabsTrigger>
          <TabsTrigger value="transactions">
            <Activity className="h-4 w-4" aria-hidden="true" />
            <span>Transactions</span>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="actions">
          <NftActionsTab
            tokenAddress={tokenAddress}
            collectionAddress={collectionAddress}
            nftInfo={nftInfo}
            collectionInfo={collectionInfo}
            selectedAction={selectedAction}
            onSelectAction={onSelectAction}
            onActionApplied={onActionApplied}
          />
        </TabsContent>

        <TabsContent value="state">
          {nftInfo ? (
            <NftStateTab
              nftInfo={nftInfo}
              collectionInfo={collectionInfo}
              tokenAddress={tokenAddress}
              collectionAddress={collectionAddress}
            />
          ) : (
            <NftStateTabLoading />
          )}
        </TabsContent>

        <TabsContent value="transactions">
          {transactionsError ? (
            <p
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200"
            >
              {transactionsError}
            </p>
          ) : transactionsLoading && !transactions ? (
            <TableRowsSkeleton rows={5} />
          ) : (
            <Transactions transactions={transactions ?? []} />
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
