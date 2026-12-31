import { getChain } from "@/lib/chain";
import { CLASSIC_MIGRATION_SUPPORT_EMAIL } from "@/lib/classic-migration";
import { getClassicCreatorCollectionsForAddress } from "@/lib/server/classic-creators";
import { readBoundedRequestText } from "@/lib/server/http-body";
import { checkRateLimit } from "@/lib/server/rate-limit";
import { isValidMinaAddress } from "@/lib/validation";

const MAX_REQUEST_BYTES = 8192;
const BACKEND_TIMEOUT_MS = 15_000;

function resolveApiBaseUrl(chain: "mina:mainnet" | "mina:devnet"): string {
  const custom = process.env.MINATOKENS_API_URL?.trim();
  if (custom) return custom.replace(/\/+$/, "");
  return chain === "mina:devnet"
    ? "https://devnet.minatokens.com/api/v1"
    : "https://minatokens.com/api/v1";
}

function extractSignerPublicKey(signature: unknown): string | undefined {
  if (typeof signature !== "string" || signature.length > 4096) {
    return undefined;
  }
  try {
    const parsed = JSON.parse(signature) as Record<string, unknown>;
    if (
      parsed &&
      typeof parsed === "object" &&
      !Array.isArray(parsed) &&
      typeof parsed.publicKey === "string" &&
      isValidMinaAddress(parsed.publicKey)
    ) {
      return parsed.publicKey;
    }
  } catch {
    // invalid signature JSON
  }
  return undefined;
}

export async function POST(request: Request): Promise<Response> {
  const limit = await checkRateLimit("api:send");
  if (!limit.allowed) {
    return Response.json(
      {
        success: false,
        error: "Too many requests. Please try again later.",
      },
      { status: 429, headers: { "Cache-Control": "no-store" } }
    );
  }

  const read = await readBoundedRequestText(request, MAX_REQUEST_BYTES);
  if (!read.ok) {
    return Response.json(
      {
        success: false,
        error:
          read.reason === "too_large"
            ? "Request body is too large."
            : "Invalid request body.",
      },
      {
        status: read.reason === "too_large" ? 413 : 400,
        headers: { "Cache-Control": "no-store" },
      }
    );
  }

  let body: unknown;
  try {
    body = JSON.parse(read.text);
  } catch {
    return Response.json(
      { success: false, error: "Invalid JSON payload." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return Response.json(
      { success: false, error: "Invalid payload." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const signature = (body as Record<string, unknown>).signature;
  const publicKey = extractSignerPublicKey(signature);
  if (!publicKey) {
    return Response.json(
      { success: false, error: "Invalid wallet signature." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const localCollections = getClassicCreatorCollectionsForAddress(publicKey);
  if (localCollections.length === 0) {
    return Response.json(
      {
        success: false,
        error: "This wallet is not listed as a classic collection creator.",
      },
      { status: 403, headers: { "Cache-Control": "no-store" } }
    );
  }

  const apiKey = process.env.MINATOKENS_JWT_KEY?.trim();
  if (!apiKey) {
    return Response.json(
      {
        success: false,
        error: `Could not send the request right now. Please write to ${CLASSIC_MIGRATION_SUPPORT_EMAIL}.`,
      },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  const endpoint = `${resolveApiBaseUrl(getChain())}/nft/migration/request`;
  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
      },
      body: JSON.stringify({ signature }),
      signal: AbortSignal.timeout(BACKEND_TIMEOUT_MS),
    });

    const data = (await res.json().catch(() => undefined)) as
      | { submitted?: boolean; error?: string }
      | undefined;

    if (res.ok && data?.submitted) {
      return Response.json(
        { success: true },
        { status: 200, headers: { "Cache-Control": "no-store" } }
      );
    }

    const safeError =
      res.status >= 500
        ? `Could not send the request. Please write to ${CLASSIC_MIGRATION_SUPPORT_EMAIL}.`
        : typeof data?.error === "string" && data.error.length <= 200
          ? data.error
          : `Could not send the request. Please write to ${CLASSIC_MIGRATION_SUPPORT_EMAIL}.`;

    return Response.json(
      { success: false, error: safeError },
      { status: res.status >= 400 ? res.status : 502, headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return Response.json(
      {
        success: false,
        error: `Could not reach the server. Please write to ${CLASSIC_MIGRATION_SUPPORT_EMAIL}.`,
      },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }
}
