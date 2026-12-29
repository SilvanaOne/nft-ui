"use client";

import type { NftInfo, TransactionData } from "@silvana-one/api";
import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AddressContext } from "@/context/address";
import { useTokenDetails } from "@/context/details";
import { getUserTransactions } from "@/lib/api";
import { getChainId } from "@/lib/chain";
import { algoliaGetUserNFTs } from "@/lib/search";
import { MAX_COLLECTIONS_PER_TX_QUERY } from "@/lib/validation";
import { getWalletInfo } from "@/lib/wallet";
import UserNfts from "./UserNFTs";
import UserProfile from "./UserProfile";

interface UserDetailsProps {
  userAddress: string;
  initialNfts?: NftInfo[];
  initialTruncated?: boolean;
  initialError?: string;
}

export default function UserDetails({
  userAddress,
  initialNfts,
  initialTruncated = false,
  initialError,
}: UserDetailsProps) {
  const { state, dispatch } = useTokenDetails();
  const { address, setAddress } = useContext(AddressContext);

  const userDetails = state.users[userAddress];
  const cachedNftRefs = userDetails?.nfts;
  const transactions = userDetails?.transactions;

  const [nftsLoaded, setNftsLoaded] = useState(
    Boolean(
      initialNfts !== undefined ||
        cachedNftRefs !== undefined ||
        initialError !== undefined
    )
  );
  const [nftsError, setNftsError] = useState<string | undefined>(
    cachedNftRefs !== undefined ? undefined : initialError
  );
  const [nftsTruncated, setNftsTruncated] = useState(initialTruncated);
  const [nftsRetryTick, setNftsRetryTick] = useState(0);
  const hasCachedNftsRef = useRef(cachedNftRefs !== undefined);
  hasCachedNftsRef.current = cachedNftRefs !== undefined;
  const lastFetchedRetryTickRef = useRef(-1);
  const [txsLoading, setTxsLoading] = useState(false);
  const [txsError, setTxsError] = useState<string | undefined>(undefined);
  const [txsWarning, setTxsWarning] = useState<string | undefined>(undefined);
  const [txsRetryTick, setTxsRetryTick] = useState(0);

  const setUserNfts = useCallback(
    (refs: { collectionAddress: string; tokenAddress: string }[]) =>
      dispatch({ type: "SET_USER_NFTS", payload: { userAddress, nfts: refs } }),
    [dispatch, userAddress]
  );

  const setItem = useCallback(
    (info: NftInfo) =>
      dispatch({
        type: "SET_NFT_INFO",
        payload: {
          collectionAddress: info.collectionAddress,
          tokenAddress: info.tokenAddress,
          info,
        },
      }),
    [dispatch]
  );

  const setAvatar = useCallback(
    (avatar: { collectionAddress: string; tokenAddress: string }) =>
      dispatch({ type: "SET_USER_AVATAR", payload: { userAddress, avatar } }),
    [dispatch, userAddress]
  );

  const setTransactions = useCallback(
    (txs: TransactionData[]) =>
      dispatch({
        type: "SET_USER_TRANSACTIONS",
        payload: { userAddress, transactions: txs },
      }),
    [dispatch, userAddress]
  );

  // Seed context from SSR initialNfts if provided
  useEffect(() => {
    if (initialNfts === undefined || cachedNftRefs !== undefined) return;
    const refs = initialNfts.map((nft) => ({
      collectionAddress: nft.collectionAddress,
      tokenAddress: nft.tokenAddress,
    }));
    setUserNfts(refs);
    for (const nft of initialNfts) {
      setItem(nft);
    }
    const first = initialNfts[0];
    if (first) {
      setAvatar({
        collectionAddress: first.collectionAddress,
        tokenAddress: first.tokenAddress,
      });
    }
    setNftsLoaded(true);
  }, [initialNfts, cachedNftRefs, setUserNfts, setItem, setAvatar]);

  // Fetch user's NFTs on client if not preloaded (never loop on Retry or poison cache with [] on error)
  useEffect(() => {
    if (!userAddress) return;
    if (
      nftsRetryTick === 0 &&
      (initialNfts !== undefined ||
        hasCachedNftsRef.current ||
        initialError !== undefined)
    ) {
      return;
    }
    if (nftsRetryTick > 0 && lastFetchedRetryTickRef.current === nftsRetryTick) {
      return;
    }
    const prevHandledTick = lastFetchedRetryTickRef.current;
    lastFetchedRetryTickRef.current = nftsRetryTick;

    let cancelled = false;
    let completed = false;
    setNftsLoaded(false);
    setNftsError(undefined);

    void (async () => {
      const res = await algoliaGetUserNFTs({ userAddress });
      if (cancelled) return;
      completed = true;
      if (!res.ok) {
        setNftsError(res.error || "Could not load user NFTs.");
        setNftsLoaded(true);
        return;
      }
      setNftsTruncated(Boolean(res.truncated));
      setUserNfts(
        res.items.map((nft) => ({
          collectionAddress: nft.collectionAddress,
          tokenAddress: nft.tokenAddress,
        }))
      );
      for (const nft of res.items) {
        setItem(nft);
      }
      const firstHit = res.items[0];
      if (firstHit) {
        setAvatar({
          collectionAddress: firstHit.collectionAddress,
          tokenAddress: firstHit.tokenAddress,
        });
      }
      setNftsLoaded(true);
    })();

    return () => {
      cancelled = true;
      if (!completed) {
        lastFetchedRetryTickRef.current = prevHandledTick;
      }
    };
  }, [
    userAddress,
    initialNfts,
    initialError,
    nftsRetryTick,
    setUserNfts,
    setItem,
    setAvatar,
  ]);

  // Sync wallet address silently if on active chain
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

  const resolvedNfts = useMemo(() => {
    if (cachedNftRefs) {
      return cachedNftRefs
        .map(
          (ref) => state.nfts[ref.collectionAddress]?.[ref.tokenAddress]?.info
        )
        .filter((nft): nft is NftInfo => nft !== undefined);
    }
    return initialNfts ?? [];
  }, [cachedNftRefs, state.nfts, initialNfts]);

  const collectionAddressesKey = useMemo(
    () =>
      Array.from(new Set(resolvedNfts.map((nft) => nft.collectionAddress)))
        .sort()
        .join(","),
    [resolvedNfts]
  );

  // Batch user transaction lookups sequentially in bounded chunks of MAX_COLLECTIONS_PER_TX_QUERY (20)
  useEffect(() => {
    if (!userAddress || !nftsLoaded || nftsError || txsRetryTick < 0) return;
    const addresses = collectionAddressesKey
      ? collectionAddressesKey.split(",")
      : [];
    if (addresses.length === 0) {
      setTransactions([]);
      setTxsLoading(false);
      setTxsError(undefined);
      setTxsWarning(undefined);
      return;
    }

    let cancelled = false;
    setTxsLoading(true);
    setTxsError(undefined);
    setTxsWarning(undefined);

    void (async () => {
      const chunks: string[][] = [];
      for (let i = 0; i < addresses.length; i += MAX_COLLECTIONS_PER_TX_QUERY) {
        chunks.push(addresses.slice(i, i + MAX_COLLECTIONS_PER_TX_QUERY));
      }

      const byHash = new Map<string, TransactionData>();
      let firstError: string | undefined;
      let partialWarning: string | undefined;
      let anySucceeded = false;

      for (const collectionAddresses of chunks) {
        const res = await getUserTransactions({
          userAddress,
          collectionAddresses,
        });
        if (cancelled) return;
        if (res.success) {
          anySucceeded = true;
          for (const tx of res.transactions) {
            byHash.set(tx.hash, tx);
          }
          if (res.partialError && !partialWarning) {
            partialWarning = res.partialError;
          }
        } else if (!firstError) {
          firstError = res.error;
        }
      }

      const merged = Array.from(byHash.values()).sort(
        (a, b) => b.timestamp - a.timestamp
      );
      setTransactions(merged);

      if (!anySucceeded && firstError) {
        setTxsError(firstError);
      } else if (firstError || partialWarning) {
        setTxsWarning(
          partialWarning ??
            "Some collection transactions could not be loaded right now."
        );
      }
      setTxsLoading(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [
    userAddress,
    nftsLoaded,
    nftsError,
    collectionAddressesKey,
    txsRetryTick,
    setTransactions,
  ]);

  const sortedTransactions = useMemo(
    () => [...(transactions ?? [])].sort((a, b) => b.timestamp - a.timestamp),
    [transactions]
  );

  const avatarNft = resolvedNfts[0];

  return (
    <div className="relative pt-16 sm:pt-24">
      <UserProfile item={avatarNft} userAddress={userAddress} />
      <UserNfts
        items={resolvedNfts}
        itemsLoading={!nftsLoaded}
        itemsError={nftsError}
        itemsTruncated={nftsTruncated}
        onRetryItems={() => setNftsRetryTick((t) => t + 1)}
        transactions={sortedTransactions}
        transactionsLoading={txsLoading}
        transactionsError={txsError}
        transactionsWarning={txsWarning}
        onRetryTransactions={() => setTxsRetryTick((t) => t + 1)}
      />
    </div>
  );
}
