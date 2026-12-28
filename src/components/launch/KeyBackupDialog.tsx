"use client";

import { Download, KeyRound, ShieldAlert } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { getChain } from "@/lib/chain";
import { MIN_PASSWORD_LENGTH, encryptKeysPayload } from "@/lib/crypto-keys";

export interface KeyBackupRequest {
  mintType: "collection" | "nft";
  collectionAddress: string;
  nftAddress?: string;
  privateKeysJson: string;
  keysFileName: string;
}

export interface KeyBackupOutcome {
  proceed: boolean;
  downloaded: boolean;
  encryptedKeysJson?: string;
  keysFileName?: string;
}

export interface KeyBackupDialogProps {
  open: boolean;
  request: KeyBackupRequest | null;
  onResolve: (outcome: KeyBackupOutcome) => void;
}

export function triggerTextDownload(filename: string, content: string): void {
  const blob = new Blob([content], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function KeyBackupDialog({
  open,
  request,
  onResolve,
}: KeyBackupDialogProps) {
  const passwordId = useId();
  const confirmId = useId();
  const skipCheckboxId = useId();

  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | undefined>(undefined);
  const [isEncrypting, setIsEncrypting] = useState(false);
  const [encryptedJson, setEncryptedJson] = useState<string | undefined>(
    undefined
  );
  const [downloaded, setDownloaded] = useState(false);
  const [showSkipOption, setShowSkipOption] = useState(false);
  const [skipAcknowledged, setSkipAcknowledged] = useState(false);
  const [confirmCancelAfterDownload, setConfirmCancelAfterDownload] =
    useState(false);
  const sessionRef = useRef(0);
  const resolvedRef = useRef(false);

  useEffect(() => {
    const _sessionKey = open ? (request?.keysFileName ?? "open") : "closed";
    sessionRef.current += 1;
    resolvedRef.current = false;
    if (_sessionKey) {
      setPassword("");
      setConfirmPassword("");
      setError(undefined);
      setIsEncrypting(false);
      setEncryptedJson(undefined);
      setDownloaded(false);
      setShowSkipOption(false);
      setSkipAcknowledged(false);
      setConfirmCancelAfterDownload(false);
    }
  }, [open, request?.keysFileName]);

  useEffect(() => {
    if (!open) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [open]);

  const handleEncryptAndDownload = async () => {
    if (!request) return;
    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(
        `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`
      );
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setError(undefined);
    setIsEncrypting(true);
    const mySession = sessionRef.current;
    try {
      const payload: unknown = JSON.parse(request.privateKeysJson);
      const { jsonText } = await encryptKeysPayload({
        payload,
        password,
        metadata: {
          chain: getChain(),
          mintType: request.mintType,
          collectionAddress: request.collectionAddress,
          ...(request.nftAddress ? { nftAddress: request.nftAddress } : {}),
          createdAt: new Date().toISOString(),
        },
      });
      if (sessionRef.current !== mySession) return;
      setEncryptedJson(jsonText);
      setPassword("");
      setConfirmPassword("");
      triggerTextDownload(request.keysFileName, jsonText);
      setDownloaded(true);
    } catch (err: unknown) {
      if (sessionRef.current !== mySession) return;
      setError(
        err instanceof Error ? err.message : "Could not encrypt key file."
      );
    } finally {
      if (sessionRef.current === mySession) {
        setIsEncrypting(false);
      }
    }
  };

  const handleDownloadAgain = () => {
    if (!request || !encryptedJson) return;
    triggerTextDownload(request.keysFileName, encryptedJson);
  };

  const resolveOnce = (outcome: KeyBackupOutcome) => {
    if (resolvedRef.current) return;
    resolvedRef.current = true;
    setPassword("");
    setConfirmPassword("");
    setEncryptedJson(undefined);
    setConfirmCancelAfterDownload(false);
    onResolve(outcome);
  };

  const handleCancel = () => {
    resolveOnce({ proceed: false, downloaded: false });
  };

  const requestCancel = () => {
    if (isEncrypting) return;
    if (downloaded) {
      setConfirmCancelAfterDownload(true);
      return;
    }
    handleCancel();
  };

  const handleContinueAfterDownload = () => {
    if (isEncrypting) return;
    resolveOnce({
      proceed: true,
      downloaded: true,
      encryptedKeysJson: encryptedJson,
      keysFileName: request?.keysFileName,
    });
  };

  const handleContinueWithoutSaving = () => {
    if (!skipAcknowledged || isEncrypting) return;
    resolveOnce({
      proceed: true,
      downloaded: false,
    });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) requestCancel();
      }}
    >
      <DialogContent
        className="max-w-lg"
        onPointerDownOutside={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => {
          if (isEncrypting) {
            e.preventDefault();
            return;
          }
          if (downloaded) {
            e.preventDefault();
            setConfirmCancelAfterDownload(true);
          }
        }}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <KeyRound
              className="h-5 w-5 text-accent dark:text-accent-light"
              aria-hidden="true"
            />
            Save your encrypted private-key JSON file
          </DialogTitle>
          <DialogDescription>
            Download this encrypted JSON file and keep it in a safe place,
            together with the password you choose below. It contains the private
            keys for your new {request?.mintType ?? "contract"}. MinaNFT does
            not store these keys. You will need them to update the contract
            after a future Mina hard fork. If you lose the file or the password,
            nobody can recover them.
          </DialogDescription>
        </DialogHeader>

        <form
          className="space-y-4"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (!downloaded && !isEncrypting) {
              void handleEncryptAndDownload();
            }
          }}
        >
          <Field
            id={passwordId}
            label={`Encryption password (at least ${MIN_PASSWORD_LENGTH} characters)`}
            required
            error={error}
          >
            <input
              id={passwordId}
              type="password"
              autoComplete="new-password"
              value={password}
              aria-invalid={Boolean(error)}
              aria-describedby={error ? `${passwordId}-error` : undefined}
              onChange={(e) => setPassword(e.target.value)}
              disabled={downloaded || isEncrypting}
              className="w-full rounded-lg border border-jacarta-100 bg-white px-3 py-2 text-sm text-jacarta-700 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30 dark:border-jacarta-500 dark:bg-jacarta-700 dark:text-white"
              placeholder="Choose a strong password"
            />
          </Field>

          <Field id={confirmId} label="Confirm password" required>
            <input
              id={confirmId}
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              aria-invalid={Boolean(error)}
              aria-describedby={error ? `${passwordId}-error` : undefined}
              onChange={(e) => setConfirmPassword(e.target.value)}
              disabled={downloaded || isEncrypting}
              className="w-full rounded-lg border border-jacarta-100 bg-white px-3 py-2 text-sm text-jacarta-700 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30 dark:border-jacarta-500 dark:bg-jacarta-700 dark:text-white"
              placeholder="Re-enter your password"
            />
          </Field>

          {!downloaded ? (
            <Button
              type="submit"
              variant="primary"
              className="w-full"
              disabled={isEncrypting}
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              {isEncrypting
                ? "Encrypting keys..."
                : "Encrypt and download key JSON"}
            </Button>
          ) : (
            <div className="space-y-3 rounded-lg border border-green/40 bg-green/10 p-3 text-sm text-jacarta-700 dark:text-jacarta-100">
              <p className="font-medium">
                Encrypted key file downloaded ({request?.keysFileName}). Store
                it and your password in a safe place.
              </p>
              <Button
                variant="secondary"
                size="sm"
                onClick={handleDownloadAgain}
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                Download encrypted keys again
              </Button>
            </div>
          )}

          {!downloaded && (
            <div className="border-t border-jacarta-100 pt-3 dark:border-jacarta-600">
              <button
                type="button"
                disabled={isEncrypting}
                onClick={() => setShowSkipOption((prev) => !prev)}
                className="rounded text-xs font-medium text-jacarta-500 underline hover:text-jacarta-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50 dark:text-jacarta-300 dark:hover:text-white"
              >
                {showSkipOption
                  ? "Hide skip option"
                  : "I do not want to save the key JSON file"}
              </button>

              {showSkipOption && (
                <div className="mt-3 space-y-3 rounded-lg border border-red/40 bg-red/5 p-3">
                  <div className="flex items-start gap-2 text-xs text-jacarta-700 dark:text-jacarta-200">
                    <ShieldAlert
                      className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400"
                      aria-hidden="true"
                    />
                    <label htmlFor={skipCheckboxId} className="cursor-pointer">
                      <input
                        id={skipCheckboxId}
                        type="checkbox"
                        disabled={isEncrypting}
                        checked={skipAcknowledged}
                        onChange={(e) => setSkipAcknowledged(e.target.checked)}
                        className="mr-2 rounded border-jacarta-300 text-accent focus:ring-accent dark:border-jacarta-500 dark:bg-jacarta-700 dark:focus:ring-offset-jacarta-800"
                      />
                      I understand that MinaNFT does not store these keys.
                      Without this file, I cannot update this contract after a
                      future Mina hard fork, and nobody can recover the keys.
                    </label>
                  </div>
                  <Button
                    variant="destructive"
                    size="sm"
                    disabled={!skipAcknowledged || isEncrypting}
                    onClick={handleContinueWithoutSaving}
                  >
                    Continue without saving keys
                  </Button>
                </div>
              )}
            </div>
          )}
        </form>

        {confirmCancelAfterDownload && (
          <div
            role="alert"
            className="space-y-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100"
          >
            <p className="font-medium">
              You already downloaded the key file for this contract. If you
              cancel now, the next attempt will generate new keys and the
              downloaded file will not match any deployed contract.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setConfirmCancelAfterDownload(false)}
              >
                Keep launching
              </Button>
              <Button
                variant="destructive"
                size="sm"
                onClick={handleCancel}
              >
                Discard key file and cancel
              </Button>
            </div>
          </div>
        )}

        <DialogFooter className="gap-2 pt-2">
          <Button
            variant="secondary"
            disabled={isEncrypting}
            onClick={requestCancel}
          >
            Cancel before signing
          </Button>
          {downloaded && (
            <Button variant="primary" onClick={handleContinueAfterDownload}>
              Continue to wallet signing
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
