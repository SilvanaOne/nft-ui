"use client";

import type { CollectionInfo, NftInfo } from "@silvana-one/api";
import { Heart, Layers, RefreshCw, Sparkles } from "lucide-react";
import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "react-toastify";
import Pagination from "@/components/common/Pagination";
import Sidebar from "@/components/nft/Sidebar";
import { Button } from "@/components/ui/button";
import { NftCard } from "@/components/ui/nft-card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { NftCardSkeletonGrid } from "@/components/ui/skeleton";
import { AddressContext } from "@/context/address";
import { SearchContext } from "@/context/search";
import { getChainId } from "@/lib/chain";
import { readFavoriteIds, subscribeFavorites } from "@/lib/favorites";
import {
  algoliaGetCollectionList,
  algoliaGetFavoritesByIds,
  algoliaGetNFTs,
} from "@/lib/search";
import { MAX_FAVORITE_IDS_PER_QUERY } from "@/lib/validation";
import { connectWallet, getWalletInfo } from "@/lib/wallet";

type CategoryFilter = "all" | "owned" | "issued" | "favorites";

const NUMBER_OF_ITEMS_OPTIONS = [20, 50, 100] as const;
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

export type TokenListProps = {
  title?: string;
  initialNumberOfItems?: number;
  hideSidebar?: boolean;
  hideFilters?: boolean;
  collectionAddress?: string;
  nfts?: NftInfo[];
};

function sortNfts(items: NftInfo[]): NftInfo[] {
  return [...items]
    .filter((item) => item.tokenAddress !== item.collectionAddress)
    .sort((a, b) => {
      const aHasPrice = typeof a.price === "number" && a.price > 0;
      const bHasPrice = typeof b.price === "number" && b.price > 0;
      if (aHasPrice && !bHasPrice) return -1;
      if (!aHasPrice && bHasPrice) return 1;
      const aTime = a.updated || a.created || 0;
      const bTime = b.updated || b.created || 0;
      return bTime - aTime;
    });
}

function matchesFavoriteFilters(
  item: NftInfo,
  filters: {
    query: string;
    collectionAddress?: string;
    minPrice?: number;
    maxPrice?: number;
    createdLaterThan?: number;
  }
): boolean {
  if (
    filters.collectionAddress &&
    item.collectionAddress !== filters.collectionAddress
  ) {
    return false;
  }
  const price = typeof item.price === "number" ? item.price : 0;
  if (filters.minPrice !== undefined && price < filters.minPrice) {
    return false;
  }
  if (
    filters.maxPrice !== undefined &&
    (price <= 0 || price > filters.maxPrice)
  ) {
    return false;
  }
  if (
    filters.createdLaterThan !== undefined &&
    (item.created ?? 0) < filters.createdLaterThan
  ) {
    return false;
  }
  const q = filters.query.trim().toLowerCase();
  if (q) {
    const hay = `${item.name ?? ""} ${item.collectionName ?? ""} ${item.description ?? ""}`.toLowerCase();
    if (!hay.includes(q)) return false;
  }
  return true;
}

