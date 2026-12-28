"use client";

import type { NftInfo } from "@silvana-one/api";
import Link from "next/link";
import { useContext } from "react";
import Highlight from "@/components/home/Highlight";
import { FavoriteButton } from "@/components/ui/favorite-button";
import { NftImage } from "@/components/ui/nft-image";
import { AddressContext } from "@/context/address";

export interface NftCardProps {
  item: NftInfo;
  searchQuery?: string;
}

function formatCardPrice(price: number): string {
  if (price > 0 && price < 0.0001) {
    return "< 0.0001";
  }
  if (price >= 1_000_000) {
    return price.toLocaleString("en-US", {
      notation: "compact",
      maximumFractionDigits: 2,
    });
  }
  return price.toLocaleString("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 4,
  });
}

export function NftCard({ item, searchQuery = "" }: NftCardProps) {
  const { address } = useContext(AddressContext);
  const nftHref = `/nft/${item.collectionAddress}/${item.tokenAddress}`;
  const collectionHref = `/collection/${item.collectionAddress}`;
  const hasPrice =
    typeof item.price === "number" &&
    Number.isFinite(item.price) &&
    item.price > 0;
  const isOwnNft = Boolean(address && item.owner && address === item.owner);

  return (
    <article>
      <div className="flex h-full flex-col overflow-hidden rounded-2.5xl border border-jacarta-100 bg-white p-4 transition-colors hover:border-accent/50 dark:border-jacarta-600 dark:bg-jacarta-800 dark:hover:border-accent-light/60">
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

        <div className="mt-4 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
          <Link
            href={nftHref}
            className="min-w-0 max-w-full flex-1 basis-24 truncate font-display text-base text-jacarta-700 hover:text-accent dark:text-white dark:hover:text-accent-light"
          >
            <Highlight text={item.name || "Unnamed NFT"} query={searchQuery} />
          </Link>
          {hasPrice && typeof item.price === "number" && (
            <span
              title={`${item.price.toLocaleString("en-US", { maximumFractionDigits: 9 })} MINA`}
              className="max-w-full shrink-0 truncate whitespace-nowrap text-sm font-semibold tabular-nums text-jacarta-700 dark:text-jacarta-100"
            >
              {formatCardPrice(item.price)} MINA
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
          {hasPrice && !isOwnNft && (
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
