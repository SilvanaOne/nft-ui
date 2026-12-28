"use client";

import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { usePathname } from "next/navigation";
import Script from "next/script";
import type React from "react";
import { ToastContainer } from "react-toastify";
import GoogleAnalytics from "@/components/GoogleAnalytics";
import TokenHeader from "@/components/headers/TokenHeader";
import { AddressProvider } from "@/context/address";
import { TokenDetailsProvider } from "@/context/details";
import { LaunchTokenProvider } from "@/context/launch";
import { SearchProvider } from "@/context/search";
import { ThemeProvider, useTheme } from "@/context/theme";
import { TransactionStoreProvider } from "@/context/tx-provider";

const ROUTES_WITH_SEARCH = new Set(["/", "/explore"]);

interface AppShellProps {
  children: React.ReactNode;
  gaMeasurementId?: string;
}

function AppShell({ children, gaMeasurementId }: AppShellProps) {
  const pathname = usePathname();
  const { theme } = useTheme();
  const showSearch = pathname ? ROUTES_WITH_SEARCH.has(pathname) : false;
  // Exclude third-party support/analytics scripts on /create where private keys & encryption passwords are handled
  const isSensitiveKeyRoute = Boolean(pathname?.startsWith("/create"));

  return (
    <>
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-accent focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white focus:outline-none focus:ring-2 focus:ring-accent focus:ring-offset-2 dark:focus:ring-offset-jacarta-900"
      >
        Skip to main content
      </a>
      <TokenHeader showSearch={showSearch} />
      {children}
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
          <Script
            id="ze-snippet"
            src="https://static.zdassets.com/ekr/snippet.js?key=4ea5acb7-4afc-49af-9820-e1576d7580ee"
            crossOrigin="anonymous"
            strategy="afterInteractive"
            data-cfasync="false"
            referrerPolicy="origin"
          />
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
          <LaunchTokenProvider>
            <TokenDetailsProvider>
              <TransactionStoreProvider>
                <AppShell gaMeasurementId={gaMeasurementId}>
                  {children}
                </AppShell>
              </TransactionStoreProvider>
            </TokenDetailsProvider>
          </LaunchTokenProvider>
        </AddressProvider>
      </SearchProvider>
    </ThemeProvider>
  );
}
