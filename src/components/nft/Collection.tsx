"use client";

import type {
  CollectionInfo,
  TokenHolder,
  TransactionData,
} from "@silvana-one/api";
import { Activity, Grid, Users } from "lucide-react";
import Image from "next/image";
import TokenList from "@/components/home/TokenList";
import { TableRowsSkeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Holders } from "./Holders";
import { Transactions } from "./Transactions";

export interface CollectionProps {
  item: CollectionInfo;
  transactions?: TransactionData[];
  transactionsLoading?: boolean;
  transactionsError?: string;
  holders?: TokenHolder[];
  holdersLoading?: boolean;
  holdersError?: string;
}

export default function Collection({
  item,
  transactions,
  transactionsLoading = false,
  transactionsError,
  holders,
  holdersLoading = false,
  holdersError,
}: CollectionProps) {
  return (
    <section className="relative py-16 sm:py-24">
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
              <span>Items</span>
            </TabsTrigger>
            <TabsTrigger value="holders">
              <Users className="h-4 w-4" aria-hidden="true" />
              <span>Holders</span>
            </TabsTrigger>
            <TabsTrigger value="activity">
              <Activity className="h-4 w-4" aria-hidden="true" />
              <span>Activity</span>
            </TabsTrigger>
          </TabsList>

          <TabsContent value="items">
            <TokenList
              title={undefined}
              hideSidebar={true}
              collectionAddress={item.collectionAddress}
              key={`collection-list-${item.collectionAddress}`}
            />
          </TabsContent>

          <TabsContent value="holders">
            <div aria-live="polite">
              {holdersLoading ? (
                <TableRowsSkeleton rows={5} />
              ) : holdersError ? (
                <div
                  role="alert"
                  className="rounded-xl border border-red/30 bg-red/10 p-4 text-sm text-jacarta-700 dark:text-white"
                >
                  {holdersError}
                </div>
              ) : (
                <Holders holders={holders ?? []} />
              )}
            </div>
          </TabsContent>

          <TabsContent value="activity">
            <div aria-live="polite">
              {transactionsLoading ? (
                <TableRowsSkeleton rows={5} />
              ) : transactionsError ? (
                <div
                  role="alert"
                  className="rounded-xl border border-red/30 bg-red/10 p-4 text-sm text-jacarta-700 dark:text-white"
                >
                  {transactionsError}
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
