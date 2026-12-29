import "@/public/styles/style.css";
import "react-toastify/dist/ReactToastify.css";

import type { Metadata } from "next";
import type React from "react";
import { Providers } from "@/components/Providers";
import { getChain, getSiteName } from "@/lib/chain";

const siteName = getSiteName();
const siteUrl =
  getChain() === "mina:devnet"
    ? "https://devnet.minanft.io"
    : "https://minanft.io";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: siteName,
    template: `%s | ${siteName}`,
  },
  description:
    "Launch NFT collections, mint, buy, sell, and transfer NFTs on Mina Protocol.",
  openGraph: {
    title: siteName,
    description:
      "Launch NFT collections, mint, buy, sell, and transfer NFTs on Mina Protocol.",
    url: siteUrl,
    siteName,
    type: "website",
  },
};

const THEME_INIT_SCRIPT = `(function(){try{var s=localStorage.getItem("theme");if(s!=="dark"&&s!=="light"){var l=localStorage.getItem("idDarkMode");if(l==="true"||l==="1"){s="dark";localStorage.setItem("theme","dark");localStorage.removeItem("idDarkMode");}else if(l==="false"||l==="0"){s="light";localStorage.setItem("theme","light");localStorage.removeItem("idDarkMode");}}var d=s==="dark"||(s!=="light"&&window.matchMedia("(prefers-color-scheme: dark)").matches);var r=document.documentElement;if(d){r.classList.add("dark");r.style.colorScheme="dark";}else{r.classList.remove("dark");r.style.colorScheme="light";}}catch(e){}})();`;

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script
          // biome-ignore lint/security/noDangerouslySetInnerHtml: static pre-paint theme initialization script with zero user input
          dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }}
        />
      </head>
      <body className="overflow-x-hidden bg-white font-body text-jacarta-500 dark:bg-jacarta-900 dark:text-jacarta-200">
        <Providers
          gaMeasurementId={process.env.NEXT_PUBLIC_GOOGLE_ANALYTICS_ID}
        >
          {children}
        </Providers>
      </body>
    </html>
  );
}
