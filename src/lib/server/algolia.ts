import "server-only";

import { searchClient } from "@algolia/client-search";
import { log as logtail } from "@logtail/next";
import type { CollectionInfo, NftInfo } from "@silvana-one/api";
import { after } from "next/server";
import { getAlgoliaChain, getChain } from "@/lib/chain";
import { isBetterStackConfigured } from "@/lib/server/http-body";
import { checkRateLimit } from "@/lib/server/rate-limit";
import {
  MAX_ALGOLIA_HITS_PER_PAGE,
  MAX_FAVORITE_IDS_PER_QUERY,
  isValidFavoriteObjectId,
  isValidMinaAddress,
} from "@/lib/validation";

const MAX_COLLECTION_LIST_PAGES = 20;
const MAX_USER_NFT_PAGES = 10;
const MAX_ISSUED_COLLECTIONS_FILTER = 50;
const MAX_QUERY_LENGTH = 120;
const MAX_SEARCH_PAGE = 1000;
const LIST_CACHE_TTL_MS = 15_000;
const LIST_CACHE_MAX_ENTRIES = 64;

const searchLog = logtail.with({ service: "search-nft" });

function logSearchError(event: string, error: unknown): void {
  if (!isBetterStackConfigured()) return;
  let chain = "unknown";
  try {
    chain = getChain();
  } catch {
    chain = "unknown";
  }
  searchLog.error(event, {
    chain,
    message: error instanceof Error ? error.message : String(error),
  });
  try {
    after(async () => {
      await searchLog.flush().catch(() => {});
    });
  } catch {
    void searchLog.flush().catch(() => {});
  }
}

// Keep global collection list separate so arbitrary per-creator queries cannot evict it
const globalCollectionListCache = new Map<
  string,
  { expiresAt: number; result: ServerCollectionListResult }
>();
const creatorCollectionListCache = new Map<
  string,
  { expiresAt: number; result: ServerCollectionListResult }
>();
const userNftListCache = new Map<
  string,
  { expiresAt: number; result: ServerUserNftListResult }
>();

function setBoundedCache<T>(
  cache: Map<string, { expiresAt: number; result: T }>,
  key: string,
  result: T
): void {
  if (cache.size >= LIST_CACHE_MAX_ENTRIES && !cache.has(key)) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey) cache.delete(oldestKey);
  }
  cache.set(key, {
    expiresAt: Date.now() + LIST_CACHE_TTL_MS,
    result,
  });
}

function getAlgoliaContext(): {
  client: ReturnType<typeof searchClient>;
  indexName: string;
} | null {
  const project = process.env.NFT_ALGOLIA_PROJECT?.trim();
  const key = process.env.NFT_ALGOLIA_KEY?.trim();
  if (!project || !key) return null;
  const suffix = process.env.NFT_ALGOLIA_INDEX_SUFFIX?.trim() ?? "";
  const indexName = `standard-${getAlgoliaChain()}${suffix}`;
  return {
    client: searchClient(project, key),
    indexName,
  };
}

export interface AlgoliaNFTList {
  hits: NftInfo[];
  nbHits: number;
  page: number;
  nbPages: number;
  hitsPerPage: number;
}

export interface ServerCollectionListResult {
  ok: boolean;
  collections: CollectionInfo[];
  truncated?: boolean;
  error?: string;
}

export interface ServerUserNftListResult {
  ok: boolean;
  items: NftInfo[];
  truncated?: boolean;
  totalHits?: number;
  error?: string;
}