export default function TokenList({
  title,
  initialNumberOfItems,
  hideSidebar = false,
  hideFilters = false,
  collectionAddress,
  nfts,
}: TokenListProps) {
  const { search, setSearch } = useContext(SearchContext);
  const { address, setAddress } = useContext(AddressContext);

  const [activeCategory, setActiveCategory] = useState<CategoryFilter>("all");
  const [refreshCounter, setRefreshCounter] = useState(0);
  const [items, setItems] = useState<NftInfo[]>(() =>
    nfts ? sortNfts(nfts) : []
  );
  const [isLoading, setIsLoading] = useState(!nfts);
  const [errorMessage, setErrorMessage] = useState<string | undefined>(
    undefined
  );
  const [issuedTruncated, setIssuedTruncated] = useState(false);

  const [collections, setCollections] = useState<CollectionInfo[]>([]);
  const [collectionsTruncated, setCollectionsTruncated] = useState(false);
  const [selectedCollection, setSelectedCollection] = useState<
    string | undefined
  >(undefined);
  const [onSale, setOnSale] = useState(false);
  const [newNFT, setNewNFT] = useState(false);
  const [priceRange, setPriceRange] = useState<{
    minPrice?: number;
    maxPrice?: number;
  }>({});

  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [numberOfItems, setNumberOfItems] = useState<number>(
    initialNumberOfItems &&
      (NUMBER_OF_ITEMS_OPTIONS as readonly number[]).includes(
        initialNumberOfItems
      )
      ? initialNumberOfItems
      : NUMBER_OF_ITEMS_OPTIONS[0]
  );

  const [debouncedSearch, setDebouncedSearch] = useState(search);
  const prevDebouncedSearchRef = useRef(search);
  const [favoriteVersion, setFavoriteVersion] = useState(0);
  const requestIdRef = useRef(0);

  // Debounce search query by 300ms and reset to page 1 on change (never inside a state updater)
  useEffect(() => {
    const timer = setTimeout(() => {
      if (prevDebouncedSearchRef.current !== search) {
        prevDebouncedSearchRef.current = search;
        setDebouncedSearch(search);
        setPage(1);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const effectiveCollection = collectionAddress ?? selectedCollection;

  const handleSelectCategory = (next: CategoryFilter) => {
    setActiveCategory(next);
    setPage(1);
  };

  const handleSelectCollection = (next: string | undefined) => {
    setSelectedCollection(next);
    setPage(1);
  };

  const handleSetOnSale = (next: boolean) => {
    setOnSale(next);
    setPage(1);
  };

  const handleSetNewNFT = (next: boolean) => {
    setNewNFT(next);
    setPage(1);
  };

  const handleSetPriceRange = (next: { minPrice?: number; maxPrice?: number }) => {
    setPriceRange(next);
    setPage(1);
  };

  // Sync static nfts prop when used on User profile page
  useEffect(() => {
    if (nfts) {
      setItems(sortNfts(nfts));
      setIsLoading(false);
      setErrorMessage(undefined);
    }
  }, [nfts]);

  // Subscribe to favorite changes only when viewing the Favorites filter
  useEffect(() => {
    if (activeCategory !== "favorites") return;
    return subscribeFavorites(() => {
      setFavoriteVersion((v) => v + 1);
    });
  }, [activeCategory]);

  // Load collections for sidebar
  useEffect(() => {
    if (hideSidebar || nfts) return;
    let cancelled = false;
    void (async () => {
      const res = await algoliaGetCollectionList();
      if (cancelled) return;
      if (res.ok) {
        setCollections(res.collections);
        setCollectionsTruncated(Boolean(res.truncated));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [hideSidebar, nfts]);

  const effectiveMinPrice =
    priceRange.minPrice !== undefined
      ? onSale
        ? Math.max(priceRange.minPrice, 0.0001)
        : priceRange.minPrice
      : onSale || priceRange.maxPrice !== undefined
        ? 0.0001
        : undefined;

  const fetchTokenList = useCallback(
    async (_trigger: number) => {
      if (nfts) return;
      const reqId = ++requestIdRef.current;
      const isStale = () => requestIdRef.current !== reqId;

      setIsLoading(true);
      setErrorMessage(undefined);
      setIssuedTruncated(false);

      // Compute the 7-day cutoff inside the fetch callback (never in render deps)
      const createdLaterThan = newNFT ? Date.now() - SEVEN_DAYS_MS : undefined;

      try {
        // Favorites filter requires NO wallet connection
        if (activeCategory === "favorites") {
          const favoriteIds = readFavoriteIds();
          if (favoriteIds.length === 0) {
            if (!isStale()) {
              setItems([]);
              setTotalPages(0);
              setIsLoading(false);
            }
            return;
          }

          const fetched: NftInfo[] = [];
          for (
            let i = 0;
            i < favoriteIds.length;
            i += MAX_FAVORITE_IDS_PER_QUERY
          ) {
            const chunk = favoriteIds.slice(i, i + MAX_FAVORITE_IDS_PER_QUERY);
            const res = await algoliaGetFavoritesByIds({ ids: chunk });
            if (isStale()) return;
            if (!res.ok) {
              setErrorMessage(
                res.error || "Could not load favorite NFTs. Please try again."
              );
              setIsLoading(false);
              return;
            }
            fetched.push(...res.items);
          }

          if (isStale()) return;

          const filtered = sortNfts(
            fetched.filter((item) =>
              matchesFavoriteFilters(item, {
                query: debouncedSearch,
                collectionAddress: effectiveCollection,
                minPrice: effectiveMinPrice,
                maxPrice: priceRange.maxPrice,
                createdLaterThan,
              })
            )
          );
          const total = Math.ceil(filtered.length / numberOfItems);
          const clampedPage = total > 0 ? Math.min(page, total) : 1;
          const start = (clampedPage - 1) * numberOfItems;
          setItems(filtered.slice(start, start + numberOfItems));
          setTotalPages(total);
          if (clampedPage !== page) {
            setPage(clampedPage);
          }
          setIsLoading(false);
          return;
        }

        let userAddress = address;
        const needsWallet =
          activeCategory === "owned" || activeCategory === "issued";
        if (needsWallet && !userAddress) {
          const expectedChain = getChainId();
          const info = await getWalletInfo();
          if (isStale()) return;
          if (info.address && info.network === expectedChain) {
            userAddress = info.address;
          } else {
            const connected = await connectWallet();
            if (isStale()) return;
            if (connected.success && connected.address) {
              userAddress = connected.address;
            }
          }
          if (userAddress) {
            // Updating AddressContext re-triggers fetchTokenList once with the connected address
            setAddress(userAddress);
            return;
          } else {
            toast.info(
              "Connect Auro Wallet to filter by your NFTs or collections."
            );
            setActiveCategory("all");
            setIsLoading(false);
            return;
          }
        }

        const result = await algoliaGetNFTs({
          query: debouncedSearch,
          page: page - 1,
          hitsPerPage: numberOfItems,
          ownedByAddress: activeCategory === "owned" ? userAddress : undefined,
          issuedByAddress:
            activeCategory === "issued" ? userAddress : undefined,
          collectionAddress: effectiveCollection,
          minPrice: effectiveMinPrice,
          maxPrice: priceRange.maxPrice,
          createdLaterThan,
        });

        if (isStale()) return;

        if (!result.ok || !result.data) {
          setErrorMessage(
            result.error || "Failed to load NFTs. Please try again."
          );
          setItems([]);
          setTotalPages(0);
          setIsLoading(false);
          return;
        }

        setItems(sortNfts(result.data.hits));
        setTotalPages(result.data.nbPages);
        setIssuedTruncated(Boolean(result.truncated));
        setIsLoading(false);
      } catch {
        if (!isStale()) {
          setErrorMessage("Failed to load NFTs. Please try again.");
          setIsLoading(false);
        }
      }
    },
    [
      nfts,
      activeCategory,
      address,
      setAddress,
      debouncedSearch,
      page,
      numberOfItems,
      effectiveCollection,
      effectiveMinPrice,
      priceRange.maxPrice,
      newNFT,
    ]
  );

  useEffect(() => {
    void fetchTokenList(refreshCounter + favoriteVersion);
    return () => {
      // Invalidate in-flight requests on unmount or dependency change
      requestIdRef.current += 1;
    };
  }, [fetchTokenList, refreshCounter, favoriteVersion]);

  // Paginate static nfts list if provided
  const displayedItems = useMemo(() => {
    if (!nfts) return items;
    const start = (page - 1) * numberOfItems;
    return items.slice(start, start + numberOfItems);
  }, [nfts, items, page, numberOfItems]);

  const effectiveTotalPages = nfts
    ? Math.ceil(items.length / numberOfItems)
    : totalPages;

  const hasActiveFilters =
    activeCategory !== "all" ||
    Boolean(selectedCollection) ||
    onSale ||
    newNFT ||
    priceRange.minPrice !== undefined ||
    priceRange.maxPrice !== undefined ||
    search.trim().length > 0 ||
    debouncedSearch.trim().length > 0;

  const resetAllFilters = () => {
    setActiveCategory("all");
    setSelectedCollection(undefined);
    setOnSale(false);
    setNewNFT(false);
    setPriceRange({});
    setSearch("");
    prevDebouncedSearchRef.current = "";
    setDebouncedSearch("");
    setPage(1);
  };

  return (
    <section
      className={collectionAddress || nfts ? "py-6" : "pb-16 pt-28 sm:pt-32"}
    >
      <div className="container">
        {title && (
          <h1 className="mb-8 text-center font-display text-4xl text-jacarta-700 dark:text-white sm:text-5xl">
            {title}
          </h1>
        )}

        {!hideSidebar && (
          <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
            {!hideFilters ? (
              <fieldset className="flex flex-wrap items-center gap-2 border-0 p-0">
                <legend className="sr-only">Filter NFTs</legend>
                {(
                  [
                    { id: "all", label: "All", Icon: null },
                    { id: "owned", label: "My NFTs", Icon: Sparkles },
                    {
                      id: "issued",
                      label: "Collections I created",
                      Icon: Layers,
                    },
                    { id: "favorites", label: "Favorites", Icon: Heart },
                  ] as const
                ).map(({ id, label, Icon }) => {
                  const selected = activeCategory === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => handleSelectCategory(id)}
                      className={`inline-flex h-10 items-center gap-1.5 rounded-lg border px-4 font-display text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                        selected
                          ? "border-accent bg-accent text-white"
                          : "border-jacarta-100 bg-white text-jacarta-700 hover:border-accent hover:text-accent dark:border-jacarta-600 dark:bg-jacarta-800 dark:text-white dark:hover:border-accent-light dark:hover:text-accent-light"
                      }`}
                    >
                      {Icon && (
                        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                      )}
                      <span>{label}</span>
                    </button>
                  );
                })}
              </fieldset>
            ) : (
              <div />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setRefreshCounter((c) => c + 1)}
                aria-label="Refresh NFT list"
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-jacarta-100 bg-white text-jacarta-700 transition-colors hover:border-accent hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:border-jacarta-600 dark:bg-jacarta-700 dark:text-white dark:hover:border-accent-light"
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
              </button>

              <Select
                value={String(numberOfItems)}
                onValueChange={(val) => {
                  const parsed = Number(val);
                  if (Number.isFinite(parsed) && parsed > 0) {
                    setNumberOfItems(parsed);
                    setPage(1);
                  }
                }}
              >
                <SelectTrigger
                  aria-label="Items per page"
                  className="w-36 font-display"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {NUMBER_OF_ITEMS_OPTIONS.map((opt) => (
                    <SelectItem key={opt} value={String(opt)}>
                      {opt} per page
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        )}

        <div className="mt-4 lg:flex lg:items-start">
          {!hideSidebar && (
            <Sidebar
              collections={collections}
              collectionsTruncated={collectionsTruncated}
              selectedCollection={selectedCollection}
              setSelectedCollection={handleSelectCollection}
              onSale={onSale}
              newNFT={newNFT}
              minPrice={priceRange.minPrice}
              maxPrice={priceRange.maxPrice}
              setOnSale={handleSetOnSale}
              setNewNFT={handleSetNewNFT}
              setPriceRange={handleSetPriceRange}
            />
          )}

          <div className="min-w-0 flex-1" aria-live="polite">
            {issuedTruncated && !isLoading && (
              <div className="mb-6 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100">
                Showing NFTs from your first 50 collections. Select a specific
                collection from the sidebar or search to view others.
              </div>
            )}

            {errorMessage && (
              <div
                role="alert"
                className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red/30 bg-red/10 p-4 text-sm text-jacarta-700 dark:text-white"
              >
                <span>{errorMessage}</span>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setRefreshCounter((c) => c + 1)}
                >
                  Retry
                </Button>
              </div>
            )}

            {isLoading ? (
              <NftCardSkeletonGrid count={hideSidebar ? 4 : 8} />
            ) : displayedItems.length === 0 ? (
              <div className="rounded-2xl border border-jacarta-100 bg-white px-6 py-14 text-center dark:border-jacarta-600 dark:bg-jacarta-800">
                <p className="font-display text-lg text-jacarta-700 dark:text-white">
                  {activeCategory === "favorites"
                    ? "No favorite NFTs yet"
                    : "No NFTs found"}
                </p>
                <p className="mt-2 text-sm text-jacarta-500 dark:text-jacarta-300">
                  {activeCategory === "favorites"
                    ? "Click the heart button on any NFT card to save it to your browser favorites."
                    : hasActiveFilters
                      ? "Try clearing one or more filters or adjusting your search query."
                      : "There are no NFTs to display here right now."}
                </p>
                {hasActiveFilters && (
                  <div className="mt-5">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={resetAllFilters}
                    >
                      Reset filters
                    </Button>
                  </div>
                )}
              </div>
            ) : (
              <div
                className={`grid grid-cols-1 gap-6 sm:grid-cols-2 ${
                  hideSidebar
                    ? "md:grid-cols-3 lg:grid-cols-4"
                    : "lg:grid-cols-3 xl:grid-cols-4"
                }`}
              >
                {displayedItems.map((elm) => (
                  <NftCard
                    key={`${elm.collectionAddress}:${elm.tokenAddress}`}
                    item={elm}
                    searchQuery={debouncedSearch}
                  />
                ))}
              </div>
            )}

            {!isLoading && (displayedItems.length > 0 || page > 1) && (
              <Pagination
                page={page}
                setPage={setPage}
                totalPages={Math.max(effectiveTotalPages, page > 1 ? page : 0)}
              />
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
