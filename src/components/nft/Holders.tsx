"use client";

import type { TokenHolder } from "@silvana-one/api";
import Link from "next/link";
import { shortenString } from "@/lib/short";

interface HoldersProps {
  holders: TokenHolder[];
}

export function Holders({ holders }: HoldersProps) {
  const visibleHolders = holders.filter((h) => h.balance > 0);

  if (visibleHolders.length === 0) {
    return (
      <div className="rounded-xl border border-jacarta-100 bg-white p-8 text-center text-sm text-jacarta-500 dark:border-jacarta-600 dark:bg-jacarta-800 dark:text-jacarta-300">
        No NFT holders found yet.
      </div>
    );
  }

  return (
    <div className="scrollbar-custom max-h-96 w-full overflow-x-auto overflow-y-auto rounded-lg border border-jacarta-100 bg-white text-sm dark:border-jacarta-600 dark:bg-jacarta-800 dark:text-white">
      <table className="w-full border-collapse text-left">
        <thead className="sticky top-0 bg-light-base dark:bg-jacarta-700">
          <tr>
            <th
              scope="col"
              className="w-36 px-4 py-3 font-display font-semibold text-jacarta-700 dark:text-jacarta-100"
            >
              NFTs Held
            </th>
            <th
              scope="col"
              className="px-4 py-3 font-display font-semibold text-jacarta-700 dark:text-jacarta-100"
            >
              Owner
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-jacarta-100 dark:divide-jacarta-600">
          {visibleHolders.map((elm) => (
            <tr key={elm.address}>
              <td className="px-4 py-3.5 font-medium tabular-nums text-jacarta-700 dark:text-white">
                {elm.balance}
              </td>
              <td className="px-4 py-3.5">
                <Link
                  href={`/user/${elm.address}`}
                  className="font-mono text-xs text-accent hover:underline dark:text-accent-light sm:text-sm"
                  title={elm.address}
                >
                  <span className="sm:hidden">
                    {shortenString(elm.address, 18)}
                  </span>
                  <span className="hidden break-all sm:inline">
                    {elm.address}
                  </span>
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
