"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import {
  type NftImageResolution,
  resolveNftImageSource,
} from "@/lib/validation";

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

function NftImagePlaceholder({
  alt,
  label,
  width,
  fill,
  className,
}: {
  alt: string;
  label?: string;
  width: number;
  fill: boolean;
  className: string;
}) {
  const isDecorative = alt === "";
  const displayLabel = (label || alt || "NFT").trim();
  const isCompact = !fill && width <= 64;
  const compactText = displayLabel.slice(0, 2).toUpperCase();
  const placeholderClass = `flex items-center justify-center overflow-hidden bg-jacarta-100 text-center font-medium text-jacarta-600 dark:bg-jacarta-700 dark:text-jacarta-200 ${
    isCompact ? "p-1 text-xs font-semibold" : "p-4 text-sm"
  } ${className}`;
  const placeholderLabel = (
    <span className={isCompact ? "truncate" : "line-clamp-3 break-words"}>
      {isCompact ? compactText : displayLabel}
    </span>
  );
  if (isDecorative) {
    return (
      <div aria-hidden="true" className={placeholderClass}>
        {placeholderLabel}
      </div>
    );
  }
  return (
    <div
      role="img"
      aria-label={alt || displayLabel}
      className={placeholderClass}
    >
      {placeholderLabel}
    </div>
  );
}

function NftImageMedia({
  resolved,
  alt,
  label,
  width,
  height,
  fill,
  sizes,
  className,
  priority,
}: {
  resolved: Exclude<NftImageResolution, { mode: "placeholder" }>;
  alt: string;
  label?: string;
  width: number;
  height: number;
  fill: boolean;
  sizes: string;
  className: string;
  priority: boolean;
}) {
  const [status, setStatus] = useState<"loading" | "loaded" | "failed">(
    "loading"
  );
  const rawImgRef = useRef<HTMLImageElement | null>(null);

  // Sync raw <img> status on mount when inline data: or cached blob: images decode before hydration attaches onLoad
  useEffect(() => {
    if (resolved.mode !== "unoptimized") return;
    const img = rawImgRef.current;
    if (img?.complete) {
      setStatus(img.naturalWidth > 0 ? "loaded" : "failed");
    }
  }, [resolved.mode]);

  if (status === "failed") {
    return (
      <NftImagePlaceholder
        alt={alt}
        label={label}
        width={width}
        fill={fill}
        className={className}
      />
    );
  }

  const loadingBgClass =
    status === "loaded" ? "" : "bg-jacarta-100 dark:bg-jacarta-700";
  const mergedClass = `${loadingBgClass} ${className}`.trim();

  if (resolved.mode === "unoptimized") {
    return (
      // biome-ignore lint/performance/noImgElement: blob:/data: client previews cannot use next/image optimization
      <img
        ref={rawImgRef}
        src={resolved.url}
        alt={alt}
        width={fill ? undefined : width}
        height={fill ? undefined : height}
        onLoad={(e) => {
          if (e.currentTarget.naturalWidth > 0) {
            setStatus("loaded");
          }
        }}
        onError={() => setStatus("failed")}
        className={mergedClass}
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
        onLoad={(e) => {
          if (e.currentTarget.naturalWidth > 0) {
            setStatus("loaded");
          }
        }}
        onError={() => setStatus("failed")}
        className={mergedClass}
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
      onLoad={(e) => {
        if (e.currentTarget.naturalWidth > 0) {
          setStatus("loaded");
        }
      }}
      onError={() => setStatus("failed")}
      className={mergedClass}
    />
  );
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
  const resolved = resolveNftImageSource(src, { allowLocalPreview });

  if (resolved.mode === "placeholder") {
    return (
      <NftImagePlaceholder
        alt={alt}
        label={label}
        width={width}
        fill={fill}
        className={className}
      />
    );
  }

  return (
    <NftImageMedia
      key={`${resolved.mode}:${resolved.url}`}
      resolved={resolved}
      alt={alt}
      label={label}
      width={width}
      height={height}
      fill={fill}
      sizes={sizes}
      className={className}
      priority={priority}
    />
  );
}
