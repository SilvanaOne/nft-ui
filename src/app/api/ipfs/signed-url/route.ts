import { PinataSDK } from "pinata";
import { formatRateLimitMessage } from "@/lib/rate-limit-core";
import { readBoundedRequestText } from "@/lib/server/http-body";
import { checkRateLimit } from "@/lib/server/rate-limit";
import {
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_IMAGE_UPLOAD_BYTES,
  detectImageMimeFromHeader,
  isAllowedImageMimeType,
} from "@/lib/validation";

const MAX_REQUEST_BYTES = 1024;
const SIGNED_URL_EXPIRES_SECONDS = 300;
const PINATA_SIGN_TIMEOUT_MS = 15_000;

export async function POST(request: Request): Promise<Response> {
  const pinataJwt = process.env.PINATA_JWT?.trim();
  if (!pinataJwt) {
    return Response.json(
      { error: "Image upload service is not configured." },
      { status: 503 }
    );
  }

  const read = await readBoundedRequestText(request, MAX_REQUEST_BYTES);
  if (!read.ok) {
    return Response.json(
      {
        error:
          read.reason === "too_large"
            ? "Request body is too large."
            : "Invalid request body.",
      },
      { status: read.reason === "too_large" ? 413 : 400 }
    );
  }

  let body: unknown;
  try {
    body = JSON.parse(read.text);
  } catch {
    return Response.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return Response.json({ error: "Invalid payload." }, { status: 400 });
  }

  const record = body as Record<string, unknown>;
  const fileSize = record.fileSize;
  const mimeType = record.mimeType;
  const headerBytes = record.headerBytes;

  if (
    typeof fileSize !== "number" ||
    !Number.isInteger(fileSize) ||
    fileSize <= 0 ||
    fileSize > MAX_IMAGE_UPLOAD_BYTES
  ) {
    return Response.json(
      { error: "Image must be between 1 byte and 5 MB." },
      { status: 400 }
    );
  }

  if (!isAllowedImageMimeType(mimeType)) {
    return Response.json(
      { error: "Only PNG, JPEG, WebP, and GIF images are allowed." },
      { status: 400 }
    );
  }

  if (
    !Array.isArray(headerBytes) ||
    headerBytes.length < 3 ||
    headerBytes.length > 32 ||
    !headerBytes.every(
      (b) => typeof b === "number" && Number.isInteger(b) && b >= 0 && b <= 255
    )
  ) {
    return Response.json(
      { error: "Missing or invalid image file header." },
      { status: 400 }
    );
  }

  // Quick client feedback check only; Pinata enforces mimeTypes and maxFileSize on the upload.
  const detectedMime = detectImageMimeFromHeader(headerBytes);
  if (!detectedMime || detectedMime !== mimeType) {
    return Response.json(
      {
        error:
          "File content does not match an allowed image format (PNG, JPEG, WebP, or GIF).",
      },
      { status: 400 }
    );
  }

  // Consume shared daily & per-IP upload quota only after cheap 1 KB payload validation passes
  const limit = await checkRateLimit("ipfs:upload");
  if (!limit.allowed) {
    const status = limit.reason === "unavailable" ? 503 : 429;
    return Response.json(
      {
        error: formatRateLimitMessage({
          scope: "ipfs",
          reason: limit.reason,
          retryAfterSeconds: limit.retryAfterSeconds,
        }),
        rateLimitedLocally: true,
      },
      {
        status,
        ...(limit.retryAfterSeconds
          ? { headers: { "Retry-After": String(limit.retryAfterSeconds) } }
          : {}),
      }
    );
  }

  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
  try {
    const pinata = new PinataSDK({ pinataJwt });
    const url = await Promise.race([
      pinata.upload.public.createSignedURL({
        expires: SIGNED_URL_EXPIRES_SECONDS,
        maxFileSize: MAX_IMAGE_UPLOAD_BYTES,
        mimeTypes: [...ALLOWED_IMAGE_MIME_TYPES],
      }),
      new Promise<never>((_, reject) => {
        timeoutHandle = setTimeout(() => {
          reject(new Error("PINATA_SIGN_TIMEOUT"));
        }, PINATA_SIGN_TIMEOUT_MS);
      }),
    ]);
    return Response.json({ url }, { status: 200 });
  } catch (err: unknown) {
    const timedOut =
      err instanceof Error && err.message === "PINATA_SIGN_TIMEOUT";
    return Response.json(
      {
        error: timedOut
          ? "IPFS upload service timed out. Please try again."
          : "Could not prepare IPFS upload. Please try again.",
      },
      { status: timedOut ? 504 : 502 }
    );
  } finally {
    if (timeoutHandle !== undefined) {
      clearTimeout(timeoutHandle);
    }
  }
}
