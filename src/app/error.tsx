"use client";

import { useEffect } from "react";
import { isCreatePath } from "@/components/Providers";
import { Button } from "@/components/ui/button";
import { log } from "@/lib/log";

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    const onCreate =
      typeof window !== "undefined" && isCreatePath(window.location.pathname);
    log.error("app_error_boundary", {
      code: error?.digest ?? "RENDER_ERROR",
      message: onCreate
        ? "Unexpected error on /create"
        : error?.message || "Unexpected application error",
    });
  }, [error]);

  return (
    <main
      id="main-content"
      className="container flex min-h-[60vh] flex-col items-center justify-center py-28 text-center"
    >
      <h1 className="font-display text-3xl font-semibold text-jacarta-700 dark:text-white sm:text-4xl">
        Something went wrong
      </h1>
      <p className="mt-3 max-w-md text-sm text-jacarta-500 dark:text-jacarta-300">
        An unexpected error occurred while rendering this page. You can try
        loading it again or return to the home page.
      </p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        <Button variant="primary" onClick={reset}>
          Try again
        </Button>
        <a
          href="/"
          className="inline-flex h-10 items-center justify-center rounded-full border border-jacarta-100 bg-white px-5 text-sm font-semibold text-jacarta-700 transition-colors hover:border-accent hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 dark:border-jacarta-600 dark:bg-jacarta-800 dark:text-white dark:hover:border-accent-light dark:focus-visible:ring-offset-jacarta-900"
        >
          Back to Home
        </a>
      </div>
    </main>
  );
}
