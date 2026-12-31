import { isValidMinaAddress } from "./validation.ts";

export const CLASSIC_MIGRATION_ACTION = "classic:migrate";
export const CLASSIC_MIGRATION_TITLE =
  "Migrate your Classic MinaNFT collection to Mesa";
export const CLASSIC_MIGRATION_SUBTITLE =
  "Tell us how to reach you, and we will contact you to discuss the migration. Nothing is migrated without your agreement.";
export const CLASSIC_MIGRATION_SUPPORT_EMAIL = "support@minanft.io";
export const CLASSIC_MIGRATION_SUPPORT_SUBJECT =
  "Classic MinaNFT collection migration";
export const CLASSIC_MIGRATION_SUCCESS_TITLE =
  "Request sent. We will contact you.";
export const CLASSIC_MIGRATION_DISMISS_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const CLASSIC_MIGRATION_SIGNATURE_TTL_MS = 60 * 60 * 1000;

const MAX_COLLECTIONS_PER_CREATOR = 50;
const MAX_COLLECTION_NAME_LENGTH = 128;
const MAX_EMAIL_LENGTH = 254;
const MAX_HANDLE_LENGTH = 100;
const EMAIL_RE =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

function hasControlChars(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

export interface ClassicMigrationContactsInput {
  email: string;
  discord: string;
  telegram: string;
}

export interface ClassicMigrationContactsNormalized {
  email?: string;
  discord?: string;
  telegram?: string;
}

export function classicMigrationSupportMailto(collections?: readonly string[]): string {
  const suffix =
    collections && collections.length > 0
      ? `: ${collections.join(", ")}`
      : "";
  const subject = encodeURIComponent(
    `${CLASSIC_MIGRATION_SUPPORT_SUBJECT}${suffix}`
  );
  return `mailto:${CLASSIC_MIGRATION_SUPPORT_EMAIL}?subject=${subject}`;
}

/**
 * Parses `CLASSIC_CREATORS` (`{"<address>":["<collection>", ...]}`).
 * Identical on devnet and mainnet. Missing, empty, or invalid JSON returns
 * an empty map without ever throwing or revealing the raw value.
 */
export function parseClassicCreators(
  raw: string | undefined
): ReadonlyMap<string, readonly string[]> {
  const empty = new Map<string, readonly string[]>();
  if (typeof raw !== "string") return empty;
  const trimmed = raw.trim();
  if (!trimmed) return empty;

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return empty;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return empty;
  }

  const map = new Map<string, readonly string[]>();
  for (const [address, value] of Object.entries(
    parsed as Record<string, unknown>
  )) {
    if (!isValidMinaAddress(address) || !Array.isArray(value)) continue;
    const names: string[] = [];
    const seen = new Set<string>();
    for (const item of value) {
      if (typeof item !== "string") continue;
      const clean = item.trim();
      if (
        !clean ||
        clean.length > MAX_COLLECTION_NAME_LENGTH ||
        hasControlChars(clean)
      ) {
        continue;
      }
      if (!seen.has(clean)) {
        seen.add(clean);
        names.push(clean);
      }
      if (names.length >= MAX_COLLECTIONS_PER_CREATOR) break;
    }
    if (names.length > 0) {
      map.set(address, names);
    }
  }
  return map;
}

export function validateClassicMigrationContacts(
  input: ClassicMigrationContactsInput
):
  | { ok: true; contacts: ClassicMigrationContactsNormalized }
  | { ok: false; error: string } {
  const email = input.email.trim();
  const discord = input.discord.trim();
  const telegram = input.telegram.trim();

  if (!email && !discord && !telegram) {
    return {
      ok: false,
      error: "Please enter at least one contact method (e-mail, Discord, or Telegram).",
    };
  }
  if (email) {
    if (hasControlChars(email) || email.length > MAX_EMAIL_LENGTH || !EMAIL_RE.test(email)) {
      return { ok: false, error: "Please enter a valid e-mail address." };
    }
  }
  if (discord) {
    if (hasControlChars(discord)) {
      return { ok: false, error: "Discord handle contains invalid characters." };
    }
    if (discord.length > MAX_HANDLE_LENGTH) {
      return { ok: false, error: "Discord handle is too long." };
    }
  }
  if (telegram) {
    if (hasControlChars(telegram)) {
      return { ok: false, error: "Telegram handle contains invalid characters." };
    }
    if (telegram.length > MAX_HANDLE_LENGTH) {
      return { ok: false, error: "Telegram handle is too long." };
    }
  }

  return {
    ok: true,
    contacts: {
      ...(email ? { email } : {}),
      ...(discord ? { discord } : {}),
      ...(telegram ? { telegram } : {}),
    },
  };
}

