export const ALLOWED_IMAGE_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
] as const;

export type AllowedImageMimeType = (typeof ALLOWED_IMAGE_MIME_TYPES)[number];

export const MAX_IMAGE_UPLOAD_BYTES = 5 * 1024 * 1024;
export const MAX_CLIENT_LOG_BODY_BYTES = 4096;
export const MAX_COLLECTIONS_PER_TX_QUERY = 20;
export const MAX_FAVORITE_IDS_PER_QUERY = 100;
export const MAX_ALGOLIA_HITS_PER_PAGE = 100;
export const MAX_FIELD_STRING_BYTES = 30;
export const MAX_SYMBOL_BYTES = 6;

const MINA_ADDRESS_RE = /^B62[1-9A-HJ-NP-Za-km-z]{52}$/;
const IPFS_CID_V0_RE = /^Qm[1-9A-HJ-NP-Za-km-z]{44}$/;
const IPFS_CID_V1_RE = /^b[a-z2-7]{58,128}$/i;
const GA_ID_RE = /^G-[A-Z0-9]+$/;
const DATA_IMAGE_RE = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/;

export function isValidMinaAddress(value: unknown): value is string {
  return typeof value === "string" && MINA_ADDRESS_RE.test(value);
}

export function isValidFavoriteObjectId(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const parts = value.split(".");
  return (
    parts.length === 2 &&
    isValidMinaAddress(parts[0]) &&
    isValidMinaAddress(parts[1])
  );
}

export function isValidIpfsCid(value: unknown): value is string {
  if (typeof value !== "string") return false;
  return IPFS_CID_V0_RE.test(value) || IPFS_CID_V1_RE.test(value);
}

export function isValidGoogleAnalyticsId(value: unknown): value is string {
  return typeof value === "string" && GA_ID_RE.test(value);
}

export function isAllowedImageMimeType(
  value: unknown
): value is AllowedImageMimeType {
  return (
    typeof value === "string" &&
    (ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(value)
  );
}

export function detectImageMimeFromHeader(
  bytes: readonly number[] | Uint8Array
): AllowedImageMimeType | null {
  if (bytes.length < 3) return null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }

  // GIF87a or GIF89a
  if (
    bytes.length >= 6 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  ) {
    return "image/gif";
  }

  // WebP: RIFF....WEBP
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }

  return null;
}

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (
      code <= 0x1f ||
      (code >= 0x7f && code <= 0x9f) ||
      code === 0x2028 ||
      code === 0x2029
    ) {
      return true;
    }
  }
  return false;
}

export function toSafeHttpsUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return null;
    if (!parsed.hostname) return null;
    if (parsed.username !== "" || parsed.password !== "") return null;
    return parsed.href;
  } catch {
    return null;
  }
}

export function isAllowedPinataIpfsUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 2048) return false;
  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol !== "https:" ||
      parsed.hostname !== "gateway.pinata.cloud" ||
      parsed.port !== "" ||
      parsed.username !== "" ||
      parsed.password !== "" ||
      parsed.search !== "" ||
      parsed.hash !== ""
    ) {
      return false;
    }
    if (!parsed.pathname.startsWith("/ipfs/")) return false;
    const lowerPath = parsed.pathname.toLowerCase();
    if (
      lowerPath.includes("..") ||
      lowerPath.includes("%2e") ||
      lowerPath.includes("%2f") ||
      lowerPath.includes("%5c") ||
      lowerPath.includes("\\")
    ) {
      return false;
    }
    const rest = parsed.pathname.slice("/ipfs/".length);
    const segments = rest.split("/");
    const cid = segments[0] ?? "";
    if (!isValidIpfsCid(cid)) return false;
    return segments.every((seg) => seg.length > 0 && seg !== "." && seg !== "..");
  } catch {
    return false;
  }
}

const LOCAL_IMG_PATH_RE = /^\/img\/[A-Za-z0-9._/-]+$/;

export type NftImageResolution =
  | { mode: "next"; url: string }
  | { mode: "unoptimized"; url: string }
  | { mode: "placeholder" };

const MAX_LOCAL_DATA_IMAGE_CHARS = 7 * 1024 * 1024;

