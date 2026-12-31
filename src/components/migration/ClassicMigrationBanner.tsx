"use client";

import { AlertCircle, CheckCircle2, Mail, Sparkles, X } from "lucide-react";
import type React from "react";
import { useContext, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { AddressContext } from "@/context/address";
import {
  CLASSIC_MIGRATION_SUBTITLE,
  CLASSIC_MIGRATION_SUCCESS_TITLE,
  CLASSIC_MIGRATION_SUPPORT_EMAIL,
  CLASSIC_MIGRATION_TITLE,
  type ClassicMigrationContactsNormalized,
  classicMigrationSupportMailto,
  dismissedStorageKey,
  formatClassicCollectionsLabel,
  formatClassicCollectionsSummary,
  isDismissalActive,
  sentStorageKey,
  validateClassicMigrationContacts,
} from "@/lib/classic-migration";
import { shortenString } from "@/lib/short";
import { isValidMinaAddress } from "@/lib/validation";
import { signClassicMigrationRequest } from "@/lib/wallet";

const collectionsCache = new Map<string, string[]>();
const inFlightLookups = new Map<string, Promise<string[]>>();

async function lookupClassicCollections(address: string): Promise<string[]> {
  const cached = collectionsCache.get(address);
  if (cached) return cached;

  const existing = inFlightLookups.get(address);
  if (existing !== undefined) return existing;

  const promise = fetch("/api/classic-creator", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ address }),
  })
    .then(async (res) => {
      if (!res.ok) return [];
      const data = (await res.json().catch(() => undefined)) as
        | { success?: boolean; collections?: unknown }
        | undefined;
      if (!data?.success || !Array.isArray(data.collections)) return [];
      const list = data.collections.filter(
        (item): item is string => typeof item === "string" && item.length > 0
      );
      collectionsCache.set(address, list);
      return list;
    })
    .catch(() => [])
    .finally(() => {
      inFlightLookups.delete(address);
    });

  inFlightLookups.set(address, promise);
  return promise;
}

function readLocalFlag(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeLocalFlag(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage failures (private browsing / quota)
  }
}

