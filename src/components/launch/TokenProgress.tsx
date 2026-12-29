"use client";

import { Download, RefreshCw, RotateCcw, Trash2 } from "lucide-react";
import Image from "next/image";
import { useState } from "react";
import { triggerTextDownload } from "@/components/launch/KeyBackupDialog";
import { TimeLine, type TimeLineProps } from "@/components/timeline/TimeLine";
import { Button } from "@/components/ui/button";
import type { LaunchBackupArtifacts } from "@/context/launch";
import { extractPositiveDraftId } from "@/lib/cms";
import type { SourceDraftRef } from "@/lib/token";
import { TokenPreview, type TokenPreviewProps } from "./TokenPreview";

export interface TokenProgressProps extends TimeLineProps, TokenPreviewProps {
  caption: string;
  backupArtifacts?: LaunchBackupArtifacts;
  hasSigned?: boolean;
  isCompleted?: boolean;
  canRetryFresh?: boolean;
  canRetrySameSignedTx?: boolean;
  waitingJobId?: string | null;
  isActionBusy?: boolean;
  sourceDraft?: SourceDraftRef;
  draftDeleted?: boolean;
  draftDeleteDismissed?: boolean;
  deletingDraft?: boolean;
  draftDeleteError?: string;
  onDeleteDraft?: () => void;
  onDismissDeleteDraft?: () => void;
  onRetrySameSignedTx?: () => void;
  onCheckJobAgain?: () => void;
  onTryAgainFresh?: () => void;
  onCreateAnother?: () => void;
  onDismissWaiting?: () => void;
}

