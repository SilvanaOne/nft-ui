"use client";

import { publicIpfsURL } from "./ipfs-url";
import {
  MAX_IMAGE_UPLOAD_BYTES,
  detectImageMimeFromHeader,
  isAllowedImageMimeType,
  isAllowedPinataIpfsUrl,
  isValidIpfsCid,
} from "./validation";

export interface IpfsUploadResult {
  success: boolean;
  cid?: string;
  url?: string;
  error?: string;
  rateLimitedLocally?: boolean;
}

const uploadedFileCache = new WeakMap<File, { cid: string; url: string }>();
const inFlightFileUploads = new WeakMap<File, Promise<IpfsUploadResult>>();
const uploadedSamplePathCache = new Map<string, { cid: string; url: string }>();
const inFlightSampleUploads = new Map<string, Promise<IpfsUploadResult>>();

export async function validateImageFileClient(
  file: File
): Promise<{ valid: true; mimeType: string; headerBytes: number[] } | { valid: false; error: string }> {
  if (file.size <= 0 || file.size > MAX_IMAGE_UPLOAD_BYTES) {
    return {
      valid: false,
      error: "Image must be at most 5 MB.",
    };
  }
  const slice = file.slice(0, 16);
  const buffer = await slice.arrayBuffer();
  const headerBytes = Array.from(new Uint8Array(buffer));
  const detectedMime = detectImageMimeFromHeader(headerBytes);
  if (!detectedMime) {
    return {
      valid: false,
      error: "Only PNG, JPEG, WebP, and GIF images are allowed.",
    };
  }
  const rawType = file.type.trim().toLowerCase();
  const normalizedDeclared =
    rawType === "image/jpg" ? "image/jpeg" : rawType;
  if (normalizedDeclared !== "") {
    if (
      !isAllowedImageMimeType(normalizedDeclared) ||
      normalizedDeclared !== detectedMime
    ) {
      return {
        valid: false,
        error: "Image file content does not match its file type.",
      };
    }
  }
  return { valid: true, mimeType: detectedMime, headerBytes };
}

async function performUploadImageToIpfs(
  file: File
): Promise<IpfsUploadResult> {
  const validation = await validateImageFileClient(file);
  if (!validation.valid) {
    return { success: false, error: validation.error };
  }

  let signedUrlResponse: Response;
  try {
    signedUrlResponse = await fetch("/api/ipfs/signed-url", {
      method: "POST",
      headers: { "content-type": "application/json" },
      signal: AbortSignal.timeout(15_000),
      body: JSON.stringify({
        fileSize: file.size,
        mimeType: validation.mimeType,
        headerBytes: validation.headerBytes,
      }),
    });
  } catch {
    return {
      success: false,
      error: "Network error or timeout while requesting an upload URL.",
    };
  }

  let signedData: { url?: string; error?: string; rateLimitedLocally?: boolean } =
    {};
  try {
    signedData = (await signedUrlResponse.json()) as typeof signedData;
  } catch {
    // Fallback to generic message below
  }

  if (!signedUrlResponse.ok || !signedData.url) {
    return {
      success: false,
      error: signedData.error || "Could not prepare image upload.",
      rateLimitedLocally: Boolean(signedData.rateLimitedLocally),
    };
  }

  const formData = new FormData();
  formData.append("file", file, file.name || "image");
  formData.append("network", "public");

  let uploadResponse: Response;
  try {
    uploadResponse = await fetch(signedData.url, {
      method: "POST",
      signal: AbortSignal.timeout(120_000),
      body: formData,
    });
  } catch {
    return {
      success: false,
      error: "Network error or timeout while uploading image to IPFS.",
    };
  }

  if (!uploadResponse.ok) {
    return {
      success: false,
      error: "Pinata rejected the image upload. Check the file format and 5 MB limit.",
    };
  }

  let uploadJson: { data?: { cid?: string }; cid?: string; IpfsHash?: string } =
    {};
  try {
    uploadJson = (await uploadResponse.json()) as typeof uploadJson;
  } catch {
    return { success: false, error: "Unexpected response from IPFS upload." };
  }

  const cid = uploadJson.data?.cid || uploadJson.cid || uploadJson.IpfsHash;
  if (!cid || !isValidIpfsCid(cid)) {
    return {
      success: false,
      error: "IPFS upload did not return a valid CID.",
    };
  }

  const url = publicIpfsURL({ hash: cid });
  uploadedFileCache.set(file, { cid, url });
  return {
    success: true,
    cid,
    url,
  };
}

export async function uploadImageToIpfs(file: File): Promise<IpfsUploadResult> {
  const cached = uploadedFileCache.get(file);
  if (cached) {
    return { success: true, cid: cached.cid, url: cached.url };
  }
  const existingPromise = inFlightFileUploads.get(file);
  if (existingPromise !== undefined) {
    return existingPromise;
  }
  const promise = performUploadImageToIpfs(file).finally(() => {
    inFlightFileUploads.delete(file);
  });
  inFlightFileUploads.set(file, promise);
  return promise;
}

/**
 * Ensures an NFT or collection image URL is hosted on IPFS.
 * If a local `/img/samples/...` preview path is selected (e.g. via "Generate random data"),
 * fetches that same-origin sample asset and uploads it directly through the signed-URL flow.
 */
export async function ensureIpfsImageUrl(params: {
  file?: File;
  existingUrl?: string;
}): Promise<IpfsUploadResult> {
  if (params.file) {
    return uploadImageToIpfs(params.file);
  }
  const existing = params.existingUrl?.trim();
  if (!existing) {
    return { success: false, error: "No image provided." };
  }
  if (
    existing.startsWith("/img/samples/") &&
    /^\/img\/samples\/[A-Za-z0-9._-]+$/.test(existing)
  ) {
    const cachedSample = uploadedSamplePathCache.get(existing);
    if (cachedSample) {
      return {
        success: true,
        cid: cachedSample.cid,
        url: cachedSample.url,
      };
    }
    const existingSamplePromise = inFlightSampleUploads.get(existing);
    if (existingSamplePromise !== undefined) {
      return existingSamplePromise;
    }
    const samplePromise = (async (): Promise<IpfsUploadResult> => {
      try {
        const response = await fetch(existing, {
          signal: AbortSignal.timeout(15_000),
        });
        if (!response.ok) {
          return { success: false, error: "Could not load sample image." };
        }
        const blob = await response.blob();
        const fileName = existing.split("/").pop() || "sample.webp";
        const file = new File([blob], fileName, {
          type: blob.type || "image/webp",
        });
        const uploaded = await uploadImageToIpfs(file);
        if (uploaded.success && uploaded.cid && uploaded.url) {
          uploadedSamplePathCache.set(existing, {
            cid: uploaded.cid,
            url: uploaded.url,
          });
        }
        return uploaded;
      } catch {
        return {
          success: false,
          error: "Could not read sample image for upload.",
        };
      }
    })().finally(() => {
      inFlightSampleUploads.delete(existing);
    });
    inFlightSampleUploads.set(existing, samplePromise);
    return samplePromise;
  }
  if (!isAllowedPinataIpfsUrl(existing)) {
    return {
      success: false,
      error: "Image URL must be hosted on gateway.pinata.cloud/ipfs/.",
    };
  }
  return { success: true, url: new URL(existing).href };
}
