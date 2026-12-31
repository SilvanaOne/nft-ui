"use client";

import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { usePathname } from "next/navigation";
import type React from "react";
import { useEffect } from "react";
import { ToastContainer } from "react-toastify";
import GoogleAnalytics from "@/components/GoogleAnalytics";
import TokenHeader from "@/components/headers/TokenHeader";
import ClassicMigrationBanner from "@/components/migration/ClassicMigrationBanner";
import { AddressProvider } from "@/context/address";
import { TokenDetailsProvider } from "@/context/details";
import { SearchProvider } from "@/context/search";
import { ThemeProvider, useTheme } from "@/context/theme";
import { TransactionStoreProvider } from "@/context/tx-provider";

const ROUTES_WITH_SEARCH = new Set(["/", "/explore"]);
const CREATE_RELOAD_GUARD_KEY = "minanft:create-script-reload:v1";

let outsideScriptsLoadedInDocument = false;

export function isCreatePath(pathname: string | null | undefined): boolean {
  return pathname === "/create" || Boolean(pathname?.startsWith("/create/"));
}

function hasOutsideScriptsInDom(): boolean {
  if (typeof window === "undefined") return false;
  const win = window as Window & {
    va?: unknown;
    si?: unknown;
  };
  if (typeof win.va !== "undefined" || typeof win.si !== "undefined") {
    return true;
  }
  return Boolean(
    document.querySelector(
      'script[src*="googletagmanager.com"], script#google-analytics, script[src*="/_vercel/insights"], script[src*="/_vercel/speed-insights"], script[src*="vercel-scripts.com"]'
    )
  );
}

function reloadCreateOnce(): void {
  try {
    const prev = window.sessionStorage.getItem(CREATE_RELOAD_GUARD_KEY);
    if (prev === "1") {
      return;
    }
    window.sessionStorage.setItem(CREATE_RELOAD_GUARD_KEY, "1");
  } catch {
    // Ignore storage failures and proceed with reload
  }
  window.location.reload();
}

interface AppShellProps {
  children: React.ReactNode;
  gaMeasurementId?: string;
}

function AppShell({ children, gaMeasurementId }: AppShellProps) {
  const pathname = usePathname();
  const { theme } = useTheme();
  const showSearch = pathname ? ROUTES_WITH_SEARCH.has(pathname) : false;
  // Exclude third-party analytics scripts on /create where private keys & encryption passwords are handled
  const isSensitiveKeyRoute = isCreatePath(pathname);
  // Only suppress render synchronously based on in-document SPA navigation flag to prevent SSR/CSR hydration mismatch
  const isTaintedCreate = isSensitiveKeyRoute && outsideScriptsLoadedInDocument;

  useEffect(() => {
    if (!isSensitiveKeyRoute) {
      outsideScriptsLoadedInDocument = true;
      try {
        window.sessionStorage.removeItem(CREATE_RELOAD_GUARD_KEY);
      } catch {
        // Ignore storage failures
      }
      return;
    }
    if (outsideScriptsLoadedInDocument || hasOutsideScriptsInDom()) {
      reloadCreateOnce();
    } else {
      try {
        window.sessionStorage.removeItem(CREATE_RELOAD_GUARD_KEY);
      } catch {
        // Ignore storage failures
      }
    }
  }, [isSensitiveKeyRoute]);

  useEffect(() => {
    const handlePageShow = () => {
      if (
        isCreatePath(window.location.pathname) &&
        (outsideScriptsLoadedInDocument || hasOutsideScriptsInDom())
      ) {
        reloadCreateOnce();
      }
    };
    window.addEventListener("pageshow", handlePageShow);
    return () => {
      window.removeEventListener("pageshow", handlePageShow);
    };
  }, []);

  return (
    <>
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-accent focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white focus:outline-none focus:ring-2 focus:ring-accent focus:ring-offset-2 dark:focus:ring-offset-jacarta-900"
      >
        Skip to main content
      </a>
      <TokenHeader showSearch={showSearch} />
      {isTaintedCreate ? (
        <main id="main-content" className="min-h-screen" />
      ) : (
        children
      )}
      {!isSensitiveKeyRoute && <ClassicMigrationBanner />}
      <ToastContainer
        position="top-center"
        autoClose={5000}
        hideProgressBar={false}
        newestOnTop
        closeOnClick
        rtl={false}
        pauseOnFocusLoss
        draggable
        pauseOnHover
        theme={theme}
        toastClassName="bg-white dark:bg-jacarta-800 text-jacarta-700 dark:text-white font-body rounded-lg border border-jacarta-100 dark:border-jacarta-600"
        className="font-body"
        progressClassName="bg-accent"
      />
      {!isSensitiveKeyRoute && (
        <>
          <GoogleAnalytics GA_MEASUREMENT_ID={gaMeasurementId} />
          <Analytics />
          <SpeedInsights />
        </>
      )}
    </>
  );
}

export function Providers({
  children,
  gaMeasurementId,
}: {
  children: React.ReactNode;
  gaMeasurementId?: string;
}) {
  return (
    <ThemeProvider>
      <SearchProvider>
        <AddressProvider>
          <TokenDetailsProvider>
            <TransactionStoreProvider>
              <AppShell gaMeasurementId={gaMeasurementId}>{children}</AppShell>
            </TransactionStoreProvider>
          </TokenDetailsProvider>
        </AddressProvider>
      </SearchProvider>
    </ThemeProvider>
  );
}
