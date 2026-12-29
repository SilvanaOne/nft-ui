"use client";

import type { TransactionData } from "@silvana-one/api";
import { useMemo, useState } from "react";
import { explorerTransactionUrl } from "@/lib/chain";
import { shortenString } from "@/lib/short";

interface TransactionsProps {
  transactions: TransactionData[];
}

const ACTIVITY_FILTERS = [
  { id: "launch", label: "Launch" },
  { id: "mint", label: "Mint" },
  { id: "transfer", label: "Transfer" },
  { id: "approve", label: "Approve" },
  { id: "buy", label: "Buy" },
  { id: "sell", label: "Sell" },
] as const;

function timeAgo(unixTime: number): string {
  const now = Date.now();
  const diffSeconds = Math.floor((now - unixTime) / 1000);
  if (diffSeconds < 0) return "just now";

  const intervals: readonly [string, number][] = [
    ["year", 31_536_000],
    ["month", 2_592_000],
    ["week", 604_800],
    ["day", 86_400],
    ["hour", 3_600],
    ["minute", 60],
    ["second", 1],
  ];

  for (const [name, seconds] of intervals) {
    const value = Math.floor(diffSeconds / seconds);
    if (value >= 1) {
      return `${value} ${name}${value > 1 ? "s" : ""} ago`;
    }
  }
  return "just now";
}

function statusBadgeClass(status: string | undefined): string {
  switch (status?.trim().toLowerCase()) {
    case "applied":
    case "confirmed":
      return "text-green-700 dark:text-green-400";
    case "pending":
    case "started":
      return "text-amber-700 dark:text-amber-300";
    case "failed":
    case "rejected":
      return "text-red-700 dark:text-red-300";
    default:
      return "text-jacarta-500 dark:text-jacarta-300";
  }
}

export function Transactions({ transactions }: TransactionsProps) {
  const [filterAction, setFilterAction] = useState<string | undefined>(
    undefined
  );

  const filteredItems = useMemo(() => {
    if (!filterAction) return transactions;
    const needle = filterAction.toLowerCase();
    return transactions.filter((elm) =>
      (elm.memo ?? "").toLowerCase().includes(needle)
    );
  }, [filterAction, transactions]);

  return (
    <div className="space-y-3">
      <fieldset className="flex flex-wrap gap-2 rounded-t-xl border border-jacarta-100 bg-light-base p-4 dark:border-jacarta-600 dark:bg-jacarta-800">
        <legend className="sr-only">Filter activity by event type</legend>
        <button
          type="button"
          aria-pressed={!filterAction}
          onClick={() => setFilterAction(undefined)}
          className={`inline-flex items-center rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
            !filterAction
              ? "border-accent bg-accent text-white"
              : "border-jacarta-100 bg-white text-jacarta-700 hover:border-accent hover:text-accent dark:border-jacarta-600 dark:bg-jacarta-700 dark:text-white dark:hover:border-accent-light"
          }`}
        >
          All
        </button>

        {ACTIVITY_FILTERS.map((elm) => {
          const active = filterAction === elm.id;
          return (
            <button
              key={elm.id}
              type="button"
              aria-pressed={active}
              onClick={() => setFilterAction(active ? undefined : elm.id)}
              className={`inline-flex items-center rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                active
                  ? "border-accent bg-accent text-white"
                  : "border-jacarta-100 bg-white text-jacarta-700 hover:border-accent hover:text-accent dark:border-jacarta-600 dark:bg-jacarta-700 dark:text-white dark:hover:border-accent-light"
              }`}
            >
              {elm.label}
            </button>
          );
        })}
      </fieldset>

      {filteredItems.length === 0 ? (
        <div className="rounded-xl border border-jacarta-100 bg-white p-8 text-center text-sm text-jacarta-500 dark:border-jacarta-600 dark:bg-jacarta-800 dark:text-jacarta-300">
          No matching transactions found.
        </div>
      ) : (
        <div className="scrollbar-custom max-h-96 w-full overflow-x-auto overflow-y-auto rounded-b-xl border border-jacarta-100 bg-white text-sm dark:border-jacarta-600 dark:bg-jacarta-800 dark:text-white">
          <table className="w-full border-collapse text-left">
            <thead className="sticky top-0 bg-light-base dark:bg-jacarta-700">
              <tr>
                <th
                  scope="col"
                  className="px-4 py-3 font-display font-semibold text-jacarta-700 dark:text-jacarta-100"
                >
                  Event
                </th>
                <th
                  scope="col"
                  className="px-4 py-3 font-display font-semibold text-jacarta-700 dark:text-jacarta-100"
                >
                  Status
                </th>
                <th
                  scope="col"
                  className="px-4 py-3 font-display font-semibold text-jacarta-700 dark:text-jacarta-100"
                >
                  Hash
                </th>
                <th
                  scope="col"
                  className="px-4 py-3 font-display font-semibold text-jacarta-700 dark:text-jacarta-100"
                >
                  Date
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-jacarta-100 dark:divide-jacarta-600">
              {filteredItems.map((elm) => (
                <tr key={`${elm.hash}-${elm.timestamp}`}>
                  <td className="px-4 py-3.5 text-jacarta-700 dark:text-white">
                    {elm.memo || "Transaction"}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3.5">
                    <span
                      className={`text-xs font-semibold ${statusBadgeClass(elm.status)}`}
                    >
                      {elm.status}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3.5">
                    <a
                      href={`${explorerTransactionUrl()}${encodeURIComponent(elm.hash)}`}
                      className="font-mono text-xs text-accent hover:underline dark:text-accent-light"
                      target="_blank"
                      rel="noopener noreferrer"
                      title={elm.hash}
                    >
                      {shortenString(elm.hash, 18)}
                    </a>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3.5 tabular-nums text-jacarta-500 dark:text-jacarta-300">
                    {timeAgo(elm.timestamp)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
