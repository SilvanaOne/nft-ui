"use server";

import type { CollectionInfo, NftInfo } from "@silvana-one/api";
import {
  type AlgoliaNFTList,
  serverGetCollection,
  serverGetCollectionHolders,
  serverGetCollectionLeaderBoard,
  serverGetCollectionList,
  serverGetFavoritesByIds,
  serverGetNFT,
  serverGetNFTs,
  serverGetUserNFTs,
  serverGetUsersLeaderBoard,
} from "./server/algolia";
import { checkRateLimit } from "./server/rate-limit";

export type { AlgoliaNFTList };

export async function algoliaGetCollectionList(
  params: { creator?: string } = {}
): Promise<{
  ok: boolean;
  collections: CollectionInfo[];
  truncated?: boolean;
  error?: string;
}> {
  const limit = await checkRateLimit("api:read");
  if (!limit.allowed) {
    return {
      ok: false,
      collections: [],
      error: "Too many requests. Please wait a moment and try again.",
    };
  }
  return serverGetCollectionList(params);
}

export async function algoliaGetCollectionLeaderBoard(): Promise<{
  ok: boolean;
  items: { collectionAddress: string; minted: number }[];
  error?: string;
}> {
  const limit = await checkRateLimit("api:read");
  if (!limit.allowed) {
    return {
      ok: false,
      items: [],
      error: "Too many requests. Please wait a moment and try again.",
    };
  }
  return serverGetCollectionLeaderBoard();
}

export async function algoliaGetCollectionHolders(params: {
  collectionAddress: string;
}): Promise<{
  ok: boolean;
  holders: { ownerAddress: string; numberOfNFTs: number }[];
  error?: string;
}> {
  const limit = await checkRateLimit("api:read");
  if (!limit.allowed) {
    return {
      ok: false,
      holders: [],
      error: "Too many requests. Please wait a moment and try again.",
    };
  }
  return serverGetCollectionHolders(params);
}

export async function algoliaGetUsersLeaderBoard(): Promise<{
  ok: boolean;
  items: { userAddress: string; owned: number }[];
  error?: string;
}> {
  const limit = await checkRateLimit("api:read");
  if (!limit.allowed) {
    return {
      ok: false,
      items: [],
      error: "Too many requests. Please wait a moment and try again.",
    };
  }
  return serverGetUsersLeaderBoard();
}

export async function algoliaGetCollection(params: {
  collectionAddress: string;
}): Promise<CollectionInfo | undefined> {
  const limit = await checkRateLimit("api:read");
  if (!limit.allowed) return undefined;
  const res = await serverGetCollection(params);
  return res.ok ? res.collection : undefined;
}

export async function algoliaGetNFT(params: {
  collectionAddress: string;
  tokenAddress: string;
}): Promise<NftInfo | undefined> {
  const limit = await checkRateLimit("api:read");
  if (!limit.allowed) return undefined;
  const res = await serverGetNFT(params);
  return res.ok ? res.nft : undefined;
}

export async function algoliaGetFavoritesByIds(params: {
  ids: string[];
}): Promise<{ ok: boolean; items: NftInfo[]; error?: string }> {
  const limit = await checkRateLimit("api:read");
  if (!limit.allowed) {
    return {
      ok: false,
      items: [],
      error: "Too many requests. Please wait a moment and try again.",
    };
  }
  return serverGetFavoritesByIds(params);
}

export async function algoliaGetUserNFTs(params: {
  userAddress: string;
}): Promise<{
  ok: boolean;
  items: NftInfo[];
  truncated?: boolean;
  totalHits?: number;
  error?: string;
}> {
  const limit = await checkRateLimit("api:read");
  if (!limit.allowed) {
    return {
      ok: false,
      items: [],
      error: "Too many requests. Please wait a moment and try again.",
    };
  }
  return serverGetUserNFTs(params);
}

export async function algoliaGetNFTs(params: {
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
  const limit = await checkRateLimit("api:read");
  if (!limit.allowed) {
    return {
      ok: false,
      error: "Too many requests. Please wait a moment and try again.",
    };
  }
  return serverGetNFTs(params);
}
