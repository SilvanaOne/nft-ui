"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useContext } from "react";
import { AddressContext } from "@/context/address";

interface NavProps {
  onNavigate?: () => void;
}

export default function Nav({ onNavigate }: NavProps) {
  const { address } = useContext(AddressContext);
  const pathname = usePathname() || "/";

  const isCreate = pathname === "/create" || pathname.startsWith("/create/");
  const isExplore = pathname === "/" || pathname === "/explore";
  const isMyNfts = Boolean(address && pathname === `/user/${address}`);
  const isLeaderboard = pathname === "/leaderboard";

  const linkClass = (active: boolean) =>
    `flex items-center whitespace-nowrap py-3 font-display text-base transition-colors hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:hover:text-accent-light lg:px-3 xl:px-4 ${
      active
        ? "text-accent dark:text-accent-light"
        : "text-jacarta-700 dark:text-white"
    }`;

  return (
    <>
      <li>
        {/* Full document navigation guarantees third-party analytics scripts are absent on /create */}
        <a
          href="/create"
          onClick={(e) => {
            if (
              pathname === "/create" &&
              !e.metaKey &&
              !e.ctrlKey &&
              !e.shiftKey &&
              !e.altKey
            ) {
              e.preventDefault();
              window.scrollTo({ top: 0, behavior: "smooth" });
            }
            onNavigate?.();
          }}
          aria-current={isCreate ? "page" : undefined}
          className={linkClass(isCreate)}
        >
          Create
        </a>
      </li>

      <li>
        {isCreate ? (
          <a
            href="/"
            onClick={onNavigate}
            aria-current={isExplore ? "page" : undefined}
            className={linkClass(isExplore)}
          >
            Explore
          </a>
        ) : (
          <Link
            href="/"
            onClick={onNavigate}
            aria-current={isExplore ? "page" : undefined}
            className={linkClass(isExplore)}
          >
            Explore
          </Link>
        )}
      </li>

      {address && (
        <li>
          {isCreate ? (
            <a
              href={`/user/${address}`}
              onClick={onNavigate}
              aria-current={isMyNfts ? "page" : undefined}
              className={linkClass(isMyNfts)}
            >
              My NFTs
            </a>
          ) : (
            <Link
              href={`/user/${address}`}
              onClick={onNavigate}
              aria-current={isMyNfts ? "page" : undefined}
              className={linkClass(isMyNfts)}
            >
              My NFTs
            </Link>
          )}
        </li>
      )}

      <li>
        {isCreate ? (
          <a
            href="/leaderboard"
            onClick={onNavigate}
            aria-current={isLeaderboard ? "page" : undefined}
            className={linkClass(isLeaderboard)}
          >
            Leaderboard
          </a>
        ) : (
          <Link
            href="/leaderboard"
            onClick={onNavigate}
            aria-current={isLeaderboard ? "page" : undefined}
            className={linkClass(isLeaderboard)}
          >
            Leaderboard
          </Link>
        )}
      </li>

      <li>
        <a
          href="https://docs.minanft.io"
          target="_blank"
          rel="noopener noreferrer"
          onClick={onNavigate}
          className={linkClass(false)}
        >
          Docs
        </a>
      </li>
    </>
  );
}