export async function serverGetCollectionList(
  params: { creator?: string } = {}
): Promise<ServerCollectionListResult> {
  if (!params || typeof params !== "object" || Array.isArray(params)) {
    return { ok: false, collections: [], error: "Invalid parameters." };
  }
  if (params.creator !== undefined && !isValidMinaAddress(params.creator)) {
    return { ok: false, collections: [], error: "Invalid creator address." };
  }

  const ctx = getAlgoliaContext();
  if (!ctx) {
    return {
      ok: false,
      collections: [],
      error: "Search service is not configured.",
    };
  }

  const isGlobal = params.creator === undefined;
  const cacheMap = isGlobal
    ? globalCollectionListCache
    : creatorCollectionListCache;
  const cacheKey = isGlobal ? ctx.indexName : `${ctx.indexName}:${params.creator}`;
  const cached = cacheMap.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.result;
  }

  const facetFilters = params.creator
    ? [`creator:${params.creator}`, "status:created", "contractType:collection"]
    : ["status:created", "contractType:collection"];

  try {
    const collections: CollectionInfo[] = [];
    let page = 0;
    let totalPages = 1;
    let rateLimitedMidway = false;

    while (page < totalPages && page < MAX_COLLECTION_LIST_PAGES) {
      if (page > 0) {
        const pageLimit = await checkRateLimit("api:read");
        if (!pageLimit.allowed) {
          rateLimitedMidway = true;
          break;
        }
      }
      const result = await ctx.client.searchSingleIndex<CollectionInfo>({
        indexName: ctx.indexName,
        searchParams: {
          query: "",
          hitsPerPage: MAX_ALGOLIA_HITS_PER_PAGE,
          page,
          facetFilters,
        },
      });
      if (Array.isArray(result.hits)) {
        collections.push(...result.hits);
      }
      totalPages = result.nbPages ?? 1;
      page += 1;
    }

    const truncated =
      rateLimitedMidway || totalPages > MAX_COLLECTION_LIST_PAGES;
    const finalResult: ServerCollectionListResult = {
      ok: true,
      collections,
      ...(truncated ? { truncated: true } : {}),
    };
    if (!rateLimitedMidway) {
      setBoundedCache(cacheMap, cacheKey, finalResult);
    }
    return finalResult;
  } catch (error: unknown) {
    logSearchError("serverGetCollectionList failed", error);
    return {
      ok: false,
      collections: [],
      error: "Could not load collections.",
    };
  }
}

export async function serverGetCollectionLeaderBoard(): Promise<{
  ok: boolean;
  items: { collectionAddress: string; minted: number }[];
  error?: string;
}> {
  const ctx = getAlgoliaContext();
  if (!ctx) {
    return { ok: false, items: [], error: "Search service is not configured." };
  }

  try {
    const result = await ctx.client.searchForFacetValues({
      indexName: ctx.indexName,
      facetName: "collectionAddress",
      searchForFacetValuesRequest: {
        maxFacetHits: 100,
      },
    });
    const hits = result.facetHits ?? [];
    return {
      ok: true,
      items: hits
        .filter((item) => isValidMinaAddress(item.value))
        .map((item) => ({
          collectionAddress: item.value,
          minted: Math.max(0, item.count - 1),
        })),
    };
  } catch (error: unknown) {
    logSearchError("serverGetCollectionLeaderBoard failed", error);
    return { ok: false, items: [], error: "Could not load leaderboard." };
  }
}

export async function serverGetUsersLeaderBoard(): Promise<{
  ok: boolean;
  items: { userAddress: string; owned: number }[];
  error?: string;
}> {
  const ctx = getAlgoliaContext();
  if (!ctx) {
    return { ok: false, items: [], error: "Search service is not configured." };
  }

  try {
    const result = await ctx.client.searchForFacetValues({
      indexName: ctx.indexName,
      facetName: "owner",
      searchForFacetValuesRequest: {
        maxFacetHits: 100,
      },
    });
    const hits = result.facetHits ?? [];
    return {
      ok: true,
      items: hits
        .filter((item) => isValidMinaAddress(item.value))
        .map((item) => ({
          userAddress: item.value,
          owned: item.count,
        })),
    };
  } catch (error: unknown) {
    logSearchError("serverGetUsersLeaderBoard failed", error);
    return { ok: false, items: [], error: "Could not load user leaderboard." };
  }
}

