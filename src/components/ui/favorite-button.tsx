"use client";

import { Heart } from "lucide-react";
import { useEffect, useState } from "react";
import {
  buildFavoriteId,
  readFavoriteIds,
  subscribeFavorites,
  toggleFavoriteId,
} from "@/lib/favorites";

export interface FavoriteButtonProps {
  collectionAddress: string;
  nftAddress: string;
  nftName?: string;
  className?: string;
}

export function FavoriteButton({
  collectionAddress,
  nftAddress,
  nftName,
  className = "",
}: FavoriteButtonProps) {
  const id = buildFavoriteId(collectionAddress, nftAddress);
  const [isFavorite, setIsFavorite] = useState(false);

  useEffect(() => {
    const sync = () => {
      setIsFavorite(readFavoriteIds().includes(id));
    };
    sync();
    return subscribeFavorites(sync);
  }, [id]);

  const handleToggle = () => {
    const result = toggleFavoriteId(collectionAddress, nftAddress);
    setIsFavorite(result.isFavorite);
  };

  const label = isFavorite
    ? `Remove ${nftName || "NFT"} from favorites`
    : `Add ${nftName || "NFT"} to favorites`;

  return (
    <button
      type="button"
      onClick={handleToggle}
      aria-pressed={isFavorite}
      aria-label={label}
      className={`inline-flex h-9 w-9 items-center justify-center rounded-md border border-jacarta-100 bg-white text-jacarta-600 transition-colors hover:border-accent hover:text-red focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:border-jacarta-600 dark:bg-jacarta-700 dark:text-jacarta-200 dark:hover:text-red ${className}`}
    >
      <Heart
        aria-hidden="true"
        className={`h-4 w-4 ${isFavorite ? "fill-red text-red" : "fill-none"}`}
      />
    </button>
  );
}