export function resolveNftImageSource(
  src: unknown,
  options: { allowLocalPreview?: boolean } = {}
): NftImageResolution {
  if (typeof src !== "string") return { mode: "placeholder" };
  const trimmed = src.trim();
  if (!trimmed) return { mode: "placeholder" };

  if (options.allowLocalPreview) {
    if (trimmed.length <= 2048 && trimmed.startsWith("blob:")) {
      return { mode: "unoptimized", url: trimmed };
    }
    if (
      trimmed.length <= MAX_LOCAL_DATA_IMAGE_CHARS &&
      DATA_IMAGE_RE.test(trimmed)
    ) {
      return { mode: "unoptimized", url: trimmed };
    }
  }

  if (trimmed.length > 2048) return { mode: "placeholder" };

  // Restrict same-origin paths strictly to static assets under /img/
  if (
    LOCAL_IMG_PATH_RE.test(trimmed) &&
    !trimmed.includes("..") &&
    !hasControlChars(trimmed)
  ) {
    return { mode: "next", url: trimmed };
  }

  if (isAllowedPinataIpfsUrl(trimmed)) {
    return { mode: "next", url: new URL(trimmed).href };
  }

  return { mode: "placeholder" };
}

function parseIpv4(value: string): string | null {
  const parts = value.split(".");
  if (parts.length !== 4) return null;
  const octets: number[] = [];
  for (const part of parts) {
    if (!/^(0|[1-9][0-9]{0,2})$/.test(part)) return null;
    const num = Number(part);
    if (!Number.isInteger(num) || num < 0 || num > 255) return null;
    octets.push(num);
  }
  return octets.join(".");
}

function expandIpv6(value: string): string[] | null {
  // Strip optional IPv6 zone index (e.g. %eth0)
  const zoneIdx = value.indexOf("%");
  const clean = (zoneIdx >= 0 ? value.slice(0, zoneIdx) : value).toLowerCase();
  if (!clean.includes(":")) return null;

  // Handle IPv4 tail inside IPv6 (e.g. ::ffff:192.0.2.1)
  let work = clean;
  if (work.includes(".")) {
    const lastColon = work.lastIndexOf(":");
    const ipv4Tail = parseIpv4(work.slice(lastColon + 1));
    if (!ipv4Tail) return null;
    const octets = ipv4Tail.split(".").map(Number);
    const hi = ((octets[0] ?? 0) << 8) | (octets[1] ?? 0);
    const lo = ((octets[2] ?? 0) << 8) | (octets[3] ?? 0);
    work = `${work.slice(0, lastColon + 1)}${hi.toString(16)}:${lo.toString(16)}`;
  }

  const doubleColonParts = work.split("::");
  if (doubleColonParts.length > 2) return null;

  const parseGroups = (segment: string): string[] | null => {
    if (segment === "") return [];
    const groups = segment.split(":");
    const out: string[] = [];
    for (const g of groups) {
      if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
      out.push(g.padStart(4, "0"));
    }
    return out;
  };

  if (doubleColonParts.length === 1) {
    const groups = parseGroups(doubleColonParts[0] ?? "");
    if (groups?.length !== 8) return null;
    return groups;
  }

  const left = parseGroups(doubleColonParts[0] ?? "");
  const right = parseGroups(doubleColonParts[1] ?? "");
  if (!left || !right) return null;
  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;
  return [...left, ...Array<string>(missing).fill("0000"), ...right];
}

export interface IpLimitKeys {
  primaryKey: string;
  ipv6SiteKey: string | null;
}

export function extractIpLimitKeys(
  rawIp: string | null | undefined
): IpLimitKeys {
  if (typeof rawIp !== "string") {
    return { primaryKey: "ip:unknown", ipv6SiteKey: null };
  }
  let trimmed = rawIp.trim();
  if (!trimmed || trimmed.length > 128) {
    return { primaryKey: "ip:unknown", ipv6SiteKey: null };
  }
  if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
    trimmed = trimmed.slice(1, -1);
  }

  const ipv4 = parseIpv4(trimmed);
  if (ipv4) {
    return { primaryKey: `ip4:${ipv4}`, ipv6SiteKey: null };
  }

  const groups = expandIpv6(trimmed);
  if (!groups) {
    return { primaryKey: "ip:unknown", ipv6SiteKey: null };
  }

  // Map IPv4-mapped IPv6 addresses (::ffff:a.b.c.d) to their IPv4 bucket
  if (
    groups[0] === "0000" &&
    groups[1] === "0000" &&
    groups[2] === "0000" &&
    groups[3] === "0000" &&
    groups[4] === "0000" &&
    groups[5] === "ffff"
  ) {
    const hi = Number.parseInt(groups[6] ?? "0", 16);
    const lo = Number.parseInt(groups[7] ?? "0", 16);
    const mappedV4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
    return { primaryKey: `ip4:${mappedV4}`, ipv6SiteKey: null };
  }

  const prefix64 = `${groups[0]}:${groups[1]}:${groups[2]}:${groups[3]}`;
  const prefix48 = `${groups[0]}:${groups[1]}:${groups[2]}`;
  return {
    primaryKey: `ip6_64:${prefix64}`,
    ipv6SiteKey: `ip6_48:${prefix48}`,
  };
}

