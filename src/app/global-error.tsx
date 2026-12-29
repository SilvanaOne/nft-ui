"use client";

import { useEffect } from "react";
import { log } from "@/lib/log";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    const onCreate =
      typeof window !== "undefined" &&
      (window.location.pathname === "/create" ||
        window.location.pathname.startsWith("/create/"));
    log.error("global_error_boundary", {
      code: error?.digest ?? "GLOBAL_ERROR",
      message: onCreate
        ? "Unexpected global error on /create"
        : error?.message || "Unexpected global error",
    });
  }, [error]);
  return (
    <html lang="en">
      <body className="flex min-h-screen flex-col items-center justify-center bg-white px-6 text-center text-jacarta-700 dark:bg-jacarta-900 dark:text-white">
        <main id="main-content" className="max-w-md">
          <h1 className="font-display text-3xl font-semibold">
            Something went wrong
          </h1>
          <p className="mt-3 text-sm text-jacarta-500 dark:text-jacarta-300">
            An unexpected error prevented the application from loading.
          </p>
          <button
            type="button"
            onClick={reset}
            className="mt-6 rounded-full bg-accent px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-accent-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 dark:focus-visible:ring-offset-jacarta-900"
          >
            Reload page
          </button>
        </main>
      </body>
    </html>
  );
}
