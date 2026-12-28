"use client";

import { Plus, X } from "lucide-react";
import { useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import type { TokenActionFormData } from "@/context/action";
import { isValidMinaAddress, parsePositivePriceString } from "@/lib/validation";

export interface TokenActionFormProps {
  onSubmit: (data: TokenActionFormData, isSecondButton: boolean) => void;
  onChange: (data: TokenActionFormData) => void;
  title?: string;
  buttonText: string;
  data: TokenActionFormData;
  showPrice: boolean;
  showAmount: boolean;
  showAddMore: boolean;
  showAddress: boolean;
  showSalePrice: boolean;
  price?: number;
  showSecondButton?: boolean;
  secondButtonText?: string;
  disableButton?: boolean;
  disabledHint?: string;
}

export function TokenActionForm({
  onSubmit,
  onChange,
  title,
  buttonText,
  data,
  showAddress,
  showPrice,
  showSalePrice,
  showAddMore,
  price,
  showSecondButton,
  secondButtonText,
  disableButton,
  disabledHint,
}: TokenActionFormProps) {
  const baseId = useId();
  const [priceText, setPriceText] = useState<string>(
    data.salePrice !== undefined ? String(data.salePrice) : ""
  );
  const [addressErrors, setAddressErrors] = useState<Record<number, string>>(
    {}
  );
  const [priceError, setPriceError] = useState<string | undefined>(undefined);
  const nextKeyRef = useRef(1);
  const [rowKeys, setRowKeys] = useState<string[]>(() => ["addr-0"]);

  const addresses = data.addresses.length > 0 ? data.addresses : [""];
  const resolvedRows = addresses.map((address, index) => ({
    key: rowKeys[index] ?? `addr-slot-${address || "empty"}`,
    address,
    index,
  }));

  const handleAddressChange = (index: number, value: string) => {
    const nextAddresses = addresses.map((addr, i) =>
      i === index ? value : addr
    );
    onChange({ ...data, addresses: nextAddresses });

    const trimmed = value.trim();
    if (trimmed.length === 0 || isValidMinaAddress(trimmed)) {
      setAddressErrors((prev) => {
        const copy = { ...prev };
        delete copy[index];
        return copy;
      });
    } else {
      setAddressErrors((prev) => ({
        ...prev,
        [index]: "Enter a valid Mina address starting with B62.",
      }));
    }
  };

  const handlePriceChange = (raw: string) => {
    setPriceText(raw);
    if (raw.trim() === "") {
      setPriceError(undefined);
      onChange({ ...data, salePrice: undefined });
      return;
    }
    const parsed = parsePositivePriceString(raw, 3);
    if (parsed.valid) {
      setPriceError(undefined);
      onChange({ ...data, salePrice: parsed.value });
    } else {
      setPriceError(parsed.error);
      onChange({ ...data, salePrice: undefined });
    }
  };

  const handlePrimarySubmit = () => {
    let valid = true;

    if (showAddress) {
      const nextErrors: Record<number, string> = {};
      addresses.forEach((addr, idx) => {
        const trimmed = addr.trim();
        if (!isValidMinaAddress(trimmed)) {
          nextErrors[idx] = "Enter a valid Mina address starting with B62.";
          valid = false;
        }
      });
      setAddressErrors(nextErrors);
    }

    let resolvedPrice = data.salePrice;
    if (showPrice) {
      const parsed = parsePositivePriceString(priceText, 3);
      if (!parsed.valid) {
        setPriceError(parsed.error);
        valid = false;
      } else {
        setPriceError(undefined);
        resolvedPrice = parsed.value;
      }
    }

    if (!valid) return;

    onSubmit(
      {
        ...data,
        addresses: addresses.map((a) => a.trim()),
        ...(showPrice ? { salePrice: resolvedPrice } : {}),
      },
      false
    );
  };

  const priceInputId = `${baseId}-price`;
  const addressLabelBase =
    buttonText.toLowerCase() === "approve"
      ? "Approved Mina address"
      : "Recipient Mina address";

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (!disableButton) {
          handlePrimarySubmit();
        }
      }}
      className="mx-auto w-full max-w-2xl rounded-xl border border-jacarta-100 bg-white p-6 dark:border-jacarta-600 dark:bg-jacarta-800"
    >
      {title && (
        <h3 className="mb-4 font-display text-lg font-semibold text-jacarta-700 dark:text-white">
          {title}
        </h3>
      )}

      {showSalePrice && (
        <p className="mb-4 text-sm text-jacarta-700 dark:text-jacarta-100">
          Sale price:{" "}
          <span className="font-semibold tabular-nums">
            {typeof price === "number" && price > 0
              ? `${price} MINA`
              : "Not currently listed for sale"}
          </span>
        </p>
      )}

      {showAddress && (
        <div className="space-y-4">
          {resolvedRows.map(({ key: rowKey, address, index }) => {
            const inputId = `${baseId}-${rowKey}`;
            const error = addressErrors[index];
            return (
              <Field
                key={rowKey}
                id={inputId}
                label={
                  addresses.length > 1
                    ? `${addressLabelBase} ${index + 1}`
                    : addressLabelBase
                }
                required
                error={error}
              >
                <div className="flex items-center gap-2">
                  {showAddMore && addresses.length > 1 && (
                    <button
                      type="button"
                      aria-label={`Remove address ${index + 1}`}
                      onClick={() => {
                        setRowKeys((prev) => prev.filter((_, i) => i !== index));
                        onChange({
                          ...data,
                          addresses: addresses.filter((_, i) => i !== index),
                        });
                      }}
                      className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-jacarta-100 bg-jacarta-50 text-jacarta-600 hover:border-red-600 hover:text-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:border-jacarta-600 dark:bg-jacarta-700 dark:text-jacarta-200 dark:hover:text-red-300"
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                  <input
                    id={inputId}
                    type="text"
                    autoComplete="off"
                    value={address}
                    aria-invalid={Boolean(error)}
                    aria-describedby={error ? `${inputId}-error` : undefined}
                    onChange={(e) => handleAddressChange(index, e.target.value)}
                    placeholder="B62..."
                    className="h-11 w-full rounded-lg border border-jacarta-100 bg-white px-3 font-mono text-sm text-jacarta-700 focus:border-accent focus:ring-accent dark:border-jacarta-600 dark:bg-jacarta-700 dark:text-white dark:placeholder:text-jacarta-300"
                  />
                </div>
              </Field>
            );
          })}

          {showAddMore && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                const newKey = `addr-${nextKeyRef.current}`;
                nextKeyRef.current += 1;
                setRowKeys((prev) => [...prev, newKey]);
                onChange({ ...data, addresses: [...addresses, ""] });
              }}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add address
            </Button>
          )}
        </div>
      )}

      {showPrice && (
        <div className="mt-4">
          <Field
            id={priceInputId}
            label="Sale price (MINA)"
            required
            hint="Positive number with up to 3 decimal places (for example 1.5)."
            error={priceError}
          >
            <input
              id={priceInputId}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={priceText}
              aria-invalid={Boolean(priceError)}
              aria-describedby={
                priceError ? `${priceInputId}-error` : `${priceInputId}-hint`
              }
              onChange={(e) => handlePriceChange(e.target.value)}
              placeholder="e.g. 10.5"
              className="h-11 w-full rounded-lg border border-jacarta-100 bg-white px-3 text-sm tabular-nums text-jacarta-700 focus:border-accent focus:ring-accent dark:border-jacarta-600 dark:bg-jacarta-700 dark:text-white dark:placeholder:text-jacarta-300"
            />
          </Field>
        </div>
      )}

      {disableButton && disabledHint && (
        <p className="mt-4 text-xs text-jacarta-500 dark:text-jacarta-300">
          {disabledHint}
        </p>
      )}

      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        <Button type="submit" variant="primary" size="lg" disabled={disableButton}>
          {buttonText}
        </Button>

        {showSecondButton && (
          <Button
            variant="destructive"
            size="lg"
            disabled={disableButton}
            onClick={() => onSubmit(data, true)}
          >
            {secondButtonText ?? "Cancel"}
          </Button>
        )}
      </div>
    </form>
  );
}
