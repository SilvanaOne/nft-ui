"use client";

import { Plus, X } from "lucide-react";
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
import type { Trait } from "@/lib/token";
import {
  MAX_FIELD_STRING_BYTES,
  validateFieldByteLength,
} from "@/lib/validation";

export interface TraitsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialTraits?: Trait[];
  onSubmit: (traits: Trait[]) => void;
  title?: string;
  buttonText: string;
}

interface EditableTrait extends Trait {
  id: string;
}

const MAX_TRAITS = 50;

export function TraitModalForm({
  open,
  onOpenChange,
  initialTraits,
  onSubmit,
  title = "Traits",
  buttonText,
}: TraitsModalProps) {
  const baseId = useId();
  const nextIdRef = useRef(1);

  const makeEmptyRow = (): EditableTrait => {
    const id = `trait-${nextIdRef.current}`;
    nextIdRef.current += 1;
    return { id, key: "", value: "", isPrivate: false };
  };

  const toEditable = (list?: Trait[]): EditableTrait[] => {
    if (list && list.length > 0) {
      return list.map((t) => {
        const id = `trait-${nextIdRef.current}`;
        nextIdRef.current += 1;
        return { ...t, id };
      });
    }
    return [makeEmptyRow()];
  };

  const [traits, setTraits] = useState<EditableTrait[]>(() =>
    toEditable(initialTraits)
  );
  const [validationError, setValidationError] = useState<{
    rowId: string;
    field: "key" | "value" | "both";
    message: string;
  } | null>(null);
  const errorId = `${baseId}-error`;

  useEffect(() => {
    if (open) {
      setValidationError(null);
      setTraits(
        initialTraits && initialTraits.length > 0
          ? initialTraits.map((t) => {
              const id = `trait-${nextIdRef.current}`;
              nextIdRef.current += 1;
              return { ...t, id };
            })
          : [
              (() => {
                const id = `trait-${nextIdRef.current}`;
                nextIdRef.current += 1;
                return { id, key: "", value: "", isPrivate: false };
              })(),
            ]
      );
    }
  }, [open, initialTraits]);

  const handleSave = () => {
    const cleaned: Trait[] = [];
    for (let i = 0; i < traits.length && cleaned.length < MAX_TRAITS; i += 1) {
      const t = traits[i];
      if (!t) continue;
      const trimmedKey = t.key.trim();
      const trimmedValue = t.value.trim();
      if (trimmedKey === "" && trimmedValue === "") {
        continue;
      }
      if (trimmedKey === "" || trimmedValue === "") {
        setValidationError({
          rowId: t.id,
          field: trimmedKey === "" ? "key" : "value",
          message: `Trait ${i + 1} needs both a key and a value.`,
        });
        return;
      }
      const keyCheck = validateFieldByteLength(
        trimmedKey,
        `trait ${i + 1} key`,
        MAX_FIELD_STRING_BYTES
      );
      if (!keyCheck.valid) {
        setValidationError({
          rowId: t.id,
          field: "key",
          message: keyCheck.error,
        });
        return;
      }
      const valueCheck = validateFieldByteLength(
        trimmedValue,
        `trait ${i + 1} value`,
        MAX_FIELD_STRING_BYTES
      );
      if (!valueCheck.valid) {
        setValidationError({
          rowId: t.id,
          field: "value",
          message: valueCheck.error,
        });
        return;
      }
      cleaned.push({
        key: keyCheck.trimmed,
        value: valueCheck.trimmed,
        isPrivate: Boolean(t.isPrivate),
      });
    }
    setValidationError(null);
    onSubmit(cleaned);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            Add custom key/value traits (up to 30 UTF-8 bytes each). Mark a
            trait as private to keep its value off public metadata.
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[55vh] space-y-3 overflow-y-auto pr-1">
          <div className="grid grid-cols-[auto_1fr_1fr_auto] items-center gap-2 text-xs font-semibold text-jacarta-600 dark:text-jacarta-200">
            <span className="w-10" />
            <span>Key</span>
            <span>Value</span>
            <span className="w-14 text-center">Private</span>
          </div>

          {traits.map((trait, index) => {
            const keyId = `${baseId}-${trait.id}-key`;
            const valId = `${baseId}-${trait.id}-val`;
            const privId = `${baseId}-${trait.id}-priv`;
            return (
              <div
                key={trait.id}
                className="grid grid-cols-[auto_1fr_1fr_auto] items-center gap-2"
              >
                <button
                  type="button"
                  aria-label={`Remove trait row ${index + 1}`}
                  onClick={() => {
                    setValidationError(null);
                    setTraits((items) => {
                      const next = items.filter((item) => item.id !== trait.id);
                      return next.length > 0 ? next : [makeEmptyRow()];
                    });
                  }}
                  className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-jacarta-100 bg-jacarta-50 text-jacarta-600 hover:border-red-600 hover:text-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:border-jacarta-600 dark:bg-jacarta-700 dark:text-jacarta-200 dark:hover:text-red-300"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>

                <div className="min-w-0">
                  <label htmlFor={keyId} className="sr-only">
                    Trait {index + 1} key
                  </label>
                  <input
                    id={keyId}
                    type="text"
                    maxLength={64}
                    placeholder="Key (max 30 bytes)"
                    value={trait.key}
                    aria-invalid={
                      validationError?.rowId === trait.id &&
                      (validationError.field === "key" ||
                        validationError.field === "both")
                    }
                    aria-describedby={
                      validationError?.rowId === trait.id &&
                      (validationError.field === "key" ||
                        validationError.field === "both")
                        ? errorId
                        : undefined
                    }
                    onChange={(e) => {
                      const val = e.target.value;
                      setValidationError(null);
                      setTraits((items) =>
                        items.map((item) =>
                          item.id === trait.id ? { ...item, key: val } : item
                        )
                      );
                    }}
                    className="h-10 w-full min-w-0 rounded-lg border border-jacarta-100 bg-white px-3 text-sm text-jacarta-700 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30 dark:border-jacarta-500 dark:bg-jacarta-700 dark:text-white"
                  />
                </div>

                <div className="min-w-0">
                  <label htmlFor={valId} className="sr-only">
                    Trait {index + 1} value
                  </label>
                  <input
                    id={valId}
                    type="text"
                    maxLength={64}
                    placeholder="Value (max 30 bytes)"
                    value={trait.value}
                    aria-invalid={
                      validationError?.rowId === trait.id &&
                      (validationError.field === "value" ||
                        validationError.field === "both")
                    }
                    aria-describedby={
                      validationError?.rowId === trait.id &&
                      (validationError.field === "value" ||
                        validationError.field === "both")
                        ? errorId
                        : undefined
                    }
                    onChange={(e) => {
                      const val = e.target.value;
                      setValidationError(null);
                      setTraits((items) =>
                        items.map((item) =>
                          item.id === trait.id ? { ...item, value: val } : item
                        )
                      );
                    }}
                    className="h-10 w-full min-w-0 rounded-lg border border-jacarta-100 bg-white px-3 text-sm text-jacarta-700 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30 dark:border-jacarta-500 dark:bg-jacarta-700 dark:text-white"
                  />
                </div>

                <div className="flex w-14 justify-center">
                  <label htmlFor={privId} className="sr-only">
                    Trait {index + 1} private
                  </label>
                  <input
                    id={privId}
                    type="checkbox"
                    checked={Boolean(trait.isPrivate)}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setTraits((items) =>
                        items.map((item) =>
                          item.id === trait.id
                            ? { ...item, isPrivate: checked }
                            : item
                        )
                      );
                    }}
                    className="h-5 w-5 rounded border-jacarta-300 text-accent focus:ring-accent dark:border-jacarta-500 dark:bg-jacarta-700 dark:focus:ring-offset-jacarta-800"
                  />
                </div>
              </div>
            );
          })}

          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant="secondary"
              size="sm"
              disabled={traits.length >= MAX_TRAITS}
              onClick={() =>
                setTraits((items) =>
                  items.length >= MAX_TRAITS
                    ? items
                    : [...items, makeEmptyRow()]
                )
              }
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add trait
            </Button>
            {traits.length >= MAX_TRAITS && (
              <span className="text-xs text-jacarta-500 dark:text-jacarta-300">
                Maximum {MAX_TRAITS} traits per NFT.
              </span>
            )}
          </div>
        </div>

        {validationError && (
          <p
            id={errorId}
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200"
          >
            {validationError.message}
          </p>
        )}

        <DialogFooter className="gap-2">
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="primary" onClick={handleSave}>
            {buttonText}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
