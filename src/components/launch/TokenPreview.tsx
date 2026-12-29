"use client";

import { useEffect, useState } from "react";
import { NftImage } from "@/components/ui/nft-image";
import { isValidMinaAddress } from "@/lib/validation";

export interface TokenPreviewProps {
  mintType: "collection" | "nft";
  collectionAddress?: string;
  tokenAddress?: string;
  image?: string;
  imageFile?: File;
  name: string;
  symbol: string;
  isCompleted?: boolean;
}

export function TokenPreview({
  mintType,
  collectionAddress,
  tokenAddress,
  image,
  imageFile,
  name,
  symbol,
  isCompleted = false,
}: TokenPreviewProps) {
  const [filePreviewUrl, setFilePreviewUrl] = useState<string | undefined>(
    undefined
  );

  // Derive local blob preview from File until uploaded IPFS image URL is available
  useEffect(() => {
    if (image || !imageFile) {
      setFilePreviewUrl(undefined);
      return;
    }
    const objectUrl = URL.createObjectURL(imageFile);
    setFilePreviewUrl(objectUrl);
    return () => {
      URL.revokeObjectURL(objectUrl);
    };
  }, [image, imageFile]);

  const previewSrc = image || filePreviewUrl || "/img/minanft.png";

  const href = !isCompleted
    ? null
    : mintType === "collection" && isValidMinaAddress(collectionAddress)
      ? `/collection/${collectionAddress}`
      : mintType === "nft" &&
          isValidMinaAddress(collectionAddress) &&
          isValidMinaAddress(tokenAddress)
        ? `/nft/${collectionAddress}/${tokenAddress}`
        : null;

  const media = (
    <div className="relative aspect-square w-full overflow-hidden rounded-[0.625rem]">
      <NftImage
        src={previewSrc}
        alt={name || "NFT preview"}
        label={name || symbol}
        fill
        sizes="(max-width: 1024px) 100vw, 320px"
        allowLocalPreview
        className="h-full w-full object-cover"
      />
    </div>
  );

  return (
    <div className="mx-auto max-w-xs">
      <article>
        <div className="block rounded-2.5xl border border-jacarta-100 bg-white p-4 dark:border-jacarta-600 dark:bg-jacarta-800">
          <figure>
            {href ? (
              <a href={href} className="block">
                {media}
              </a>
            ) : (
              media
            )}
          </figure>

          <div className="mt-4 flex items-baseline justify-between gap-2 text-sm">
            {href ? (
              <a
                href={href}
                className="min-w-0 truncate font-display text-base text-jacarta-700 hover:text-accent dark:text-white dark:hover:text-accent-light"
              >
                {name}
              </a>
            ) : (
              <span className="min-w-0 truncate font-display text-base text-jacarta-700 dark:text-white">
                {name}
              </span>
            )}
            <span className="shrink-0 text-jacarta-600 dark:text-jacarta-200">
              {symbol}
            </span>
          </div>
          {href && (
            <div className="mt-3">
              <a
                href={href}
                className="text-sm font-semibold text-accent hover:underline dark:text-accent-light"
              >
                View {mintType === "collection" ? "collection" : "NFT"} page
              </a>
            </div>
          )}
        </div>
      </article>
    </div>
  );
}
