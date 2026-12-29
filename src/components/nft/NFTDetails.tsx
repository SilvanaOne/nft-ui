"use client";

import type { CollectionInfo, NftInfo } from "@silvana-one/api";
import { AlertTriangle, Info, Share2 } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { toast } from "react-toastify";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FavoriteButton } from "@/components/ui/favorite-button";
import { NftImage } from "@/components/ui/nft-image";
import { AddressContext } from "@/context/address";
import { useTokenDetails } from "@/context/details";
import { getNFTInfo, getTransactions } from "@/lib/api";
import { explorerAccountUrl, explorerTokenUrl, getChainId } from "@/lib/chain";
import { algoliaGetCollection, algoliaGetNFT } from "@/lib/search";
import { sleep } from "@/lib/sleep";
import type { TokenAction } from "@/lib/token";
import { getWalletInfo } from "@/lib/wallet";
import { NftStats } from "./NFTStats";

function formatPrice(num: number | undefined): string {
  if (num === undefined) return "-";
  return num.toLocaleString("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 9,
  });
}

function buildMutabilityNotes(
  nft: NftInfo | undefined,
  collection: CollectionInfo | undefined
): { ownerChanges: string[]; creatorWarnings: string[] } {
  if (!nft) return { ownerChanges: [], creatorWarnings: [] };

  const ownerChanges: string[] = [];
  if (nft.canChangeMetadata) ownerChanges.push("metadata");
  if (nft.canChangeName) ownerChanges.push("name");
  if (nft.canChangeStorage) ownerChanges.push("storage pointer");
  if (nft.canChangeMetadataVerificationKeyHash) {
    ownerChanges.push("metadata verification key");
  }
  if (nft.canPause) ownerChanges.push("paused status");

  const creatorWarnings: string[] = [];
  if (collection?.requireTransferApproval) {
    creatorWarnings.push(
      "The collection creator requires admin approval for transfers in this collection."
    );
  }
  if (collection?.collectionIsPaused || nft.isPaused) {
    creatorWarnings.push("This NFT or collection is currently paused.");
  }
  if (!nft.requireOwnerAuthorizationToUpgrade) {
    creatorWarnings.push(
      "Contract code upgrades do not require the NFT owner's signature."
    );
  }
  creatorWarnings.push(
    "On Mina NFT collections, the collection creator can pause or permanently stop transfers of NFTs in the collection unless the collection contract is locked."
  );

  return { ownerChanges, creatorWarnings };
}

interface ItemDetailsProps {
  collectionAddress: string;
  nftAddress: string;
  initialNft?: NftInfo;
  initialCollection?: CollectionInfo;
}