export interface SanitizedClientLogEntry {
  level: "warn" | "error";
  event: string;
  path?: string;
  chainId?: "mina:mainnet" | "mina:devnet";
  code?: string;
  message?: string;
}

function cleanLogString(value: unknown, maxLen: number): string | undefined {
  if (typeof value !== "string") return undefined;
  let out = "";
  let prevSpace = false;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (
      code <= 0x1f ||
      (code >= 0x7f && code <= 0x9f) ||
      code === 0x2028 ||
      code === 0x2029
    ) {
      if (!prevSpace) {
        out += " ";
        prevSpace = true;
      }
    } else {
      out += value[i];
      prevSpace = false;
    }
  }
  const cleaned = out.trim();
  if (!cleaned) return undefined;
  return cleaned.slice(0, maxLen);
}

export function sanitizeClientLogEntry(
  raw: unknown
): SanitizedClientLogEntry | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;

  const level = record.level;
  if (level !== "warn" && level !== "error") return null;

  const event = cleanLogString(record.event, 80);
  if (!event) return null;

  const entry: SanitizedClientLogEntry = { level, event };

  const path = cleanLogString(record.path, 200);
  if (path) entry.path = path;

  const chainId = record.chainId;
  if (chainId === "mina:mainnet" || chainId === "mina:devnet") {
    entry.chainId = chainId;
  }

  const code = cleanLogString(record.code, 64);
  if (code) entry.code = code;

  const message = cleanLogString(record.message, 500);
  if (message) entry.message = message;

  return entry;
}

export function parsePositivePriceString(
  raw: string,
  maxDecimals = 3
): { valid: true; value: number } | { valid: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: false, error: "Enter a price in MINA." };
  }
  const decimalPattern = new RegExp(
    `^(?:0|[1-9][0-9]*)(?:\\.[0-9]{1,${maxDecimals}})?$`
  );
  if (!decimalPattern.test(trimmed)) {
    return {
      valid: false,
      error: `Enter a valid number with at most ${maxDecimals} decimal places.`,
    };
  }
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value <= 0) {
    return { valid: false, error: "Price must be greater than 0." };
  }
  return { valid: true, value };
}

export function sanitizeTextInput(
  value: unknown,
  maxLen: number
): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed.length > maxLen) return null;
  return trimmed;
}

export function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

export type FieldByteValidationResult =
  | { valid: true; trimmed: string; byteLength: number }
  | { valid: false; byteLength: number; error: string };

export function validateFieldByteLength(
  value: unknown,
  fieldLabel: string,
  maxBytes = MAX_FIELD_STRING_BYTES,
  options: { rejectOuterWhitespace?: boolean } = {}
): FieldByteValidationResult {
  if (typeof value !== "string") {
    return { valid: false, byteLength: 0, error: `Enter a ${fieldLabel}.` };
  }
  if (!value.isWellFormed()) {
    return {
      valid: false,
      byteLength: utf8ByteLength(value),
      error: `The ${fieldLabel} contains invalid Unicode characters.`,
    };
  }
  if (hasControlChars(value)) {
    return {
      valid: false,
      byteLength: utf8ByteLength(value),
      error: `The ${fieldLabel} contains invalid control characters.`,
    };
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return { valid: false, byteLength: 0, error: `Enter a ${fieldLabel}.` };
  }
  if (options.rejectOuterWhitespace && value !== trimmed) {
    return {
      valid: false,
      byteLength: utf8ByteLength(value),
      error: `The ${fieldLabel} cannot start or end with spaces.`,
    };
  }
  const byteLength = utf8ByteLength(trimmed);
  if (byteLength > maxBytes) {
    return {
      valid: false,
      byteLength,
      error: `The ${fieldLabel} is too long: ${byteLength} of ${maxBytes} bytes. Letters outside the Latin alphabet need 2 to 4 bytes.`,
    };
  }
  return { valid: true, trimmed, byteLength };
}

export function truncateUtf8Bytes(value: string, maxBytes: number): string {
  if (maxBytes <= 0 || value.length === 0) return "";
  const safeValue = value.isWellFormed() ? value : value.toWellFormed();
  const encoder = new TextEncoder();
  if (encoder.encode(safeValue).byteLength <= maxBytes) return safeValue;
  let result = "";
  let usedBytes = 0;
  for (const ch of safeValue) {
    const chBytes = encoder.encode(ch).byteLength;
    if (usedBytes + chBytes > maxBytes) break;
    result += ch;
    usedBytes += chBytes;
  }
  return result;
}
