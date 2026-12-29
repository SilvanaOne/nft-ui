"use client";

import type { NftInfo } from "@silvana-one/api";
import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { toast } from "react-toastify";
import { NftImage } from "@/components/ui/nft-image";
import { explorerAccountUrl } from "@/lib/chain";

export default function Profile({ item }: { item: NftInfo }) {
  const [copied, setCopied] = useState(false);
  const collectionAddr = item.collectionAddress || item.tokenAddress;

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      toast.success("Collection link copied to clipboard");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Could not copy link");
    }
  };

  return (
    <section className="relative bg-light-base pb-12 pt-24 dark:bg-jacarta-800 sm:pt-28">
      <div className="absolute left-1/2 top-0 z-10 flex -translate-x-1/2 -translate-y-1/2 items-center justify-center">
        <figure className="relative">
          <NftImage
            width={138}
            height={138}
            src={item.image}
            alt={item.name || "Collection avatar"}
            label={item.name || "Collection"}
            className="h-[138px] w-[138px] rounded-xl border-[5px] border-white object-cover dark:border-jacarta-600"
          />
        </figure>
      </div>

      <div className="container">
        <div className="text-center">
          <h1 className="mb-2 break-words font-display text-3xl font-medium text-jacarta-700 dark:text-white sm:text-4xl">
            {item.name || "NFT Collection"}
          </h1>

          <div className="mb-6 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-sm">
            <span className="font-semibold text-jacarta-500 dark:text-jacarta-300">
              Collection Address:
            </span>
            <a
              href={`${explorerAccountUrl()}${encodeURIComponent(collectionAddr)}/zk-txs`}
              target="_blank"
              rel="noopener noreferrer"
              className="break-all font-mono text-xs font-semibold text-accent hover:underline dark:text-accent-light sm:text-sm"
            >
              {collectionAddr}
            </a>
          </div>

          {item.description && (
            <p className="mx-auto max-w-xl text-base text-jacarta-600 dark:text-jacarta-200 sm:text-lg">
              {item.description}
            </p>
          )}

          <div className="mt-6 flex items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => void handleCopyLink()}
              className="inline-flex h-9 items-center gap-1.5 rounded-md border border-jacarta-100 bg-white px-3 text-sm font-medium text-jacarta-700 transition-colors hover:border-accent hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:border-jacarta-600 dark:bg-jacarta-700 dark:text-white dark:hover:border-accent-light"
            >
              {copied ? (
                <Check className="h-4 w-4 text-green" aria-hidden="true" />
              ) : (
                <Copy className="h-4 w-4" aria-hidden="true" />
              )}
              <span>{copied ? "Copied" : "Copy link"}</span>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