export default function NftDetails({
  collectionAddress,
  nftAddress,
  initialNft,
  initialCollection,
}: ItemDetailsProps) {
  const searchParams = useSearchParams();
  const { state, dispatch } = useTokenDetails();
  const { address, setAddress } = useContext(AddressContext);

  const [imageModalOpen, setImageModalOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<
    "actions" | "state" | "transactions"
  >("actions");
  const [selectedAction, setSelectedAction] =
    useState<Exclude<TokenAction, "mint">>("buy");
  const [txLoading, setTxLoading] = useState(false);
  const [txError, setTxError] = useState<string | undefined>(undefined);
  const [loadError, setLoadError] = useState<string | undefined>(undefined);

  const tokenAddress = nftAddress;
  const cachedNft = state.nfts[collectionAddress]?.[nftAddress];
  const item = cachedNft?.info ?? initialNft;
  const collectionInfo =
    state.collections[collectionAddress]?.info ?? initialCollection;
  const transactions = cachedNft?.transactions;
  const [itemLoading, setItemLoading] = useState(!item);
  const latestItemRef = useRef<NftInfo | undefined>(item);
  const activeTargetRef = useRef(`${collectionAddress}:${tokenAddress}`);
  activeTargetRef.current = `${collectionAddress}:${tokenAddress}`;
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;
  const loadedTxTargetRef = useRef<string | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    latestItemRef.current = item;
  }, [item]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const requested = searchParams.get("action");
    if (
      requested === "buy" ||
      requested === "sell" ||
      requested === "transfer" ||
      requested === "approve"
    ) {
      setActiveTab("actions");
      setSelectedAction(requested);
    }
  }, [searchParams]);

  useEffect(() => {
    if (initialNft && !cachedNft?.info) {
      dispatch({
        type: "SET_NFT_INFO",
        payload: { collectionAddress, tokenAddress, info: initialNft },
      });
    }
  }, [collectionAddress, tokenAddress, initialNft, cachedNft?.info, dispatch]);

  useEffect(() => {
    if (initialCollection && !state.collections[collectionAddress]?.info) {
      dispatch({
        type: "SET_COLLECTION_INFO",
        payload: { collectionAddress, info: initialCollection },
      });
    }
  }, [
    collectionAddress,
    initialCollection,
    state.collections,
    dispatch,
  ]);

  useEffect(() => {
    let active = true;
    setLoadError(undefined);
    setItemLoading(!initialNft);
    async function refreshNft() {
      let hasDisplayItem = Boolean(initialNft);
      if (!hasDisplayItem) {
        const algoliaNft = await algoliaGetNFT({
          collectionAddress,
          tokenAddress,
        });
        if (active && algoliaNft) {
          hasDisplayItem = true;
          dispatch({
            type: "SET_NFT_INFO",
            payload: { collectionAddress, tokenAddress, info: algoliaNft },
          });
        }
      }
      const liveInfo = await getNFTInfo({
        collectionAddress,
        nftAddress: tokenAddress,
      });
      if (!active) return;
      if (liveInfo.success && liveInfo.info?.nft) {
        dispatch({
          type: "SET_NFT_INFO",
          payload: {
            collectionAddress,
            tokenAddress,
            info: liveInfo.info.nft,
          },
        });
        if (liveInfo.info.collection) {
          dispatch({
            type: "SET_COLLECTION_INFO",
            payload: {
              collectionAddress,
              info: liveInfo.info.collection,
            },
          });
        }
        setLoadError(undefined);
      } else if (!hasDisplayItem && !liveInfo.success) {
        setLoadError(liveInfo.error);
      }
      setItemLoading(false);
    }
    void refreshNft();
    return () => {
      active = false;
    };
  }, [collectionAddress, tokenAddress, initialNft, dispatch]);

  useEffect(() => {
    let active = true;
    async function loadCollection() {
      if (collectionInfo) return;
      const col = await algoliaGetCollection({ collectionAddress });
      if (active && col) {
        dispatch({
          type: "SET_COLLECTION_INFO",
          payload: { collectionAddress, info: col },
        });
      }
    }
    void loadCollection();
    return () => {
      active = false;
    };
  }, [collectionAddress, collectionInfo, dispatch]);

  useEffect(() => {
    let active = true;
    if (!address) {
      const expectedChain = getChainId();
      void getWalletInfo().then((info) => {
        if (active && info.address && info.network === expectedChain) {
          setAddress(info.address);
        }
      });
    }
    return () => {
      active = false;
    };
  }, [address, setAddress]);

  useEffect(() => {
    const scopePrefix = `${collectionAddress}:${tokenAddress}:`;
    if (
      loadedTxTargetRef.current !== null &&
      !loadedTxTargetRef.current.startsWith(scopePrefix)
    ) {
      loadedTxTargetRef.current = null;
    }
    setTxError(undefined);
    setTxLoading(false);
  }, [collectionAddress, tokenAddress]);

  // D2: Lazy-load transactions only when the Transactions tab is opened so initial NFT page load
  // does not queue a slow Blockberry Server Action behind getNFTInfo.
  useEffect(() => {
    if (activeTab !== "transactions" || !item?.tokenId) return;
    const txTargetKey = `${collectionAddress}:${tokenAddress}:${item.tokenId}`;
    if (loadedTxTargetRef.current === txTargetKey) return;

    let active = true;
    async function loadTransactions() {
      setTxLoading(true);
      setTxError(undefined);
      try {
        const res = await getTransactions({
          collectionAddress,
          nftAddress: tokenAddress,
        });
        if (!active) return;
        if (res.success) {
          loadedTxTargetRef.current = txTargetKey;
          dispatch({
            type: "SET_NFT_TRANSACTIONS",
            payload: {
              collectionAddress,
              tokenAddress,
              transactions: res.transactions,
            },
          });
        } else {
          setTxError(res.error);
        }
      } catch {
        if (!active) return;
        setTxError("Could not load transactions. Please try again.");
      } finally {
        if (active) {
          setTxLoading(false);
        }
      }
    }
    void loadTransactions();
    return () => {
      active = false;
      setTxLoading(false);
    };
  }, [activeTab, collectionAddress, tokenAddress, item?.tokenId, dispatch]);

  const handleActionApplied = useCallback(async () => {
    const targetKey = `${collectionAddress}:${tokenAddress}`;
    const prev =
      latestItemRef.current &&
      latestItemRef.current.collectionAddress === collectionAddress &&
      latestItemRef.current.tokenAddress === tokenAddress
        ? latestItemRef.current
        : undefined;
    const prevOwner = prev?.owner;
    const normPrice = (p: number | undefined) =>
      typeof p === "number" && Number.isFinite(p) && p > 0 ? p : 0;
    const normApproved = (a: string | undefined) => a?.trim() ?? "";
    const prevPriceNorm = normPrice(prev?.price);
    const prevApprovedNorm = normApproved(prev?.approved);

    for (let attempt = 0; attempt < 5; attempt += 1) {
      if (!isMountedRef.current || activeTargetRef.current !== targetKey) {
        return;
      }
      if (attempt > 0) {
        await sleep(1500);
        if (!isMountedRef.current || activeTargetRef.current !== targetKey) {
          return;
        }
      }
      let liveInfo: Awaited<ReturnType<typeof getNFTInfo>>;
      try {
        liveInfo = await getNFTInfo({
          collectionAddress,
          nftAddress: tokenAddress,
        });
      } catch {
        continue;
      }
      if (!isMountedRef.current || activeTargetRef.current !== targetKey) {
        return;
      }
      if (liveInfo.success && liveInfo.info?.nft) {
        const nextNft = liveInfo.info.nft;
        dispatch({
          type: "SET_NFT_INFO",
          payload: {
            collectionAddress,
            tokenAddress,
            info: nextNft,
          },
        });
        if (liveInfo.info.collection) {
          dispatch({
            type: "SET_COLLECTION_INFO",
            payload: {
              collectionAddress,
              info: liveInfo.info.collection,
            },
          });
        }
        const changed =
          prev !== undefined &&
          (nextNft.owner !== prevOwner ||
            normPrice(nextNft.price) !== prevPriceNorm ||
            normApproved(nextNft.approved) !== prevApprovedNorm);
        if (changed) {
          break;
        }
      }
    }

    if (!isMountedRef.current || activeTargetRef.current !== targetKey) return;
    // Mark cached transactions stale so opening the Transactions tab fetches fresh history;
    // only fetch immediately if the user is already viewing the Transactions tab.
    loadedTxTargetRef.current = null;
    if (activeTabRef.current !== "transactions") return;
    try {
      const txRes = await getTransactions({
        collectionAddress,
        nftAddress: tokenAddress,
      });
      if (!isMountedRef.current || activeTargetRef.current !== targetKey) {
        return;
      }
      if (txRes.success) {
        if (latestItemRef.current?.tokenId) {
          loadedTxTargetRef.current = `${collectionAddress}:${tokenAddress}:${latestItemRef.current.tokenId}`;
        }
        dispatch({
          type: "SET_NFT_TRANSACTIONS",
          payload: {
            collectionAddress,
            tokenAddress,
            transactions: txRes.transactions,
          },
        });
        setTxError(undefined);
      }
    } catch {
      // Non-fatal: keep existing transactions if a transient network error occurs
    }
  }, [collectionAddress, tokenAddress, dispatch]);

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      toast.success("NFT link copied to clipboard.");
    } catch {
      toast.error("Could not copy link.");
    }
  };

  const handleJumpToBuy = () => {
    setActiveTab("actions");
    setSelectedAction("buy");
    const target = document.getElementById("nft-stats-section");
    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    target?.scrollIntoView({
      behavior: prefersReducedMotion ? "auto" : "smooth",
    });
  };

  const isOwnNft = Boolean(address && item?.owner && address === item.owner);

  const { ownerChanges, creatorWarnings } = buildMutabilityNotes(
    item,
    collectionInfo
  );

  if (!itemLoading && !item) {
    return (
      <section className="container py-24 text-center" aria-live="polite">
        <h1 className="font-display text-3xl text-jacarta-700 dark:text-white">
          NFT Not Found
        </h1>
        <p className="mt-3 text-sm text-jacarta-500 dark:text-jacarta-300">
          {loadError ||
            "We could not find an NFT at this address on the active network."}
        </p>
        <div className="mt-6">
          <Link
            href="/"
            className="inline-flex h-10 items-center justify-center rounded-full bg-accent px-6 text-sm font-semibold text-white transition-colors hover:bg-accent-dark"
          >
            Back to Explore
          </Link>
        </div>
      </section>
    );
  }

  return (
    <section className="relative pb-24 pt-12 lg:py-24">
      <picture className="pointer-events-none absolute inset-0 -z-10 dark:hidden">
        <Image
          width={1920}
          height={789}
          src="/img/gradient_light.jpg"
          alt=""
          className="h-full w-full object-cover"
        />
      </picture>

      <div className="container px-4 sm:px-6">
        {loadError && !item && (
          <div
            role="alert"
            className="mb-8 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200"
          >
            {loadError}
          </div>
        )}

        <div className="md:flex md:flex-wrap md:items-start">
          {/* Artwork */}
          <figure className="mb-8 md:w-2/5 md:shrink-0 lg:w-1/2">
            <button
              type="button"
              onClick={() => setImageModalOpen(true)}
              aria-label={`View full-size artwork for ${item?.name || "NFT"}`}
              className="group relative block aspect-square w-full overflow-hidden rounded-2.5xl border border-jacarta-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:border-jacarta-600"
            >
              <NftImage
                src={item?.image}
                alt={item?.name || "NFT artwork"}
                label={item?.name || "NFT"}
                fill
                priority
                sizes="(max-width: 768px) 100vw, 50vw"
                className="h-full w-full object-cover transition-transform group-hover:scale-[1.01] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
              />
            </button>

            <Dialog open={imageModalOpen} onOpenChange={setImageModalOpen}>
              <DialogContent className="max-w-3xl">
                <DialogHeader>
                  <DialogTitle>{item?.name || "NFT Artwork"}</DialogTitle>
                  <DialogDescription>
                    {item?.collectionName || "MinaNFT"}
                  </DialogDescription>
                </DialogHeader>
                <div className="relative aspect-square w-full overflow-hidden rounded-xl">
                  <NftImage
                    src={item?.image}
                    alt={item?.name || "NFT artwork"}
                    label={item?.name || "NFT"}
                    fill
                    sizes="(max-width: 768px) 95vw, 720px"
                    className="h-full w-full object-contain"
                  />
                </div>
              </DialogContent>
            </Dialog>
          </figure>

          {/* Details */}
          <div className="min-w-0 md:w-3/5 md:pl-8 lg:w-1/2 lg:pl-14">
            <div className="mb-4 flex items-start justify-between gap-3">
              <h1 className="min-w-0 break-words font-display text-3xl font-semibold text-jacarta-700 dark:text-white sm:text-4xl">
                {item?.name || "NFT"}
              </h1>
              <div className="flex shrink-0 items-center gap-2">
                <FavoriteButton
                  collectionAddress={collectionAddress}
                  nftAddress={tokenAddress}
                  nftName={item?.name}
                />
                <button
                  type="button"
                  aria-label="Copy link to this NFT"
                  onClick={() => {
                    void handleCopyLink();
                  }}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-jacarta-100 bg-white text-jacarta-600 transition-colors hover:border-accent hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:border-jacarta-600 dark:bg-jacarta-700 dark:text-jacarta-200 dark:hover:text-accent-light"
                >
                  <Share2 className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            {item?.symbol && (
              <p className="mb-4 text-sm font-medium text-jacarta-500 dark:text-jacarta-300">
                {item.symbol}
              </p>
            )}

            {item?.description && (
              <p className="mb-6 break-words text-sm leading-relaxed text-jacarta-600 dark:text-jacarta-200">
                {item.description}
              </p>
            )}

            <dl className="mb-6 space-y-2.5 text-sm">
              {item?.collectionAddress && (
                <div>
                  <dt className="text-jacarta-500 dark:text-jacarta-300">
                    Collection
                  </dt>
                  <dd className="mt-0.5 break-all">
                    <Link
                      href={`/collection/${item.collectionAddress}`}
                      className="font-semibold text-accent hover:underline dark:text-accent-light"
                    >
                      {item.collectionName || item.collectionAddress}
                    </Link>
                  </dd>
                </div>
              )}

              <div>
                <dt className="text-jacarta-500 dark:text-jacarta-300">
                  NFT Address
                </dt>
                <dd className="mt-0.5 break-all font-mono text-xs">
                  <Link
                    href={`${explorerAccountUrl()}${encodeURIComponent(tokenAddress)}`}
                    className="text-accent hover:underline dark:text-accent-light"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {tokenAddress}
                  </Link>
                </dd>
              </div>

              {item?.owner && (
                <div>
                  <dt className="text-jacarta-500 dark:text-jacarta-300">
                    Owner
                  </dt>
                  <dd className="mt-0.5 break-all font-mono text-xs">
                    <Link
                      href={`/user/${item.owner}`}
                      className="text-accent hover:underline dark:text-accent-light"
                    >
                      {item.owner}
                    </Link>
                  </dd>
                </div>
              )}

              {item?.tokenId && (
                <div>
                  <dt className="text-jacarta-500 dark:text-jacarta-300">
                    Token ID
                  </dt>
                  <dd className="mt-0.5 break-all font-mono text-xs">
                    <Link
                      href={`${explorerTokenUrl()}${encodeURIComponent(item.tokenId)}`}
                      className="text-accent hover:underline dark:text-accent-light"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {item.tokenId}
                    </Link>
                  </dd>
                </div>
              )}
            </dl>

            {typeof item?.price === "number" &&
              Number.isFinite(item.price) &&
              item.price > 0 && (
              <div className="mb-6 max-w-md rounded-xl border border-jacarta-100 bg-white p-6 dark:border-jacarta-600 dark:bg-jacarta-800">
                <span className="block text-sm text-jacarta-500 dark:text-jacarta-300">
                  Listed price
                </span>
                <p className="mt-1 text-2xl font-semibold tabular-nums text-emerald-700 dark:text-emerald-300">
                  {formatPrice(item.price)} MINA
                </p>
                {isOwnNft ? (
                  <p className="mt-3 text-xs font-medium text-jacarta-500 dark:text-jacarta-300">
                    You currently own this NFT. Use the Sell tab below to change
                    the price or cancel the sale.
                  </p>
                ) : (
                  <Button
                    variant="primary"
                    size="lg"
                    className="mt-5 w-full"
                    onClick={handleJumpToBuy}
                  >
                    Buy
                  </Button>
                )}
              </div>
            )}

            {/* Step 8e: Plain-language NFT mutability & creator powers */}
            {item && (
              <div className="rounded-xl border border-jacarta-100 bg-white p-5 dark:border-jacarta-600 dark:bg-jacarta-800">
                <h2 className="mb-2 flex items-center gap-2 font-display text-base font-semibold text-jacarta-700 dark:text-white">
                  <Info
                    className="h-4 w-4 text-accent dark:text-accent-light"
                    aria-hidden="true"
                  />
                  What can still be changed
                </h2>
                <p className="text-sm text-jacarta-600 dark:text-jacarta-200">
                  {ownerChanges.length > 0
                    ? `The NFT owner is allowed to change: ${ownerChanges.join(", ")}.`
                    : "The NFT owner cannot change the NFT's name, metadata, or storage pointer."}
                </p>
                <ul className="mt-3 space-y-1.5 text-xs text-jacarta-600 dark:text-jacarta-300">
                  {creatorWarnings.map((warning) => (
                    <li key={warning} className="flex items-start gap-2">
                      <AlertTriangle
                        className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-300"
                        aria-hidden="true"
                      />
                      <span>{warning}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>

        <NftStats
          transactions={transactions}
          transactionsLoading={
            txLoading ||
            itemLoading ||
            (!item && !loadError) ||
            (activeTab === "transactions" &&
              Boolean(item?.tokenId) &&
              !txError &&
              transactions === undefined)
          }
          transactionsError={txError}
          tokenAddress={tokenAddress}
          collectionAddress={collectionAddress}
          nftInfo={item}
          collectionInfo={collectionInfo}
          activeTab={activeTab}
          onActiveTabChange={setActiveTab}
          selectedAction={selectedAction}
          onSelectAction={setSelectedAction}
          onActionApplied={handleActionApplied}
        />
      </div>
    </section>
  );
}
