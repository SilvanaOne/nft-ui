"use client";

import { Copy, Download, Eye, EyeOff, LockOpen } from "lucide-react";
import { type ChangeEvent, useEffect, useId, useRef, useState } from "react";
import { toast } from "react-toastify";
import { triggerTextDownload } from "@/components/launch/KeyBackupDialog";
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
import {
  type EncryptedKeyMetadata,
  MAX_KEY_FILE_BYTES,
  decryptKeysFile,
} from "@/lib/crypto-keys";

export interface DecryptKeysDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function DecryptKeysDialog({
  open,
  onOpenChange,
}: DecryptKeysDialogProps) {
  const fileInputId = useId();
  const passwordId = useId();

  const [fileText, setFileText] = useState("");
  const [fileName, setFileName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | undefined>(undefined);
  const [isDecrypting, setIsDecrypting] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [decrypted, setDecrypted] = useState<{
    metadata: EncryptedKeyMetadata;
    jsonText: string;
  } | null>(null);
  const sessionRef = useRef(0);

  useEffect(() => {
    sessionRef.current += 1;
    if (!open) {
      setFileText("");
      setFileName("");
      setPassword("");
      setError(undefined);
      setIsDecrypting(false);
      setRevealed(false);
      setDecrypted(null);
    }
  }, [open]);

  const handleFileSelect = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > MAX_KEY_FILE_BYTES) {
      setFileText("");
      setFileName("");
      setDecrypted(null);
      setError("Encrypted key file must be at most 64 KB.");
      return;
    }
    const mySession = sessionRef.current;
    try {
      const text = await file.text();
      if (sessionRef.current !== mySession) return;
      setFileText(text);
      setFileName(file.name);
      setError(undefined);
      setDecrypted(null);
    } catch {
      if (sessionRef.current !== mySession) return;
      setError("Could not read selected file.");
    }
  };

  const handleDecrypt = async () => {
    if (!fileText) {
      setError("Select an encrypted key JSON file first.");
      return;
    }
    setError(undefined);
    setIsDecrypting(true);
    const mySession = sessionRef.current;
    try {
      const result = await decryptKeysFile({ fileText, password });
      if (sessionRef.current !== mySession) return;
      setPassword("");
      setDecrypted({
        metadata: result.metadata,
        jsonText: `${JSON.stringify(result.payload, null, 2)}\n`,
      });
    } catch (err: unknown) {
      if (sessionRef.current !== mySession) return;
      setError(err instanceof Error ? err.message : "Could not decrypt file.");
      setDecrypted(null);
    } finally {
      if (sessionRef.current === mySession) {
        setIsDecrypting(false);
      }
    }
  };

  const handleCopy = async () => {
    if (!decrypted) return;
    try {
      await navigator.clipboard.writeText(decrypted.jsonText);
      toast.success("Decrypted key JSON copied to clipboard.");
    } catch {
      toast.error("Could not copy to clipboard.");
    }
  };

  const handleDownloadPlaintext = () => {
    if (!decrypted) return;
    const base = fileName.replace(/\.encrypted\.json$/i, ".json") || "keys.json";
    triggerTextDownload(base, decrypted.jsonText);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <LockOpen
              className="h-5 w-5 text-accent dark:text-accent-light"
              aria-hidden="true"
            />
            Decrypt saved key file
          </DialogTitle>
          <DialogDescription>
            Decryption happens locally in your browser. Neither your file nor
            your password is sent to any server.
          </DialogDescription>
        </DialogHeader>

        <form
          className="space-y-4"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (!isDecrypting) {
              void handleDecrypt();
            }
          }}
        >
          <Field
            id={fileInputId}
            label="Encrypted key JSON file"
            hint="Max size 64 KB (.encrypted.json)"
          >
            <input
              id={fileInputId}
              type="file"
              accept="application/json,.json"
              aria-describedby={`${fileInputId}-hint`}
              onChange={(e) => {
                void handleFileSelect(e);
              }}
              className="block w-full rounded-lg border border-jacarta-100 bg-white p-2 text-sm text-jacarta-700 file:mr-3 file:rounded-full file:border-0 file:bg-accent file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30 dark:border-jacarta-500 dark:bg-jacarta-700 dark:text-white"
            />
          </Field>

          <Field id={passwordId} label="Password" error={error}>
            <input
              id={passwordId}
              type="password"
              autoComplete="current-password"
              value={password}
              aria-invalid={Boolean(error)}
              aria-describedby={error ? `${passwordId}-error` : undefined}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-lg border border-jacarta-100 bg-white px-3 py-2 text-sm text-jacarta-700 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30 dark:border-jacarta-500 dark:bg-jacarta-700 dark:text-white"
              placeholder="Enter encryption password"
            />
          </Field>

          <Button
            type="submit"
            variant="primary"
            className="w-full"
            disabled={isDecrypting}
          >
            {isDecrypting ? "Decrypting..." : "Decrypt key file locally"}
          </Button>

          {decrypted && (
            <div className="space-y-3 rounded-lg border border-jacarta-100 bg-jacarta-50 p-3 dark:border-jacarta-600 dark:bg-jacarta-800">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-jacarta-600 dark:text-jacarta-300">
                <span>
                  {decrypted.metadata.mintType} · {decrypted.metadata.chain}
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setRevealed((prev) => !prev)}
                  >
                    {revealed ? (
                      <>
                        <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                        Hide
                      </>
                    ) : (
                      <>
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        Reveal
                      </>
                    )}
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      void handleCopy();
                    }}
                  >
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    Copy
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={handleDownloadPlaintext}
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    Download
                  </Button>
                </div>
              </div>
              <pre className="max-h-48 overflow-auto rounded-md border border-jacarta-100 bg-white p-2.5 font-mono text-xs text-jacarta-700 dark:border-jacarta-600 dark:bg-jacarta-900 dark:text-jacarta-200">
                {revealed
                  ? decrypted.jsonText
                  : "••••••••••••••••••••••••••••••••••••••\nClick Reveal, Copy, or Download to inspect the decrypted keys."}
              </pre>
            </div>
          )}
        </form>

        <DialogFooter>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Close and clear
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
