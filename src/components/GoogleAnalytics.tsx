"use client";

import Script from "next/script";
import { isValidGoogleAnalyticsId } from "@/lib/validation";

interface GoogleAnalyticsProps {
  GA_MEASUREMENT_ID?: string;
}

export default function GoogleAnalytics({
  GA_MEASUREMENT_ID,
}: GoogleAnalyticsProps) {
  const id = GA_MEASUREMENT_ID?.trim();
  if (!id || !isValidGoogleAnalyticsId(id)) {
    return null;
  }

  return (
    <>
      <Script
        strategy="afterInteractive"
        src={`https://www.googletagmanager.com/gtag/js?id=${id}`}
      />
      <Script
        id="google-analytics"
        strategy="afterInteractive"
        // biome-ignore lint/security/noDangerouslySetInnerHtml: GA measurement ID is validated by strict allowlist regex before interpolation
        dangerouslySetInnerHTML={{
          __html: `window.dataLayer = window.dataLayer || [];function gtag(){dataLayer.push(arguments);}gtag('js', new Date());gtag('config', '${id}');`,
        }}
      />
    </>
  );
}