export async function serverGetCollectionHolders(params: {
  collectionAddress: string;
}): Promise<{
  ok: boolean;
  holders: { ownerAddress: string; numberOfNFTs: number }[];
  error?: string;
}> {
  if (
    !params ||
    typeof params !== "object" ||
    Array.isArray(params) ||
    !isValidMinaAddress(params.collectionAddress)
  ) {
    return { ok: false, holders: [], error: "Invalid collection address." };
  }
  const ctx = getAlgoliaContext();
  if (!ctx) {
    return {
      ok: false,
      holders: [],
      error: "Search service is not configured.",
    };
  }

  try {
    const nftsResult = await ctx.client.searchSingleIndex({
      indexName: ctx.indexName,
      searchParams: {
        query: "",
        hitsPerPage: 0,
        facetFilters: [
          `collectionAddress:${params.collectionAddress}`,
          "contractType:nft",
        ],
        facets: ["owner"],
        maxValuesPerFacet: 1000,
      },
    });
    const facets = nftsResult.facets?.owner ?? {};
    const holders = Object.entries(facets)
      .filter(([owner]) => isValidMinaAddress(owner))
      .map(([ownerAddress, numberOfNFTs]) => ({
        ownerAddress,
        numberOfNFTs,
      }))
      .sort((a, b) => b.numberOfNFTs - a.numberOfNFTs);

    return { ok: true, holders };
  } catch (error: unknown) {
    logSearchError("serverGetCollectionHolders failed", error);
    return { ok: false, holders: [], error: "Could not load holders." };
  }
}

function isAlgoliaNotFoundError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as { status?: unknown; statusCode?: unknown };
  const code = candidate.status ?? candidate.statusCode;
  return Number(code) === 404;
}

export async function serverGetCollection(params: {
  collectionAddress: string;
}): Promise<{ ok: boolean; collection?: CollectionInfo; error?: string }> {
  if (
    !params ||
    typeof params !== "object" ||
    Array.isArray(params) ||
    !isValidMinaAddress(params.collectionAddress)
  ) {
    return { ok: false, error: "Invalid collection address." };
  }
  const ctx = getAlgoliaContext();
  if (!ctx) {
    return { ok: false, error: "Search service is not configured." };
  }

  try {
    const result = await ctx.client.getObject({
      indexName: ctx.indexName,
      objectID: params.collectionAddress,
    });
    return { ok: true, collection: result as unknown as CollectionInfo };
  } catch (error: unknown) {
    if (!isAlgoliaNotFoundError(error)) {
      logSearchError("serverGetCollection failed", error);
    }
    return { ok: false, error: "Could not load collection." };
  }
}

export async function serverGetNFT(params: {
  collectionAddress: string;
  tokenAddress: string;
}): Promise<{ ok: boolean; nft?: NftInfo; error?: string }> {
  if (
    !params ||
    typeof params !== "object" ||
    Array.isArray(params) ||
    !isValidMinaAddress(params.collectionAddress) ||
    !isValidMinaAddress(params.tokenAddress)
  ) {
    return { ok: false, error: "Invalid NFT address." };
  }
  const ctx = getAlgoliaContext();
  if (!ctx) {
    return { ok: false, error: "Search service is not configured." };
  }

  try {
    const result = await ctx.client.getObject({
      indexName: ctx.indexName,
      objectID: `${params.collectionAddress}.${params.tokenAddress}`,
    });
    return { ok: true, nft: result as unknown as NftInfo };
  } catch (error: unknown) {
    if (!isAlgoliaNotFoundError(error)) {
      logSearchError("serverGetNFT failed", error);
    }
    return { ok: false, error: "Could not load NFT." };
  }
}

