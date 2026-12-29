"use client";

import { Pencil } from "lucide-react";
import {
  type ChangeEvent,
  type DragEvent,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { NftImage } from "@/components/ui/nft-image";
import { validateImageFileClient } from "@/lib/ipfs-client";

export interface FileUploadProps {
  setImage: (image: File | undefined) => void;
  setImageURL: (url: string | undefined) => void;
  file?: File;
  url?: string;
  label?: string;
  description?: string;
  error?: string;
  onValidationError?: (message: string | undefined) => void;
}

export function FileUpload({
  setImage,
  setImageURL,
  file,
  url,
  label = "NFT collection image",
  description = "PNG, JPEG, WebP, or GIF up to 5 MB. Drag and drop or click to browse.",
  error,
  onValidationError,
}: FileUploadProps) {
  const inputId = useId();
  const errorId = `${inputId}-error`;
  const [dragging, setDragging] = useState(false);
  const [localError, setLocalError] = useState<string | undefined>(undefined);
  const [filePreviewUrl, setFilePreviewUrl] = useState<string | undefined>(
    undefined
  );
  const validationSeqRef = useRef(0);

  // Clear local validation error whenever parent updates file, url, or controlled error
  useEffect(() => {
    const _syncDeps = `${Boolean(file)}|${url ?? ""}|${error ?? ""}`;
    if (_syncDeps) {
      validationSeqRef.current += 1;
      setLocalError(undefined);
    }
  }, [file, url, error]);

  // Derive and revoke local blob preview strictly from the current File prop
  useEffect(() => {
    if (!file) {
      setFilePreviewUrl(undefined);
      return;
    }
    const objectUrl = URL.createObjectURL(file);
    setFilePreviewUrl(objectUrl);
    return () => {
      URL.revokeObjectURL(objectUrl);
    };
  }, [file]);

  const handleSelectedFile = async (selectedFile: File | undefined) => {
    if (!selectedFile) return;
    const seq = ++validationSeqRef.current;
    const validation = await validateImageFileClient(selectedFile);
    if (validationSeqRef.current !== seq) return;
    if (!validation.valid) {
      if (onValidationError) {
        onValidationError(validation.error);
      } else {
        setLocalError(validation.error);
      }
      return;
    }
    setLocalError(undefined);
    onValidationError?.(undefined);
    setImage(selectedFile);
    setImageURL(undefined);
  };

  const handleDragEnter = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(true);
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setDragging(false);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const dropped = e.dataTransfer.files[0];
    void handleSelectedFile(dropped);
  };

  const handleImageChange = (e: ChangeEvent<HTMLInputElement>) => {
    const chosen = e.target.files?.[0];
    e.target.value = "";
    void handleSelectedFile(chosen);
  };

  const displayError = error || localError;
  const previewSrc = filePreviewUrl ?? url ?? "/img/minanft.png";

  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
      <section
        aria-label={`${label} upload dropzone`}
        className={`shrink-0 rounded-xl p-1 transition-colors ${
          dragging ? "ring-2 ring-accent" : ""
        }`}
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <div className="relative inline-block">
          <NftImage
            src={previewSrc}
            alt={label}
            label={label}
            width={150}
            height={150}
            sizes="150px"
            allowLocalPreview
            className="h-[150px] w-[150px] overflow-hidden rounded-xl border border-jacarta-100 object-cover dark:border-jacarta-600"
          />
          <input
            id={inputId}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            aria-invalid={Boolean(displayError)}
            aria-describedby={displayError ? errorId : undefined}
            onChange={handleImageChange}
            className="peer sr-only"
          />
          <label
            htmlFor={inputId}
            className="group absolute -bottom-2 -right-2 inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-jacarta-100 bg-white text-jacarta-600 transition-colors hover:border-accent hover:bg-accent hover:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-accent peer-focus-visible:ring-offset-2 dark:border-jacarta-600 dark:bg-jacarta-700 dark:text-jacarta-200 dark:peer-focus-visible:ring-offset-jacarta-800"
          >
            <Pencil className="h-4 w-4" aria-hidden="true" />
            <span className="sr-only">Choose {label}</span>
          </label>
        </div>
      </section>

      <div className="min-w-0 flex-1 pt-1">
        <label
          htmlFor={inputId}
          className="mb-1.5 block cursor-pointer font-display text-sm font-medium text-jacarta-700 dark:text-white"
        >
          {label}
        </label>
        <p className="text-xs leading-relaxed text-jacarta-500 dark:text-jacarta-300">
          {description}
        </p>
        {displayError && (
          <p
            id={errorId}
            role="alert"
            className="mt-1.5 text-xs font-medium text-red-700 dark:text-red-300"
          >
            {displayError}
          </p>
        )}
      </div>
    </div>
  );
}
