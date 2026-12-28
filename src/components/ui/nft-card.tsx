"use client";

import type { NftInfo } from "@silvana-one/api";
import Link from "next/link";
import Highlight from "@/components/home/Highlight";
import { FavoriteButton } from "@/components/ui/favorite-button";
import { NftImage } from "@/components/ui/nft-image";

export interface NftCardProps {
  item: NftInfo;
  searchQuery?: string;
}

export function NftCard({ item, searchQuery = "" }: NftCardProps) {
  const nftHref = `/nft/${item.collectionAddress}/${item.tokenAddress}`;
  const collectionHref = `/collection/${item.collectionAddress}`;
  const hasPrice = typeof item.price === "number" && item.price > 0;

  return (
    <article>
      <div className="flex h-full flex-col rounded-2.5xl border border-jacarta-100 bg-white p-4 transition-colors hover:border-accent/50 dark:border-jacarta-600 dark:bg-jacarta-800 dark:hover:border-accent-light/60">
        <figure className="relative aspect-square w-full overflow-hidden rounded-[0.625rem]">
          <Link
            href={nftHref}
            className="block h-full w-full rounded-[0.625rem] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
          >
            <NftImage
              src={item.image}
              alt={item.name || "NFT artwork"}
              label={item.name}
              fill
              sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw"
              className="h-full w-full object-cover"
            />
          </Link>
          <div className="absolute right-2.5 top-2.5">
            <FavoriteButton
              collectionAddress={item.collectionAddress}
              nftAddress={item.tokenAddress}
              nftName={item.name}
            />
          </div>
        </figure>

        <div className="mt-4 flex items-baseline justify-between gap-2">
          <Link
            href={nftHref}
            className="min-w-0 truncate font-display text-base text-jacarta-700 hover:text-accent dark:text-white dark:hover:text-accent-light"
          >
            <Highlight text={item.name || "Unnamed NFT"} query={searchQuery} />
          </Link>
          {hasPrice && (
            <span className="shrink-0 text-sm font-semibold tabular-nums text-jacarta-700 dark:text-jacarta-100">
              {item.price} MINA
            </span>
          )}
        </div>

        <div className="mt-1.5 flex items-center justify-between gap-2 text-sm">
          <Link
            href={collectionHref}
            className="min-w-0 truncate text-jacarta-500 hover:text-accent dark:text-jacarta-300 dark:hover:text-accent-light"
          >
            Collection:{" "}
            <Highlight
              text={item.collectionName || item.collectionAddress}
              query={searchQuery}
            />
          </Link>
          {hasPrice && (
            <Link
              href={`${nftHref}?action=buy`}
              className="shrink-0 font-display text-sm font-semibold text-accent hover:underline dark:text-accent-light"
            >
              Buy
            </Link>
          )}
        </div>
      </div>
    </article>
  );
}