export async function serverGetFavoritesByIds(params: {
  ids: string[];
}): Promise<{ ok: boolean; items: NftInfo[]; error?: string }> {
  if (
    !params ||
    typeof params !== "object" ||
    Array.isArray(params) ||
    !Array.isArray(params.ids)
  ) {
    return { ok: false, items: [], error: "Invalid favorites list." };
  }
  const validIds = Array.from(
    new Set(params.ids.filter((id) => isValidFavoriteObjectId(id)))
  ).slice(0, MAX_FAVORITE_IDS_PER_QUERY);

  if (validIds.length === 0) {
    return { ok: true, items: [] };
  }

  const ctx = getAlgoliaContext();
  if (!ctx) {
    return { ok: false, items: [], error: "Search service is not configured." };
  }

  try {
    const response = await ctx.client.getObjects<NftInfo>({
      requests: validIds.map((objectID) => ({
        indexName: ctx.indexName,
        objectID,
      })),
    });
    const items: NftInfo[] = [];
    for (const item of response.results ?? []) {
      if (
        item !== null &&
        typeof item === "object" &&
        "tokenAddress" in item &&
        "collectionAddress" in item
      ) {
        items.push(item as NftInfo);
      }
    }
    return { ok: true, items };
  } catch (error: unknown) {
    logSearchError("serverGetFavoritesByIds failed", error);
    return { ok: false, items: [], error: "Could not load favorite NFTs." };
  }
}

export async function serverGetUserNFTs(params: {
  userAddress: string;
}): Promise<ServerUserNftListResult> {
  if (
    !params ||
    typeof params !== "object" ||
    Array.isArray(params) ||
    !isValidMinaAddress(params.userAddress)
  ) {
    return { ok: false, items: [], error: "Invalid user address." };
  }
  const ctx = getAlgoliaContext();
  if (!ctx) {
    return { ok: false, items: [], error: "Search service is not configured." };
  }

  const cacheKey = `${ctx.indexName}:${params.userAddress}`;
  const cached = userNftListCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.result;
  }

  try {
    const items: NftInfo[] = [];
    let page = 0;
    let totalPages = 1;
    let totalHits = 0;
    let rateLimitedMidway = false;

    while (page < totalPages && page < MAX_USER_NFT_PAGES) {
      if (page > 0) {
        const pageLimit = await checkRateLimit("api:read");
        if (!pageLimit.allowed) {
          rateLimitedMidway = true;
          break;
        }
      }
      const result = await ctx.client.searchSingleIndex<NftInfo>({
        indexName: ctx.indexName,
        searchParams: {
          query: "",
          hitsPerPage: MAX_ALGOLIA_HITS_PER_PAGE,
          page,
          facetFilters: [
            "status:created",
            "contractType:nft",
            `owner:${params.userAddress}`,
          ],
        },
      });
      if (Array.isArray(result.hits)) {
        items.push(...result.hits);
      }
      totalPages = result.nbPages ?? 1;
      totalHits = result.nbHits ?? items.length;
      page += 1;
    }

    const truncated = rateLimitedMidway || totalPages > MAX_USER_NFT_PAGES;
    const finalResult: ServerUserNftListResult = {
      ok: true,
      items,
      totalHits,
      ...(truncated ? { truncated: true } : {}),
    };
    if (!rateLimitedMidway) {
      setBoundedCache(userNftListCache, cacheKey, finalResult);
    }
    return finalResult;
  } catch (error: unknown) {
    logSearchError("serverGetUserNFTs failed", error);
    return { ok: false, items: [], error: "Could not load user NFTs." };
  }
}

