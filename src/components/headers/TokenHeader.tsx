"use client";

import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Menu, Search, X } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useContext, useEffect, useState } from "react";
import { toast } from "react-toastify";
import { AddressContext } from "@/context/address";
import { SearchContext } from "@/context/search";
import { onAuroProvider } from "@/lib/auro-provider";
import { getChain, getChainId, getSiteName } from "@/lib/chain";
import { shortenString } from "@/lib/short";
import { isValidMinaAddress } from "@/lib/validation";
import { type AuroProvider, connectWallet, getWalletInfo } from "@/lib/wallet";
import Nav from "./component/Nav";
import { ThemeToggle } from "./component/ThemeToggle";

const isDevnet = getChain() === "mina:devnet";

type TokenHeaderProps = {
  showSearch?: boolean;
};

export default function TokenHeader({ showSearch = true }: TokenHeaderProps) {
  const { search, setSearch } = useContext(SearchContext);
  const { address, setAddress } = useContext(AddressContext);
  const pathname = usePathname();
  const [scrolled, setScrolled] = useState(false);
  const [openForPath, setOpenForPath] = useState<string | null>(null);
  const mobileMenuOpen = openForPath === pathname;
  const isCreateRoute =
    pathname === "/create" || Boolean(pathname?.startsWith("/create/"));

  const closeMobileMenu = useCallback(() => {
    setOpenForPath(null);
  }, []);

  // Sticky header backdrop on scroll
  useEffect(() => {
    const handleScroll = () => {
      setScrolled(window.scrollY > 0);
    };
    handleScroll();
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", handleScroll);
    };
  }, []);

  // Close mobile drawer automatically when resizing to desktop breakpoint (>= 1025px)
  useEffect(() => {
    if (!mobileMenuOpen) return;
    const mq = window.matchMedia("(min-width: 1025px)");
    if (mq.matches) {
      closeMobileMenu();
      return;
    }
    const handleChange = (event: MediaQueryListEvent) => {
      if (event.matches) {
        closeMobileMenu();
      }
    };
    mq.addEventListener("change", handleChange);
    return () => {
      mq.removeEventListener("change", handleChange);
    };
  }, [mobileMenuOpen, closeMobileMenu]);

  // Silently read already-connected wallet and react immediately to Auro account/network changes
  useEffect(() => {
    let cancelled = false;
    let syncSeq = 0;
    const expectedChain = getChainId();
    const syncWallet = () => {
      const seq = ++syncSeq;
      void getWalletInfo().then((walletInfo) => {
        if (cancelled || seq !== syncSeq) return;
        setAddress(
          walletInfo.address &&
            isValidMinaAddress(walletInfo.address) &&
            walletInfo.network === expectedChain
            ? walletInfo.address
            : undefined
        );
      });
    };
    const handleAccountsChanged = (accounts: unknown) => {
      if (cancelled) return;
      const seq = ++syncSeq;
      if (Array.isArray(accounts)) {
        const nextAddr =
          typeof accounts[0] === "string" && isValidMinaAddress(accounts[0])
            ? accounts[0]
            : undefined;
        if (!nextAddr) {
          setAddress(undefined);
          return;
        }
        void getWalletInfo().then((walletInfo) => {
          if (cancelled || seq !== syncSeq) return;
          setAddress(
            walletInfo.network === expectedChain ? nextAddr : undefined
          );
        });
        return;
      }
      syncWallet();
    };
    let mina: AuroProvider | undefined;
    const stopWaiting = onAuroProvider((provider) => {
      mina = provider;
      syncWallet();
      mina.on?.("accountsChanged", handleAccountsChanged);
      mina.on?.("chainChanged", syncWallet);
    });
    return () => {
      cancelled = true;
      syncSeq += 1;
      stopWaiting();
      mina?.removeListener?.("accountsChanged", handleAccountsChanged);
      mina?.removeListener?.("chainChanged", syncWallet);
    };
  }, [setAddress]);

  const handleConnect = async () => {
    const wallet = await connectWallet();
    if (wallet.success && wallet.address) {
      setAddress(wallet.address);
    } else if (wallet.error) {
      toast.error(wallet.error);
    }
  };

  return (
    <header
      className={`fixed top-0 z-30 w-full backdrop-blur transition-colors ${
        scrolled
          ? "js-page-header--is-sticky border-b border-jacarta-100/70 dark:border-jacarta-600/70"
          : "bg-white/80 dark:bg-jacarta-900/80"
      }`}
    >
      <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-2 px-3 py-3 sm:gap-3 sm:px-6 lg:gap-4 lg:py-4 xl:px-10">
        {/* Brand + optional Devnet indicator */}
        <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
          {isCreateRoute ? (
            <a
              href="/"
              className="flex min-w-0 items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:gap-2.5"
            >
              <Image
                width={40}
                height={40}
                src="/img/minanft.png"
                alt="MinaNFT logo"
                className="h-8 w-8 shrink-0 sm:h-10 sm:w-10"
                priority
              />
              <span className="truncate font-display text-base font-bold text-jacarta-700 dark:text-white sm:text-xl">
                {getSiteName()}
              </span>
            </a>
          ) : (
            <Link
              href="/"
              className="flex min-w-0 items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:gap-2.5"
            >
              <Image
                width={40}
                height={40}
                src="/img/minanft.png"
                alt="MinaNFT logo"
                className="h-8 w-8 shrink-0 sm:h-10 sm:w-10"
                priority
              />
              <span className="truncate font-display text-base font-bold text-jacarta-700 dark:text-white sm:text-xl">
                {getSiteName()}
              </span>
            </Link>
          )}

          {isDevnet && (
            <span className="inline-flex shrink-0 items-center rounded-full border border-orange-bright/40 bg-orange/20 px-1.5 py-0.5 text-[11px] font-semibold text-jacarta-700 dark:border-orange/40 dark:bg-orange/15 dark:text-orange sm:px-2 sm:text-xs">
              Devnet
            </span>
          )}
        </div>

        {/* Desktop Nav */}
        <nav
          aria-label="Main navigation"
          className="hidden shrink-0 lg:block"
        >
          <ul className="flex items-center">
            <Nav />
          </ul>
        </nav>

        {/* Desktop Search */}
        {showSearch && (
          <search className="relative hidden min-w-[140px] max-w-xs flex-1 lg:block">
            <form onSubmit={(e) => e.preventDefault()}>
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-jacarta-500 dark:text-jacarta-200"
              />
              <input
                type="search"
                aria-label="Search NFTs"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search NFTs..."
                className="w-full rounded-2xl border border-jacarta-100 bg-white py-2.5 pl-10 pr-4 text-sm text-jacarta-700 placeholder:text-jacarta-400 focus:border-accent focus:ring-2 focus:ring-accent/20 dark:border-jacarta-600 dark:bg-white/[.12] dark:text-white dark:placeholder:text-jacarta-200"
              />
            </form>
          </search>
        )}

        {/* Desktop Actions */}
        <div className="hidden shrink-0 items-center gap-3 lg:flex">
          {address ? (
            isCreateRoute ? (
              <a
                href={`/user/${address}`}
                className="rounded-full border border-jacarta-100 bg-white px-4 py-2 font-mono text-xs font-semibold text-jacarta-700 transition-colors hover:border-accent hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:border-jacarta-600 dark:bg-jacarta-800 dark:text-white dark:hover:border-accent-light dark:hover:text-accent-light"
                title={address}
              >
                {shortenString(address, 14)}
              </a>
            ) : (
              <Link
                href={`/user/${address}`}
                className="rounded-full border border-jacarta-100 bg-white px-4 py-2 font-mono text-xs font-semibold text-jacarta-700 transition-colors hover:border-accent hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:border-jacarta-600 dark:bg-jacarta-800 dark:text-white dark:hover:border-accent-light dark:hover:text-accent-light"
                title={address}
              >
                {shortenString(address, 14)}
              </Link>
            )
          ) : (
            <button
              type="button"
              onClick={() => void handleConnect()}
              className="rounded-full bg-accent px-6 py-2.5 text-center text-sm font-semibold text-white transition-colors hover:bg-accent-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 dark:focus-visible:ring-offset-jacarta-900"
            >
              Connect
            </button>
          )}
          <ThemeToggle />
        </div>

        {/* Mobile Actions + Radix Dialog Navigation Drawer */}
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2 lg:hidden">
          {address ? (
            isCreateRoute ? (
              <a
                href={`/user/${address}`}
                className="rounded-full border border-jacarta-100 bg-white px-2 py-1.5 font-mono text-xs font-semibold text-jacarta-700 transition-colors hover:border-accent hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:border-jacarta-600 dark:bg-jacarta-800 dark:text-white dark:hover:border-accent-light dark:hover:text-accent-light"
                title={address}
              >
                <span className="sm:hidden">{shortenString(address, 8)}</span>
                <span className="hidden sm:inline">
                  {shortenString(address, 10)}
                </span>
              </a>
            ) : (
              <Link
                href={`/user/${address}`}
                className="rounded-full border border-jacarta-100 bg-white px-2 py-1.5 font-mono text-xs font-semibold text-jacarta-700 transition-colors hover:border-accent hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:border-jacarta-600 dark:bg-jacarta-800 dark:text-white dark:hover:border-accent-light dark:hover:text-accent-light"
                title={address}
              >
                <span className="sm:hidden">{shortenString(address, 8)}</span>
                <span className="hidden sm:inline">
                  {shortenString(address, 10)}
                </span>
              </Link>
            )
          ) : (
            <button
              type="button"
              onClick={() => void handleConnect()}
              className="rounded-full bg-accent px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-accent-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:px-3.5 sm:py-2"
            >
              Connect
            </button>
          )}

          <ThemeToggle />

          <DialogPrimitive.Root
            open={mobileMenuOpen}
            onOpenChange={(nextOpen) =>
              setOpenForPath(nextOpen ? pathname : null)
            }
          >
            <DialogPrimitive.Trigger asChild>
              <button
                type="button"
                aria-label="Open mobile menu"
                aria-controls={mobileMenuOpen ? "mobile-nav-drawer" : undefined}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-jacarta-100 bg-white text-jacarta-700 transition-colors hover:border-transparent hover:bg-accent hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:border-transparent dark:bg-white/[.15] dark:text-white dark:hover:bg-accent"
              >
                <Menu className="h-4 w-4" aria-hidden="true" />
              </button>
            </DialogPrimitive.Trigger>

            <DialogPrimitive.Portal>
              <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-jacarta-900/60 backdrop-blur-xs lg:hidden" />
              <DialogPrimitive.Content
                id="mobile-nav-drawer"
                aria-describedby={undefined}
                className="fixed inset-0 z-50 flex h-screen w-full flex-col overflow-y-auto bg-white p-6 focus:outline-none dark:bg-jacarta-900 lg:hidden"
              >
                <DialogPrimitive.Title className="sr-only">
                  Mobile navigation
                </DialogPrimitive.Title>

                <div className="flex items-center justify-between">
                  {isCreateRoute ? (
                    <a
                      href="/"
                      onClick={closeMobileMenu}
                      className="flex items-center gap-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    >
                      <Image
                        width={36}
                        height={36}
                        src="/img/minanft.png"
                        alt="MinaNFT logo"
                        className="h-9 w-9"
                      />
                      <span className="font-display text-lg font-bold text-jacarta-700 dark:text-white">
                        {getSiteName()}
                      </span>
                    </a>
                  ) : (
                    <Link
                      href="/"
                      onClick={closeMobileMenu}
                      className="flex items-center gap-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    >
                      <Image
                        width={36}
                        height={36}
                        src="/img/minanft.png"
                        alt="MinaNFT logo"
                        className="h-9 w-9"
                      />
                      <span className="font-display text-lg font-bold text-jacarta-700 dark:text-white">
                        {getSiteName()}
                      </span>
                    </Link>
                  )}

                  <DialogPrimitive.Close asChild>
                    <button
                      type="button"
                      aria-label="Close mobile menu"
                      className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-jacarta-100 bg-white text-jacarta-700 transition-colors hover:border-transparent hover:bg-accent hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:border-transparent dark:bg-white/[.15] dark:text-white dark:hover:bg-accent"
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </DialogPrimitive.Close>
                </div>

                {showSearch && (
                  <search className="relative mt-6">
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        closeMobileMenu();
                      }}
                    >
                      <Search
                        aria-hidden="true"
                        className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-jacarta-500 dark:text-jacarta-200"
                      />
                      <input
                        type="search"
                        aria-label="Search NFTs"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Search NFTs..."
                        className="w-full rounded-2xl border border-jacarta-100 bg-white py-3 pl-10 pr-4 text-sm text-jacarta-700 placeholder:text-jacarta-400 focus:border-accent focus:ring-2 focus:ring-accent/20 dark:border-jacarta-600 dark:bg-white/[.12] dark:text-white dark:placeholder:text-jacarta-200"
                      />
                    </form>
                  </search>
                )}

                <nav aria-label="Mobile navigation links" className="mt-6">
                  <ul className="flex flex-col divide-y divide-jacarta-100 dark:divide-jacarta-700">
                    <Nav onNavigate={closeMobileMenu} />
                  </ul>
                </nav>
              </DialogPrimitive.Content>
            </DialogPrimitive.Portal>
          </DialogPrimitive.Root>
        </div>
      </div>
    </header>
  );
}
