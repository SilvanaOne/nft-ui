"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";

interface PaginationProps {
  page: number;
  setPage: (page: number) => void;
  totalPages: number;
}

export default function Pagination({
  page,
  setPage,
  totalPages,
}: PaginationProps) {
  const safeTotalPages = Math.max(totalPages, 1);
  const canPrev = page > 1;
  const canNext = totalPages > 1 && page < totalPages;

  const pageNumbers: Array<number | "ellipsis-left" | "ellipsis-right"> = [];
  for (let p = 1; p <= safeTotalPages; p++) {
    if (p === 1 || p === safeTotalPages || (p >= page - 2 && p <= page + 2)) {
      pageNumbers.push(p);
    } else if (p === page - 3 && p > 1) {
      pageNumbers.push("ellipsis-left");
    } else if (p === page + 3 && p < safeTotalPages) {
      pageNumbers.push("ellipsis-right");
    }
  }

  return (
    <nav
      aria-label="Pagination"
      className="flex flex-wrap items-center justify-center gap-2 py-8"
    >
      <button
        type="button"
        onClick={() => setPage(Math.max(1, page - 1))}
        disabled={!canPrev}
        aria-label="Previous page"
        className="flex h-9 w-9 items-center justify-center rounded-full border border-jacarta-100 bg-white text-sm font-semibold text-jacarta-700 transition-colors hover:border-accent hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50 dark:border-jacarta-600 dark:bg-jacarta-700 dark:text-white dark:hover:border-accent-light"
      >
        <ChevronLeft className="h-4 w-4" aria-hidden="true" />
      </button>

      <div className="flex flex-wrap items-center justify-center gap-1">
        {pageNumbers.map((entry) => {
          if (entry === "ellipsis-left" || entry === "ellipsis-right") {
            return (
              <span
                key={entry}
                aria-hidden="true"
                className="px-1.5 text-sm text-jacarta-500 dark:text-jacarta-300"
              >
                &hellip;
              </span>
            );
          }

          const isCurrent = page === entry;
          return (
            <button
              key={entry}
              type="button"
              onClick={() => setPage(entry)}
              aria-current={isCurrent ? "page" : undefined}
              className={`flex h-9 min-w-9 items-center justify-center rounded-lg px-2 text-sm font-semibold tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                isCurrent
                  ? "bg-accent text-white"
                  : "border border-jacarta-100 bg-white text-jacarta-700 hover:border-accent hover:text-accent dark:border-jacarta-600 dark:bg-jacarta-700 dark:text-white dark:hover:border-accent-light"
              }`}
            >
              {entry}
            </button>
          );
        })}
      </div>

      <button
        type="button"
        onClick={() => setPage(Math.min(safeTotalPages, page + 1))}
        disabled={!canNext}
        aria-label="Next page"
        className="flex h-9 w-9 items-center justify-center rounded-full border border-jacarta-100 bg-white text-sm font-semibold text-jacarta-700 transition-colors hover:border-accent hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50 dark:border-jacarta-600 dark:bg-jacarta-700 dark:text-white dark:hover:border-accent-light"
      >
        <ChevronRight className="h-4 w-4" aria-hidden="true" />
      </button>
    </nav>
  );
}