export async function serverGetNFTs(params: {
  query?: string;
  hitsPerPage?: number;
  page?: number;
  issuedByAddress?: string;
  ownedByAddress?: string;
  collectionAddress?: string;
  minPrice?: number;
  maxPrice?: number;
  createdLaterThan?: number;
}): Promise<{
  ok: boolean;
  data?: AlgoliaNFTList;
  truncated?: boolean;
  error?: string;
}> {
  if (!params || typeof params !== "object" || Array.isArray(params)) {
    return { ok: false, error: "Invalid search parameters." };
  }
  if (
    params.collectionAddress !== undefined &&
    !isValidMinaAddress(params.collectionAddress)
  ) {
    return { ok: false, error: "Invalid collection address." };
  }
  if (
    params.ownedByAddress !== undefined &&
    !isValidMinaAddress(params.ownedByAddress)
  ) {
    return { ok: false, error: "Invalid owner address." };
  }
  if (
    params.issuedByAddress !== undefined &&
    !isValidMinaAddress(params.issuedByAddress)
  ) {
    return { ok: false, error: "Invalid creator address." };
  }

  const ctx = getAlgoliaContext();
  if (!ctx) {
    return { ok: false, error: "Search service is not configured." };
  }

  const query =
    typeof params.query === "string"
      ? params.query.trim().slice(0, MAX_QUERY_LENGTH)
      : "";
  const rawHitsPerPage =
    typeof params.hitsPerPage === "number" && Number.isFinite(params.hitsPerPage)
      ? Math.floor(params.hitsPerPage)
      : 20;
  const hitsPerPage = Math.max(
    1,
    Math.min(MAX_ALGOLIA_HITS_PER_PAGE, rawHitsPerPage)
  );
  const rawPage =
    typeof params.page === "number" && Number.isFinite(params.page)
      ? Math.floor(params.page)
      : 0;
  const page = Math.max(0, Math.min(MAX_SEARCH_PAGE, rawPage));

  const numericFilters: string[] = [];
  const hasMinPrice =
    typeof params.minPrice === "number" && Number.isFinite(params.minPrice);
  const hasMaxPrice =
    typeof params.maxPrice === "number" && Number.isFinite(params.maxPrice);

  if (hasMinPrice) {
    numericFilters.push(`price >= ${params.minPrice}`);
  }
  if (hasMaxPrice) {
    // Filtering by maxPrice applies to listed NFTs only (price > 0)
    if (!hasMinPrice || (params.minPrice ?? 0) <= 0) {
      numericFilters.push("price > 0");
    }
    numericFilters.push(`price <= ${params.maxPrice}`);
  }
  if (
    typeof params.createdLaterThan === "number" &&
    Number.isFinite(params.createdLaterThan)
  ) {
    numericFilters.push(`created > ${params.createdLaterThan}`);
  }

  const facetFilters: (string | string[])[] = [
    "status:created",
    "contractType:nft",
  ];
  if (params.collectionAddress) {
    facetFilters.push(`collectionAddress:${params.collectionAddress}`);
  }
  if (params.ownedByAddress) {
    facetFilters.push(`owner:${params.ownedByAddress}`);
  }
  let issuedTruncated = false;
  if (params.issuedByAddress) {
    const createdCollections = await serverGetCollectionList({
      creator: params.issuedByAddress,
    });
    if (!createdCollections.ok) {
      return { ok: false, error: createdCollections.error };
    }
    const colAddresses = createdCollections.collections
      .map((c) => c.collectionAddress)
      .filter((addr): addr is string => isValidMinaAddress(addr));
    if (colAddresses.length === 0) {
      return {
        ok: true,
        data: { hits: [], nbHits: 0, page: 0, nbPages: 0, hitsPerPage },
      };
    }
    issuedTruncated =
      Boolean(createdCollections.truncated) ||
      colAddresses.length > MAX_ISSUED_COLLECTIONS_FILTER;
    facetFilters.push(
      colAddresses
        .slice(0, MAX_ISSUED_COLLECTIONS_FILTER)
        .map((addr) => `collectionAddress:${addr}`)
    );
  }

  try {
    const result = await ctx.client.searchSingleIndex<NftInfo>({
      indexName: ctx.indexName,
      searchParams: {
        query,
        hitsPerPage,
        page,
        facetFilters,
        ...(numericFilters.length > 0 ? { numericFilters } : {}),
      },
    });
    return {
      ok: true,
      ...(issuedTruncated ? { truncated: true } : {}),
      data: {
        hits: result.hits ?? [],
        nbHits: result.nbHits ?? 0,
        page: result.page ?? page,
        nbPages: result.nbPages ?? 0,
        hitsPerPage: result.hitsPerPage ?? hitsPerPage,
      },
    };
  } catch (error: unknown) {
    logSearchError("serverGetNFTs failed", error);
    return { ok: false, error: "Could not load NFTs." };
  }
}
