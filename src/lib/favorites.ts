"use client";

import { getChain } from "./chain";
import { isValidFavoriteObjectId } from "./validation";

const FAVORITES_EVENT = "minanft:favorites-changed";

function getStorageKey(): string {
  return `minanft:favorites:${getChain()}`;
}

export function buildFavoriteId(
  collectionAddress: string,
  nftAddress: string
): string {
  return `${collectionAddress}.${nftAddress}`;
}

export function readFavoriteIds(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(getStorageKey());
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const valid: string[] = [];
    for (const item of parsed) {
      if (isValidFavoriteObjectId(item) && !seen.has(item)) {
        seen.add(item);
        valid.push(item);
      }
    }
    return valid;
  } catch {
    return [];
  }
}

export function writeFavoriteIds(ids: string[]): string[] {
  const unique = Array.from(
    new Set(ids.filter((id) => isValidFavoriteObjectId(id)))
  );
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(getStorageKey(), JSON.stringify(unique));
      window.dispatchEvent(new CustomEvent(FAVORITES_EVENT));
    } catch {
      // Ignore storage quota or private-mode errors
    }
  }
  return unique;
}

export function toggleFavoriteId(
  collectionAddress: string,
  nftAddress: string
): { isFavorite: boolean; ids: string[] } {
  const id = buildFavoriteId(collectionAddress, nftAddress);
  if (!isValidFavoriteObjectId(id)) {
    return { isFavorite: false, ids: readFavoriteIds() };
  }
  const current = readFavoriteIds();
  const exists = current.includes(id);
  const next = exists ? current.filter((item) => item !== id) : [...current, id];
  const saved = writeFavoriteIds(next);
  return { isFavorite: !exists, ids: saved };
}

export function subscribeFavorites(listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === getStorageKey()) {
      listener();
    }
  };
  window.addEventListener(FAVORITES_EVENT, listener);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(FAVORITES_EVENT, listener);
    window.removeEventListener("storage", onStorage);
  };
}
