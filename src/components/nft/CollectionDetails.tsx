"use client";

import type {
  CollectionInfo,
  TokenHolder,
  TransactionData,
} from "@silvana-one/api";
import { useCallback, useContext, useEffect, useMemo, useState } from "react";
import { TableRowsSkeleton } from "@/components/ui/skeleton";
import { AddressContext } from "@/context/address";
import { useTokenDetails } from "@/context/details";
import { getNFTInfo, getTransactions } from "@/lib/api";
import { getChainId } from "@/lib/chain";
import {
  algoliaGetCollection,
  algoliaGetCollectionHolders,
} from "@/lib/search";
import { getWalletInfo } from "@/lib/wallet";
import Banner from "./Banner";
import Collection from "./Collection";
import Profile from "./Profile";

interface CollectionDetailsProps {
  collectionAddress: string;
  initialCollection?: CollectionInfo;
}

export default function CollectionDetails({
  collectionAddress,
  initialCollection,
}: CollectionDetailsProps) {
  const { state, dispatch } = useTokenDetails();
  const { address, setAddress } = useContext(AddressContext);

  const collectionDetails = state.collections[collectionAddress];
  const item = collectionDetails?.info ?? initialCollection;
  const transactions = collectionDetails?.transactions;
  const holders = collectionDetails?.holders;

  const [itemLoading, setItemLoading] = useState(!item);
  const [itemError, setItemError] = useState<string | undefined>(undefined);
  const [holdersLoading, setHoldersLoading] = useState(!holders);
  const [holdersError, setHoldersError] = useState<string | undefined>(
    undefined
  );
  const [txsLoading, setTxsLoading] = useState(!transactions);
  const [txsError, setTxsError] = useState<string | undefined>(undefined);

  const setItem = useCallback(
    (info: CollectionInfo) =>
      dispatch({
        type: "SET_COLLECTION_INFO",
        payload: { collectionAddress, info },
      }),
    [dispatch, collectionAddress]
  );

  const setHolders = useCallback(
    (nextHolders: TokenHolder[]) =>
      dispatch({
        type: "SET_HOLDERS",
        payload: { collectionAddress, holders: nextHolders },
      }),
    [dispatch, collectionAddress]
  );

  const setTransactions = useCallback(
    (nextTransactions: TransactionData[]) =>
      dispatch({
        type: "SET_COLLECTION_TRANSACTIONS",
        payload: { collectionAddress, transactions: nextTransactions },
      }),
    [dispatch, collectionAddress]
  );

  // Seed context with SSR collection data when available
  useEffect(() => {
    if (initialCollection && !collectionDetails?.info) {
      setItem(initialCollection);
    }
  }, [initialCollection, collectionDetails?.info, setItem]);

  // Fetch collection metadata if not preloaded
  useEffect(() => {
    if (!collectionAddress || item) {
      setItemLoading(false);
      return;
    }
    let cancelled = false;
    setItemLoading(true);
    setItemError(undefined);

    void (async () => {
      const indexed = await algoliaGetCollection({ collectionAddress });
      if (cancelled) return;
      if (indexed) {
        setItem(indexed);
        setItemLoading(false);
        return;
      }
      const onChain = await getNFTInfo({ collectionAddress });
      if (cancelled) return;
      if (onChain.success && onChain.info?.collection) {
        setItem(onChain.info.collection);
      } else {
        setItemError(
          onChain.success ? "Collection not found." : onChain.error
        );
      }
      setItemLoading(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [collectionAddress, item, setItem]);

  // Sync wallet address silently if available on active chain
  useEffect(() => {
    if (address) return;
    let cancelled = false;
    const expectedChain = getChainId();
    void (async () => {
      const info = await getWalletInfo();
      if (!cancelled && info.address && info.network === expectedChain) {
        setAddress(info.address);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [address, setAddress]);

  // Fetch collection holders
  useEffect(() => {
    if (!collectionAddress) return;
    let cancelled = false;
    setHoldersLoading(true);
    setHoldersError(undefined);

    void (async () => {
      const res = await algoliaGetCollectionHolders({ collectionAddress });
      if (cancelled) return;
      if (res.ok) {
        setHolders(
          res.holders.map((holder) => ({
            address: holder.ownerAddress,
            balance: holder.numberOfNFTs,
            percentage: 0,
            isZkappAccount: false,
          }))
        );
      } else {
        setHoldersError(res.error || "Could not load collection holders.");
      }
      setHoldersLoading(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [collectionAddress, setHolders]);

  // Fetch collection activity
  useEffect(() => {
    if (!collectionAddress) return;
    let cancelled = false;
    setTxsLoading(true);
    setTxsError(undefined);

    void (async () => {
      const res = await getTransactions({ collectionAddress });
      if (cancelled) return;
      if (res.success) {
        setTransactions(res.transactions);
      } else {
        setTxsError(res.error || "Could not load collection activity.");
      }
      setTxsLoading(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [collectionAddress, setTransactions]);

  const adjustedHolders = useMemo(() => {
    if (!holders) return undefined;
    const masterOwner = item?.masterNFT?.owner;
    return holders.map((holder) => ({
      ...holder,
      balance: Math.max(
        0,
        holder.balance - (masterOwner && masterOwner === holder.address ? 1 : 0)
      ),
    }));
  }, [holders, item?.masterNFT?.owner]);

  if (itemLoading) {
    return (
      <section className="container py-16" aria-live="polite">
        <TableRowsSkeleton rows={4} />
      </section>
    );
  }

  if (!item) {
    return (
      <section className="container py-20 text-center" aria-live="polite">
        <h1 className="font-display text-3xl text-jacarta-700 dark:text-white">
          Collection Not Found
        </h1>
        <p className="mt-3 text-sm text-jacarta-500 dark:text-jacarta-300">
          {itemError ||
            "We could not find a collection at this address on the active network."}
        </p>
      </section>
    );
  }

  return (
    <>
      {item.banner ? (
        <>
          <Banner image={item.banner} />
          <Profile item={item.masterNFT} />
        </>
      ) : (
        <div className="pt-16 sm:pt-24">
          <Profile item={item.masterNFT} />
        </div>
      )}
      <Collection
        item={item}
        transactions={transactions}
        transactionsLoading={txsLoading}
        transactionsError={txsError}
        holders={adjustedHolders}
        holdersLoading={holdersLoading}
        holdersError={holdersError}
      />
    </>
  );
}
