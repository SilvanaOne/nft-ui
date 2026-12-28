"use client";

import type { NftInfo, TransactionData } from "@silvana-one/api";
import { Activity, Grid } from "lucide-react";
import Image from "next/image";
import TokenList from "@/components/home/TokenList";
import { Button } from "@/components/ui/button";
import {
  NftCardSkeletonGrid,
  TableRowsSkeleton,
} from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Transactions } from "./Transactions";

export interface UserNftsProps {
  items: NftInfo[];
  itemsLoading?: boolean;
  itemsError?: string;
  itemsTruncated?: boolean;
  onRetryItems?: () => void;
  transactions?: TransactionData[];
  transactionsLoading?: boolean;
  transactionsError?: string;
  transactionsWarning?: string;
  onRetryTransactions?: () => void;
}

export default function UserNfts({
  items,
  itemsLoading = false,
  itemsError,
  itemsTruncated = false,
  onRetryItems,
  transactions,
  transactionsLoading = false,
  transactionsError,
  transactionsWarning,
  onRetryTransactions,
}: UserNftsProps) {
  return (
    <section className="relative py-12">
      <picture className="pointer-events-none absolute inset-0 -z-10 dark:hidden">
        <Image
          width={1920}
          height={789}
          src="/img/gradient_light.jpg"
          alt=""
          className="h-full w-full object-cover"
        />
      </picture>
      <div className="container">
        <Tabs defaultValue="items">
          <TabsList className="justify-center">
            <TabsTrigger value="items">
              <Grid className="h-4 w-4" aria-hidden="true" />
              <span>User NFTs</span>
            </TabsTrigger>
            <TabsTrigger value="activity">
              <Activity className="h-4 w-4" aria-hidden="true" />
              <span>Activity</span>
            </TabsTrigger>
          </TabsList>

          <TabsContent value="items">
            <div aria-live="polite">
              {itemsTruncated && !itemsLoading && !itemsError && (
                <div className="mb-4 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100">
                  Showing the first {items.length} NFTs for this collector.
                </div>
              )}
              {itemsLoading ? (
                <NftCardSkeletonGrid count={4} />
              ) : itemsError ? (
                <div
                  role="alert"
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red/30 bg-red/10 p-4 text-sm text-jacarta-700 dark:text-white"
                >
                  <span>{itemsError}</span>
                  {onRetryItems && (
                    <Button variant="secondary" size="sm" onClick={onRetryItems}>
                      Retry
                    </Button>
                  )}
                </div>
              ) : (
                <TokenList
                  title={undefined}
                  hideSidebar={true}
                  nfts={items}
                  key="user-details-nft-list"
                />
              )}
            </div>
          </TabsContent>

          <TabsContent value="activity">
            <div aria-live="polite">
              {transactionsWarning && !transactionsLoading && !transactionsError && (
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100">
                  <span>{transactionsWarning}</span>
                  {onRetryTransactions && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={onRetryTransactions}
                    >
                      Retry
                    </Button>
                  )}
                </div>
              )}
              {transactionsLoading ? (
                <TableRowsSkeleton rows={5} />
              ) : transactionsError ? (
                <div
                  role="alert"
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red/30 bg-red/10 p-4 text-sm text-jacarta-700 dark:text-white"
                >
                  <span>{transactionsError}</span>
                  {onRetryTransactions && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={onRetryTransactions}
                    >
                      Retry
                    </Button>
                  )}
                </div>
              ) : (
                <Transactions transactions={transactions ?? []} />
              )}
            </div>
          </TabsContent>
        </Tabs>
      </div>
    </section>
  );
}