export function TokenProgress({
  mintType,
  collectionAddress,
  tokenAddress,
  items,
  image,
  imageFile,
  name,
  symbol,
  caption,
  backupArtifacts,
  hasSigned = false,
  isCompleted = false,
  canRetryFresh = false,
  canRetrySameSignedTx = false,
  waitingJobId = null,
  isActionBusy = false,
  sourceDraft,
  draftDeleted = false,
  draftDeleteDismissed = false,
  deletingDraft = false,
  draftDeleteError,
  onDeleteDraft,
  onDismissDeleteDraft,
  onRetrySameSignedTx,
  onCheckJobAgain,
  onTryAgainFresh,
  onCreateAnother,
  onDismissWaiting,
}: TokenProgressProps) {
  const [confirmDismissWaiting, setConfirmDismissWaiting] = useState(false);
  const canDismissUnresolved = Boolean(
    onDismissWaiting &&
      !isCompleted &&
      !canRetryFresh &&
      !canRetrySameSignedTx &&
      !isActionBusy &&
      (waitingJobId || hasSigned)
  );
  return (
    <section className="relative py-24">
      <picture className="pointer-events-none absolute inset-0 -z-10 dark:hidden">
        <Image
          width={1920}
          height={789}
          src="/img/gradient_light.jpg"
          priority
          alt=""
          className="h-full w-full object-cover"
        />
      </picture>
      <div className="container px-4 sm:px-6">
        <h1 className="py-10 text-center font-display text-3xl font-medium text-jacarta-700 dark:text-white sm:py-14 sm:text-4xl">
          {caption}
        </h1>

        <div className="lg:flex lg:items-start">
          <div className="mb-10 basis-8/12 lg:mb-0 lg:pr-10">
            <TimeLine items={items} headingLevel="h2" />

            {/* Recovery, backup re-download, and completion controls */}
            <div className="mt-6 flex flex-wrap items-center gap-3">
              {backupArtifacts?.encryptedKeysJson &&
                backupArtifacts.keysFileName && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      if (
                        backupArtifacts.encryptedKeysJson &&
                        backupArtifacts.keysFileName
                      ) {
                        triggerTextDownload(
                          backupArtifacts.keysFileName,
                          backupArtifacts.encryptedKeysJson
                        );
                      }
                    }}
                  >
                    <Download className="h-4 w-4" aria-hidden="true" />
                    Download encrypted keys again
                  </Button>
                )}

              {backupArtifacts?.privateMetadata &&
                backupArtifacts.metadataFileName && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      if (
                        backupArtifacts.privateMetadata &&
                        backupArtifacts.metadataFileName
                      ) {
                        triggerTextDownload(
                          backupArtifacts.metadataFileName,
                          backupArtifacts.privateMetadata
                        );
                      }
                    }}
                  >
                    <Download className="h-4 w-4" aria-hidden="true" />
                    Download metadata JSON
                  </Button>
                )}

              {canRetrySameSignedTx && onRetrySameSignedTx && (
                <Button
                  variant="primary"
                  size="sm"
                  disabled={isActionBusy}
                  onClick={onRetrySameSignedTx}
                >
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  Retry submitting the same signed transaction
                </Button>
              )}

              {waitingJobId && onCheckJobAgain && (
                <Button
                  variant="primary"
                  size="sm"
                  disabled={isActionBusy}
                  onClick={() => {
                    setConfirmDismissWaiting(false);
                    onCheckJobAgain();
                  }}
                >
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  Check again
                </Button>
              )}

              {canDismissUnresolved && !confirmDismissWaiting && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setConfirmDismissWaiting(true)}
                >
                  Dismiss after checking Minascan
                </Button>
              )}

              {canRetryFresh && onTryAgainFresh && (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={onTryAgainFresh}
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  Try again
                </Button>
              )}

              {isCompleted && onCreateAnother && (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={onCreateAnother}
                >
                  Create another
                </Button>
              )}
            </div>

            {isCompleted &&
              mintType === "nft" &&
              sourceDraft &&
              extractPositiveDraftId(sourceDraft.cmsId) !== undefined &&
              draftDeleted && (
                <div
                  role="status"
                  className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs font-medium text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"
                >
                  Saved draft &ldquo;{sourceDraft.nftName || name}&rdquo; has
                  been deleted from the server.
                </div>
              )}

            {isCompleted &&
              mintType === "nft" &&
              sourceDraft &&
              extractPositiveDraftId(sourceDraft.cmsId) !== undefined &&
              !draftDeleted &&
              !draftDeleteDismissed &&
              onDeleteDraft && (
                <div className="mt-4 space-y-3 rounded-xl border border-jacarta-200 bg-white p-4 text-sm text-jacarta-700 dark:border-jacarta-600 dark:bg-jacarta-800 dark:text-jacarta-100">
                  <p className="font-medium">
                    Your NFT is minted. Do you want to delete the saved draft
                    &ldquo;{sourceDraft.nftName || name}&rdquo;?
                  </p>
                  <p className="text-xs text-jacarta-500 dark:text-jacarta-300">
                    Saved drafts stay in your collection list (including any
                    private traits) until you remove them. Deleting asks Auro
                    Wallet for one signature.
                  </p>
                  {draftDeleteError && (
                    <p
                      role="alert"
                      className="text-xs font-medium text-red-700 dark:text-red-300"
                    >
                      {draftDeleteError}
                    </p>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="destructive"
                      size="sm"
                      disabled={deletingDraft}
                      onClick={onDeleteDraft}
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                      {deletingDraft
                        ? "Deleting saved draft..."
                        : "Delete saved draft"}
                    </Button>
                    {onDismissDeleteDraft && (
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={deletingDraft}
                        onClick={onDismissDeleteDraft}
                      >
                        Keep draft
                      </Button>
                    )}
                  </div>
                </div>
              )}

            {confirmDismissWaiting && canDismissUnresolved && (
              <div
                role="alert"
                className="mt-4 space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100"
              >
                <p className="font-medium">
                  Only dismiss this screen after you have checked your account
                  on Minascan and confirmed the previous transaction did not go
                  through, otherwise starting a new launch could pay twice.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setConfirmDismissWaiting(false)}
                  >
                    Keep checking this launch
                  </Button>
                  <Button
                    variant="destructive"
                    size="sm"
                    onClick={() => {
                      setConfirmDismissWaiting(false);
                      onDismissWaiting?.();
                    }}
                  >
                    I checked Minascan — start over
                  </Button>
                </div>
              </div>
            )}
          </div>

          <aside className="mt-8 basis-4/12 lg:mt-0 lg:pl-5">
            <TokenPreview
              mintType={mintType}
              collectionAddress={collectionAddress}
              tokenAddress={tokenAddress}
              image={image}
              imageFile={imageFile}
              name={name}
              symbol={symbol}
              isCompleted={isCompleted}
            />
          </aside>
        </div>
      </div>
    </section>
  );
}