export default function ClassicMigrationBanner() {
  const { address } = useContext(AddressContext);

  // Both belong to one wallet: after a change of the wallet they do not apply
  const [found, setFound] = useState<
    { address: string; collections: string[] } | undefined
  >(undefined);
  const [hiddenFor, setHiddenFor] = useState<string | undefined>(undefined);
  const collections =
    found !== undefined && found.address === address ? found.collections : [];

  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogAddress, setDialogAddress] = useState<string | undefined>(
    undefined
  );

  const [email, setEmail] = useState("");
  const [discord, setDiscord] = useState("");
  const [telegram, setTelegram] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | undefined>(undefined);
  const [sentSummary, setSentSummary] = useState<
    | {
        contacts: ClassicMigrationContactsNormalized;
        collections: string[];
      }
    | undefined
  >(undefined);

  // Close the dialog immediately if the connected wallet changes or disconnects (B7)
  useEffect(() => {
    if (dialogOpen && address !== dialogAddress) {
      setDialogOpen(false);
      setDialogAddress(undefined);
      setErrorMsg(undefined);
      setSubmitting(false);
    }
  }, [address, dialogOpen, dialogAddress]);

  // The contact data was typed for the wallet before
  // biome-ignore lint/correctness/useExhaustiveDependencies: it must run when the wallet changes
  useEffect(() => {
    setEmail("");
    setDiscord("");
    setTelegram("");
    setSentSummary(undefined);
  }, [address]);

  // Fetch collections once per connected wallet (never via Server Action)
  useEffect(() => {
    if (!address || !isValidMinaAddress(address)) return;

    const alreadySent = readLocalFlag(sentStorageKey(address)) === "1";
    const dismissed = isDismissalActive(
      readLocalFlag(dismissedStorageKey(address))
    );
    if (alreadySent || dismissed) return;

    let cancelled = false;

    void lookupClassicCollections(address).then((list) => {
      if (cancelled) return;
      setFound({ address, collections: list });
    });

    return () => {
      cancelled = true;
    };
  }, [address]);

  const showBar =
    Boolean(address) && collections.length > 0 && hiddenFor !== address;

  const handleDismiss = () => {
    if (address) {
      writeLocalFlag(dismissedStorageKey(address), String(Date.now()));
    }
    setHiddenFor(address);
  };

  const handleOpenDialog = () => {
    if (!address) return;
    setDialogAddress(address);
    setErrorMsg(undefined);
    setSentSummary(undefined);
    setDialogOpen(true);
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!address || address !== dialogAddress) {
      setDialogOpen(false);
      return;
    }

    const checked = validateClassicMigrationContacts({
      email,
      discord,
      telegram,
    });
    if (!checked.ok) {
      setErrorMsg(checked.error);
      return;
    }

    setSubmitting(true);
    setErrorMsg(undefined);

    const signed = await signClassicMigrationRequest({
      creatorAddress: address,
      contacts: checked.contacts,
    });
    if (!signed.success) {
      setSubmitting(false);
      setErrorMsg(signed.error);
      return;
    }

    try {
      const res = await fetch("/api/classic-migration", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ signature: signed.signature }),
      });
      const data = (await res.json().catch(() => undefined)) as
        | { success?: boolean; error?: string }
        | undefined;

      if (!res.ok || !data?.success) {
        setSubmitting(false);
        setErrorMsg(
          data?.error ||
            `Could not send the request. Please write to ${CLASSIC_MIGRATION_SUPPORT_EMAIL}.`
        );
        return;
      }

      // Hide bottom bar for this wallet after successful request; footer link stays (B7)
      writeLocalFlag(sentStorageKey(address), "1");
      setHiddenFor(address);
      setSubmitting(false);
      setSentSummary({
        contacts: checked.contacts,
        collections: [...collections],
      });
    } catch {
      setSubmitting(false);
      setErrorMsg(
        `Could not send the request. Please write to ${CLASSIC_MIGRATION_SUPPORT_EMAIL}.`
      );
    }
  };

  const mailtoHref = classicMigrationSupportMailto(collections);
  const canSubmit =
    !submitting &&
    Boolean(email.trim() || discord.trim() || telegram.trim());

  return (
    <>
      {showBar && (
        <>
          {/* Spacer below the footer so the entire footer can scroll above the fixed bottom bar */}
          <div aria-hidden="true" className="h-44 sm:h-28" />
          <aside
            aria-label={CLASSIC_MIGRATION_TITLE}
            data-testid="classic-migration-bar"
            className="fixed inset-x-0 bottom-0 z-30 border-t border-accent/30 bg-white/95 shadow-2xl backdrop-blur dark:border-accent-light/30 dark:bg-jacarta-800/95"
          >
            <div className="mx-auto flex max-w-[1440px] flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-10">
              <div className="flex min-w-0 items-start gap-3">
                <span
                  aria-hidden="true"
                  className="mt-0.5 hidden h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent/10 text-accent dark:bg-accent/20 dark:text-accent-light sm:inline-flex"
                >
                  <Sparkles className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <p className="font-display text-sm font-bold text-jacarta-700 dark:text-white sm:text-base">
                    {CLASSIC_MIGRATION_TITLE}
                  </p>
                  <p className="mt-0.5 text-xs font-medium text-accent dark:text-accent-light">
                    {formatClassicCollectionsSummary(collections)}
                  </p>
                  <p className="mt-0.5 text-xs text-jacarta-500 dark:text-jacarta-200 sm:text-sm">
                    {CLASSIC_MIGRATION_SUBTITLE}
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2 self-end sm:self-center">
                <Button
                  type="button"
                  size="sm"
                  onClick={handleOpenDialog}
                  data-testid="classic-migration-open-btn"
                >
                  Send migration request
                </Button>
                <button
                  type="button"
                  onClick={handleDismiss}
                  aria-label="Close migration banner"
                  data-testid="classic-migration-close-btn"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full text-jacarta-500 transition-colors hover:bg-jacarta-100 hover:text-jacarta-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:text-jacarta-200 dark:hover:bg-jacarta-700 dark:hover:text-white"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          </aside>
        </>
      )}

      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          setDialogOpen(open);
          if (!open) {
            setDialogAddress(undefined);
            setErrorMsg(undefined);
            setSubmitting(false);
          }
        }}
      >
        <DialogContent data-testid="classic-migration-dialog">
          <DialogHeader>
            <DialogTitle>{CLASSIC_MIGRATION_TITLE}</DialogTitle>
            <DialogDescription>{CLASSIC_MIGRATION_SUBTITLE}</DialogDescription>
          </DialogHeader>

          {sentSummary ? (
            <div className="space-y-4" data-testid="classic-migration-success">
              <div className="flex items-start gap-3 rounded-lg border border-green/30 bg-green/10 p-4 text-jacarta-700 dark:text-white">
                <CheckCircle2
                  className="mt-0.5 h-5 w-5 shrink-0 text-green"
                  aria-hidden="true"
                />
                <div className="space-y-1 text-sm">
                  <p className="font-semibold">
                    {CLASSIC_MIGRATION_SUCCESS_TITLE}
                  </p>
                </div>
              </div>

              <div className="space-y-2 rounded-lg border border-jacarta-100 bg-jacarta-50/70 p-4 text-sm dark:border-jacarta-600 dark:bg-jacarta-900/60">
                <div>
                  <span className="font-medium text-jacarta-500 dark:text-jacarta-300">
                    {formatClassicCollectionsLabel(sentSummary.collections)}:{" "}
                  </span>
                  <span className="font-semibold text-jacarta-700 dark:text-white">
                    {sentSummary.collections.join(", ")}
                  </span>
                </div>
                {sentSummary.contacts.email && (
                  <div>
                    <span className="font-medium text-jacarta-500 dark:text-jacarta-300">
                      E-mail:{" "}
                    </span>
                    <span className="break-all text-jacarta-700 dark:text-white">
                      {sentSummary.contacts.email}
                    </span>
                  </div>
                )}
                {sentSummary.contacts.discord && (
                  <div>
                    <span className="font-medium text-jacarta-500 dark:text-jacarta-300">
                      Discord:{" "}
                    </span>
                    <span className="break-all text-jacarta-700 dark:text-white">
                      {sentSummary.contacts.discord}
                    </span>
                  </div>
                )}
                {sentSummary.contacts.telegram && (
                  <div>
                    <span className="font-medium text-jacarta-500 dark:text-jacarta-300">
                      Telegram:{" "}
                    </span>
                    <span className="break-all text-jacarta-700 dark:text-white">
                      {sentSummary.contacts.telegram}
                    </span>
                  </div>
                )}
              </div>

              <DialogFooter>
                <Button
                  type="button"
                  onClick={() => setDialogOpen(false)}
                >
                  Close
                </Button>
              </DialogFooter>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-2 rounded-lg border border-jacarta-100 bg-jacarta-50/70 p-3.5 text-sm dark:border-jacarta-600 dark:bg-jacarta-900/60">
                <div className="flex flex-wrap items-center justify-between gap-1 text-xs text-jacarta-500 dark:text-jacarta-300">
                  <span>Connected creator wallet</span>
                  {dialogAddress && (
                    <span
                      className="font-mono text-jacarta-700 dark:text-white"
                      title={dialogAddress}
                    >
                      {shortenString(dialogAddress, 18)}
                    </span>
                  )}
                </div>
                <div>
                  <p className="text-xs font-medium text-jacarta-500 dark:text-jacarta-300">
                    {formatClassicCollectionsLabel(collections)}
                  </p>
                  <ul className="mt-1 flex flex-wrap gap-1.5">
                    {collections.map((name) => (
                      <li
                        key={name}
                        className="rounded-full bg-accent/10 px-2.5 py-0.5 text-xs font-semibold text-accent dark:bg-accent/20 dark:text-accent-light"
                      >
                        {name}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              <p className="text-xs text-jacarta-500 dark:text-jacarta-300">
                Fill in at least one field below. Your wallet will ask you to
                sign a message proving ownership of this creator address.
              </p>

              <div className="space-y-3">
                <div>
                  <label
                    htmlFor="classic-migration-email"
                    className="mb-1 block text-xs font-semibold text-jacarta-700 dark:text-white"
                  >
                    E-mail
                  </label>
                  <input
                    id="classic-migration-email"
                    name="email"
                    type="email"
                    autoComplete="email"
                    maxLength={254}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@example.com"
                    className="w-full rounded-lg border border-jacarta-100 bg-white px-3 py-2 text-sm text-jacarta-700 placeholder:text-jacarta-400 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30 dark:border-jacarta-600 dark:bg-jacarta-900 dark:text-white dark:placeholder:text-jacarta-400"
                  />
                </div>

                <div>
                  <label
                    htmlFor="classic-migration-discord"
                    className="mb-1 block text-xs font-semibold text-jacarta-700 dark:text-white"
                  >
                    Discord
                  </label>
                  <input
                    id="classic-migration-discord"
                    name="discord"
                    type="text"
                    maxLength={100}
                    value={discord}
                    onChange={(e) => setDiscord(e.target.value)}
                    placeholder="username"
                    className="w-full rounded-lg border border-jacarta-100 bg-white px-3 py-2 text-sm text-jacarta-700 placeholder:text-jacarta-400 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30 dark:border-jacarta-600 dark:bg-jacarta-900 dark:text-white dark:placeholder:text-jacarta-400"
                  />
                </div>

                <div>
                  <label
                    htmlFor="classic-migration-telegram"
                    className="mb-1 block text-xs font-semibold text-jacarta-700 dark:text-white"
                  >
                    Telegram
                  </label>
                  <input
                    id="classic-migration-telegram"
                    name="telegram"
                    type="text"
                    maxLength={100}
                    value={telegram}
                    onChange={(e) => setTelegram(e.target.value)}
                    placeholder="@username"
                    className="w-full rounded-lg border border-jacarta-100 bg-white px-3 py-2 text-sm text-jacarta-700 placeholder:text-jacarta-400 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30 dark:border-jacarta-600 dark:bg-jacarta-900 dark:text-white dark:placeholder:text-jacarta-400"
                  />
                </div>
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  data-testid="classic-migration-error"
                  className="flex items-start gap-2.5 rounded-lg border border-red/30 bg-red/10 p-3 text-xs text-jacarta-700 dark:text-white"
                >
                  <AlertCircle
                    className="mt-0.5 h-4 w-4 shrink-0 text-red"
                    aria-hidden="true"
                  />
                  <div className="space-y-1">
                    <p className="font-medium">{errorMsg}</p>
                    <p>
                      Unable to sign (for example on Ledger)? Write directly to{" "}
                      <a
                        href={mailtoHref}
                        className="font-semibold text-accent underline dark:text-accent-light"
                      >
                        {CLASSIC_MIGRATION_SUPPORT_EMAIL}
                      </a>
                      .
                    </p>
                  </div>
                </div>
              )}

              <div className="flex items-center gap-1.5 text-xs text-jacarta-500 dark:text-jacarta-300">
                <Mail className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>
                  Or write to{" "}
                  <a
                    href={mailtoHref}
                    className="font-semibold text-accent hover:underline dark:text-accent-light"
                  >
                    {CLASSIC_MIGRATION_SUPPORT_EMAIL}
                  </a>
                </span>
              </div>

              <DialogFooter>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setDialogOpen(false)}
                  disabled={submitting}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={!canSubmit}
                  data-testid="classic-migration-submit-btn"
                >
                  {submitting ? "Sending..." : "Send migration request"}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