export function buildClassicMigrationMessage(params: {
  chain: "mina:mainnet" | "mina:devnet";
  creatorAddress: string;
  contacts: ClassicMigrationContactsNormalized;
  expiry: number;
}): string {
  if (!isValidMinaAddress(params.creatorAddress)) {
    throw new Error("A valid Mina creator address is required.");
  }
  if (!Number.isSafeInteger(params.expiry) || params.expiry <= 0) {
    throw new Error("A valid signature expiry timestamp is required.");
  }
  return JSON.stringify({
    action: CLASSIC_MIGRATION_ACTION,
    chain: params.chain,
    creatorAddress: params.creatorAddress,
    ...(params.contacts.email ? { email: params.contacts.email } : {}),
    ...(params.contacts.discord ? { discord: params.contacts.discord } : {}),
    ...(params.contacts.telegram ? { telegram: params.contacts.telegram } : {}),
    expiry: params.expiry,
  });
}

export function serializeClassicMigrationSignature(params: {
  message: string;
  expiry: number;
  publicKey: string;
  field: string;
  scalar: string;
}): string {
  if (!isValidMinaAddress(params.publicKey)) {
    throw new Error("A valid signer public key is required.");
  }
  if (!Number.isSafeInteger(params.expiry) || params.expiry <= 0) {
    throw new Error("A valid signature expiry timestamp is required.");
  }
  if (!params.field.trim() || !params.scalar.trim()) {
    throw new Error("A complete wallet signature is required.");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(params.message);
  } catch {
    throw new Error("Signed migration message must be valid JSON.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Signed migration message must be a JSON object.");
  }
  const obj = parsed as Record<string, unknown>;
  if (obj.action !== CLASSIC_MIGRATION_ACTION) {
    throw new Error("Signed migration message has an unexpected action.");
  }
  if (obj.creatorAddress !== params.publicKey) {
    throw new Error("Signed migration message address mismatch.");
  }
  if (obj.expiry !== params.expiry) {
    throw new Error("Signed migration message expiry mismatch.");
  }
  return JSON.stringify({
    data: params.message,
    field: params.field.trim(),
    scalar: params.scalar.trim(),
    expiry: params.expiry,
    publicKey: params.publicKey,
  });
}

export function formatClassicCollectionsLabel(
  collections: readonly string[]
): string {
  return collections.length > 1 ? "Your collections" : "Your collection";
}

export function formatClassicCollectionsSummary(
  collections: readonly string[]
): string {
  if (collections.length === 0) return "";
  if (collections.length === 1) return `Collection: ${collections[0]}`;
  return `Collections (${collections.length}): ${collections.join(", ")}`;
}

export function dismissedStorageKey(address: string): string {
  return `minanft:classic-migration-dismissed:${address}`;
}

export function sentStorageKey(address: string): string {
  return `minanft:classic-migration-sent:${address}`;
}

export function isDismissalActive(
  rawValue: string | null | undefined,
  now = Date.now()
): boolean {
  if (!rawValue) return false;
  const ts = Number(rawValue);
  if (!Number.isFinite(ts) || ts <= 0) return false;
  return now - ts < CLASSIC_MIGRATION_DISMISS_TTL_MS;
}

export async function handleClassicCreatorRouteRequest(params: {
  request: Request;
  maxRequestBytes?: number;
  checkLimit: () => Promise<{ allowed: boolean }>;
  readBody: (
    request: Request,
    maxBytes: number
  ) => Promise<
    { ok: true; text: string } | { ok: false; reason: string }
  >;
  lookupCollections: (address: string) => string[];
}): Promise<Response> {
  const {
    request,
    maxRequestBytes = 512,
    checkLimit,
    readBody,
    lookupCollections,
  } = params;

  const limit = await checkLimit();
  if (!limit.allowed) {
    return Response.json(
      { success: false, error: "Too many requests. Please try again shortly." },
      { status: 429, headers: { "Cache-Control": "no-store" } }
    );
  }

  const read = await readBody(request, maxRequestBytes);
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

  const address = (body as Record<string, unknown>).address;
  if (!isValidMinaAddress(address)) {
    return Response.json(
      { success: false, error: "Invalid Mina address." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const collections = lookupCollections(address);
  return Response.json(
    { success: true, collections },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
