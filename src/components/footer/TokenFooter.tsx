"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { getChain, getSiteName } from "@/lib/chain";
import Socials from "./Socials";

const otherChain = getChain() === "mina:mainnet" ? "Devnet" : "Mainnet";
const otherChainUrl =
  otherChain === "Devnet" ? "https://devnet.minanft.io" : "https://minanft.io";

const rawGitCommit = process.env.NEXT_PUBLIC_GIT_COMMIT?.trim();
const gitCommit =
  rawGitCommit && /^[0-9a-f]{7,40}$/i.test(rawGitCommit)
    ? rawGitCommit.slice(0, 7)
    : undefined;

export default function TokenFooter() {
  const pathname = usePathname();
  const isCreateRoute =
    pathname === "/create" || Boolean(pathname?.startsWith("/create/"));

  return (
    <footer className="page-footer border-t border-jacarta-100 bg-white dark:border-jacarta-700 dark:bg-jacarta-900">
      <div className="container">
        <div className="grid grid-cols-1 gap-x-8 gap-y-8 pb-6 pt-12 md:grid-cols-12">
          <div className="md:col-span-6">
            {isCreateRoute ? (
              <a href="/" className="mb-5 inline-flex items-center gap-3">
                <Image
                  width={32}
                  height={32}
                  src="/img/minanft.png"
                  alt="MinaNFT logo"
                  className="h-8 w-8"
                />
                <span className="font-display text-lg font-bold text-jacarta-700 dark:text-white">
                  {getSiteName()}
                </span>
              </a>
            ) : (
              <Link href="/" className="mb-5 inline-flex items-center gap-3">
                <Image
                  width={32}
                  height={32}
                  src="/img/minanft.png"
                  alt="MinaNFT logo"
                  className="h-8 w-8"
                />
                <span className="font-display text-lg font-bold text-jacarta-700 dark:text-white">
                  {getSiteName()}
                </span>
              </Link>
            )}

            <div className="flex items-center gap-5">
              <Socials />
            </div>
          </div>

          <div className="md:col-span-5 md:col-start-8">
            <p className="text-sm leading-relaxed text-jacarta-500 dark:text-jacarta-200">
              Launch collections, buy and sell NFTs on Mina.
              <br />
              Powered by{" "}
              <a
                className="font-bold text-accent hover:underline dark:text-accent-light"
                target="_blank"
                rel="noopener noreferrer"
                href="https://minaprotocol.com"
              >
                Mina Protocol
              </a>{" "}
              and{" "}
              <a
                className="font-bold text-accent hover:underline dark:text-accent-light"
                target="_blank"
                rel="noopener noreferrer"
                href="https://minanft.io"
              >
                MinaNFT
              </a>
              .
            </p>
          </div>
        </div>

        <div className="flex flex-col items-center justify-between gap-3 border-t border-jacarta-100 py-6 text-sm text-jacarta-500 dark:border-jacarta-700 dark:text-jacarta-300 sm:flex-row">
          <span>
            &copy; 2026 {getSiteName()} by{" "}
            <a
              href="https://minanft.io"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-accent dark:hover:text-accent-light"
            >
              MinaNFT
            </a>
            {gitCommit && (
              <span className="ml-2 font-mono text-xs text-jacarta-500 dark:text-jacarta-300">
                ({gitCommit})
              </span>
            )}
          </span>
          <ul className="flex flex-wrap items-center gap-4">
            <li>
              <a
                href={otherChainUrl}
                className="hover:text-accent dark:hover:text-accent-light"
              >
                {otherChain}
              </a>
            </li>
            <li>
              <a
                href="https://classic.minanft.io"
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-accent dark:hover:text-accent-light"
              >
                Classic MinaNFT
              </a>
            </li>
            <li>
              <a
                href="mailto:support@minanft.io?subject=Classic%20MinaNFT%20collection%20migration"
                className="hover:text-accent dark:hover:text-accent-light"
              >
                Created a classic collection? Contact us
              </a>
            </li>
            <li>
              {isCreateRoute ? (
                <a
                  href="/terms"
                  className="hover:text-accent dark:hover:text-accent-light"
                >
                  Terms of Service
                </a>
              ) : (
                <Link
                  href="/terms"
                  className="hover:text-accent dark:hover:text-accent-light"
                >
                  Terms of Service
                </Link>
              )}
            </li>
            <li>
              {isCreateRoute ? (
                <a
                  href="/privacy"
                  className="hover:text-accent dark:hover:text-accent-light"
                >
                  Privacy Policy
                </a>
              ) : (
                <Link
                  href="/privacy"
                  className="hover:text-accent dark:hover:text-accent-light"
                >
                  Privacy Policy
                </Link>
              )}
            </li>
          </ul>
        </div>
      </div>
    </footer>
  );
}
