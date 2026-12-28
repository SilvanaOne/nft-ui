"use client";

import type { CollectionInfo } from "@silvana-one/api";
import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { type FormEvent, useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { NftImage } from "@/components/ui/nft-image";

export interface SidebarProps {
  collections: CollectionInfo[];
  collectionsTruncated?: boolean;
  selectedCollection: string | undefined;
  onSale: boolean;
  newNFT: boolean;
  minPrice: number | undefined;
  maxPrice: number | undefined;
  setSelectedCollection: (collection: string | undefined) => void;
  setOnSale: (onSale: boolean) => void;
  setNewNFT: (newNFT: boolean) => void;
  setPriceRange: (range: { minPrice?: number; maxPrice?: number }) => void;
}

function parseOptionalPrice(raw: string): {
  valid: boolean;
  value?: number;
} {
  const trimmed = raw.trim();
  if (!trimmed) return { valid: true, value: undefined };
  if (!/^\d+(\.\d+)?$/.test(trimmed)) return { valid: false };
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0) return { valid: false };
  return { valid: true, value: parsed };
}

export default function Sidebar({
  collections,
  collectionsTruncated = false,
  selectedCollection,
  onSale,
  newNFT,
  minPrice,
  maxPrice,
  setSelectedCollection,
  setOnSale,
  setNewNFT,
  setPriceRange,
}: SidebarProps) {
  const baseId = useId();
  const [minInput, setMinInput] = useState<string>(
    minPrice !== undefined ? String(minPrice) : ""
  );
  const [maxInput, setMaxInput] = useState<string>(
    maxPrice !== undefined ? String(maxPrice) : ""
  );
  const [priceError, setPriceError] = useState<string | undefined>(undefined);

  useEffect(() => {
    setMinInput(minPrice !== undefined ? String(minPrice) : "");
    setMaxInput(maxPrice !== undefined ? String(maxPrice) : "");
    setPriceError(undefined);
  }, [minPrice, maxPrice]);

  const handleApplyPrice = (e: FormEvent) => {
    e.preventDefault();
    const minParsed = parseOptionalPrice(minInput);
    const maxParsed = parseOptionalPrice(maxInput);
    if (!minParsed.valid || !maxParsed.valid) {
      setPriceError("Enter valid non-negative numbers in MINA.");
      return;
    }
    if (
      minParsed.value !== undefined &&
      maxParsed.value !== undefined &&
      minParsed.value > maxParsed.value
    ) {
      setPriceError("Min price cannot be greater than max price.");
      return;
    }
    setPriceError(undefined);
    setPriceRange({
      minPrice: minParsed.value,
      maxPrice: maxParsed.value,
    });
  };

  const handleClearPrice = () => {
    setMinInput("");
    setMaxInput("");
    setPriceError(undefined);
    setPriceRange({ minPrice: undefined, maxPrice: undefined });
  };

  return (
    <aside
      aria-label="NFT Filters"
      className="mb-10 w-full shrink-0 divide-y divide-jacarta-100 dark:divide-jacarta-600 lg:sticky lg:top-28 lg:mr-10 lg:max-h-[calc(100vh-8rem)] lg:w-64 lg:overflow-y-auto lg:pr-3 scrollbar-custom"
    >
      {/* Collections filter */}
      <Collapsible defaultOpen className="pb-4">
        <h2 className="m-0">
          <CollapsibleTrigger asChild>
            <button
              type="button"
              className="group flex w-full items-center justify-between py-3 text-left font-display text-base text-jacarta-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:text-white"
            >
              <span>Collections</span>
              <ChevronDown
                aria-hidden="true"
                className="h-5 w-5 shrink-0 text-jacarta-500 transition-transform group-data-[state=open]:rotate-180 dark:text-jacarta-200"
              />
            </button>
          </CollapsibleTrigger>
        </h2>
        <CollapsibleContent className="pt-2">
          {collections.length === 0 ? (
            <p className="py-2 text-sm text-jacarta-500 dark:text-jacarta-300">
              No collections found.
            </p>
          ) : (
            <ul className="max-h-72 space-y-3 overflow-y-auto pr-1 scrollbar-custom">
              {collections.map((elm) => {
                const checkboxId = `${baseId}-col-${elm.collectionAddress}`;
                const checked = selectedCollection === elm.collectionAddress;
                return (
                  <li
                    key={elm.collectionAddress}
                    className="flex items-center gap-3"
                  >
                    <input
                      id={checkboxId}
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setSelectedCollection(
                          checked ? undefined : elm.collectionAddress
                        )
                      }
                      aria-label={`Filter by collection ${elm.collectionName}`}
                      className="h-5 w-5 shrink-0 rounded border-jacarta-200 text-accent checked:bg-accent focus:ring-accent/30 focus:ring-offset-0 dark:border-jacarta-500 dark:bg-jacarta-700"
                    />
                    <Link
                      href={`/collection/${elm.collectionAddress}`}
                      className="flex min-w-0 flex-1 items-center gap-2.5 text-sm font-semibold text-jacarta-700 hover:text-accent dark:text-white dark:hover:text-accent-light"
                    >
                      <NftImage
                        src={elm.masterNFT?.image}
                        alt={elm.collectionName}
                        label={elm.collectionName}
                        width={36}
                        height={36}
                        className="h-9 w-9 shrink-0 rounded-2lg object-cover"
                      />
                      <span className="truncate font-display">
                        {elm.collectionName}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
          {collectionsTruncated && (
            <p className="mt-3 text-xs text-jacarta-500 dark:text-jacarta-300">
              Showing first {collections.length} collections. Use search to find
              others.
            </p>
          )}
        </CollapsibleContent>
      </Collapsible>

      {/* Status filter */}
      <Collapsible defaultOpen className="py-4">
        <h2 className="m-0">
          <CollapsibleTrigger asChild>
            <button
              type="button"
              className="group flex w-full items-center justify-between py-3 text-left font-display text-base text-jacarta-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:text-white"
            >
              <span>Status</span>
              <ChevronDown
                aria-hidden="true"
                className="h-5 w-5 shrink-0 text-jacarta-500 transition-transform group-data-[state=open]:rotate-180 dark:text-jacarta-200"
              />
            </button>
          </CollapsibleTrigger>
        </h2>
        <CollapsibleContent className="pt-2">
          <ul className="space-y-3">
            <li>
              <label
                htmlFor={`${baseId}-status-on-sale`}
                className="flex cursor-pointer items-center gap-2.5 text-sm text-jacarta-700 dark:text-white"
              >
                <input
                  id={`${baseId}-status-on-sale`}
                  type="checkbox"
                  checked={onSale}
                  onChange={() => setOnSale(!onSale)}
                  className="h-5 w-5 rounded border-jacarta-200 text-accent checked:bg-accent focus:ring-accent/30 focus:ring-offset-0 dark:border-jacarta-500 dark:bg-jacarta-700"
                />
                <span>On Sale</span>
              </label>
            </li>
            <li>
              <label
                htmlFor={`${baseId}-status-new`}
                className="flex cursor-pointer items-center gap-2.5 text-sm text-jacarta-700 dark:text-white"
              >
                <input
                  id={`${baseId}-status-new`}
                  type="checkbox"
                  checked={newNFT}
                  onChange={() => setNewNFT(!newNFT)}
                  className="h-5 w-5 rounded border-jacarta-200 text-accent checked:bg-accent focus:ring-accent/30 focus:ring-offset-0 dark:border-jacarta-500 dark:bg-jacarta-700"
                />
                <span>New (Last 7 days)</span>
              </label>
            </li>
          </ul>
        </CollapsibleContent>
      </Collapsible>

      {/* Price filter */}
      <Collapsible defaultOpen className="py-4">
        <h2 className="m-0">
          <CollapsibleTrigger asChild>
            <button
              type="button"
              className="group flex w-full items-center justify-between py-3 text-left font-display text-base text-jacarta-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:text-white"
            >
              <span>Price (MINA)</span>
              <ChevronDown
                aria-hidden="true"
                className="h-5 w-5 shrink-0 text-jacarta-500 transition-transform group-data-[state=open]:rotate-180 dark:text-jacarta-200"
              />
            </button>
          </CollapsibleTrigger>
        </h2>
        <CollapsibleContent className="pt-2">
          <form onSubmit={handleApplyPrice} className="space-y-3" noValidate>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor={`${baseId}-min-price`}
                  className="mb-1 block text-xs font-medium text-jacarta-500 dark:text-jacarta-300"
                >
                  Min
                </label>
                <input
                  id={`${baseId}-min-price`}
                  type="text"
                  inputMode="decimal"
                  placeholder="0"
                  value={minInput}
                  onChange={(e) => {
                    setMinInput(e.target.value);
                    if (priceError) setPriceError(undefined);
                  }}
                  aria-invalid={priceError ? true : undefined}
                  aria-describedby={
                    priceError ? `${baseId}-price-error` : undefined
                  }
                  className="w-full rounded-lg border border-jacarta-100 bg-white px-3 py-2 text-sm tabular-nums text-jacarta-700 placeholder:text-jacarta-400 focus:border-accent focus:ring-2 focus:ring-accent/20 dark:border-jacarta-600 dark:bg-jacarta-700 dark:text-white dark:placeholder:text-jacarta-300"
                />
              </div>
              <div>
                <label
                  htmlFor={`${baseId}-max-price`}
                  className="mb-1 block text-xs font-medium text-jacarta-500 dark:text-jacarta-300"
                >
                  Max
                </label>
                <input
                  id={`${baseId}-max-price`}
                  type="text"
                  inputMode="decimal"
                  placeholder="Any"
                  value={maxInput}
                  onChange={(e) => {
                    setMaxInput(e.target.value);
                    if (priceError) setPriceError(undefined);
                  }}
                  aria-invalid={priceError ? true : undefined}
                  aria-describedby={
                    priceError ? `${baseId}-price-error` : undefined
                  }
                  className="w-full rounded-lg border border-jacarta-100 bg-white px-3 py-2 text-sm tabular-nums text-jacarta-700 placeholder:text-jacarta-400 focus:border-accent focus:ring-2 focus:ring-accent/20 dark:border-jacarta-600 dark:bg-jacarta-700 dark:text-white dark:placeholder:text-jacarta-300"
                />
              </div>
            </div>

            {priceError && (
              <p
                id={`${baseId}-price-error`}
                role="alert"
                className="text-xs font-medium text-red-700 dark:text-red-300"
              >
                {priceError}
              </p>
            )}

            <div className="flex gap-2">
              <Button type="submit" variant="primary" className="w-full">
                Apply
              </Button>
              {(minInput ||
                maxInput ||
                minPrice !== undefined ||
                maxPrice !== undefined) && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={handleClearPrice}
                >
                  Clear
                </Button>
              )}
            </div>
          </form>
        </CollapsibleContent>
      </Collapsible>
    </aside>
  );
}
