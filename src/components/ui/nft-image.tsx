"use client";

import Image from "next/image";
import { useState } from "react";
import { resolveNftImageSource } from "@/lib/validation";

export interface NftImageProps {
  src?: string | null;
  alt: string;
  label?: string;
  width?: number;
  height?: number;
  fill?: boolean;
  sizes?: string;
  className?: string;
  priority?: boolean;
  allowLocalPreview?: boolean;
}

export function NftImage({
  src,
  alt,
  label,
  width = 400,
  height = 400,
  fill = false,
  sizes = "(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw",
  className = "",
  priority = false,
  allowLocalPreview = false,
}: NftImageProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const currentSrc = src ?? null;
  const failed = failedSrc !== null && failedSrc === currentSrc;

  const resolved = resolveNftImageSource(src, { allowLocalPreview });

  if (failed || resolved.mode === "placeholder") {
    const displayLabel = (label || alt || "NFT").trim();
    const isCompact = !fill && width <= 64;
    const compactText = displayLabel.slice(0, 2).toUpperCase();
    return (
      <div
        role="img"
        aria-label={alt || displayLabel}
        className={`flex items-center justify-center overflow-hidden bg-jacarta-100 text-center font-medium text-jacarta-600 dark:bg-jacarta-700 dark:text-jacarta-200 ${
          isCompact ? "p-1 text-xs font-semibold" : "p-4 text-sm"
        } ${className}`}
      >
        <span className={isCompact ? "truncate" : "line-clamp-3 break-words"}>
          {isCompact ? compactText : displayLabel}
        </span>
      </div>
    );
  }

  if (resolved.mode === "unoptimized") {
    return (
      // biome-ignore lint/performance/noImgElement: blob:/data: client previews cannot use next/image optimization
      <img
        src={resolved.url}
        alt={alt}
        width={fill ? undefined : width}
        height={fill ? undefined : height}
        onError={() => setFailedSrc(currentSrc)}
        className={className}
      />
    );
  }

  if (fill) {
    return (
      <Image
        src={resolved.url}
        alt={alt}
        fill
        sizes={sizes}
        priority={priority}
        onError={() => setFailedSrc(currentSrc)}
        className={className}
      />
    );
  }

  return (
    <Image
      src={resolved.url}
      alt={alt}
      width={width}
      height={height}
      sizes={sizes}
      priority={priority}
      onError={() => setFailedSrc(currentSrc)}
      className={className}
    />
  );
}
