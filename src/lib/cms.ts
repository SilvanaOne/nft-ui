import type { CmsnftData } from "@silvana-one/api";
import {
  type LaunchCollectionData,
  buildNftDataPayload,
  validateNftPermissionsCombination,
} from "./token.ts";
import {
  MAX_FIELD_STRING_BYTES,
  MAX_SYMBOL_BYTES,
  isValidMinaAddress,
  toSafeHttpsUrl,
  validateFieldByteLength,
} from "./validation.ts";

export function cmsStoreNFT(params: {
  data: LaunchCollectionData;
}):
  | {
      success: true;
      nft: CmsnftData;
    }
  | {
      success: false;
      error: string;
    } {
  const { data } = params;
  if (data.mintType !== "nft") {
    return {
      success: false,
      error: "Invalid mint type, please deploy as a collection first.",
    };
  }
  const safeImage = toSafeHttpsUrl(data.imageURL);
  if (!safeImage) {
    return {
      success: false,
      error: "A valid HTTPS image URL is required.",
    };
  }
  if (!isValidMinaAddress(data.collectionAddress)) {
    return {
      success: false,
      error: "A valid collection address is required.",
    };
  }
  const nameCheck = validateFieldByteLength(
    data.name,
    "name",
    MAX_FIELD_STRING_BYTES
  );
  if (!nameCheck.valid) {
    return {
      success: false,
      error: nameCheck.error,
    };
  }
  const symbolCheck = validateFieldByteLength(
    data.symbol,
    "symbol",
    MAX_SYMBOL_BYTES
  );
  if (!symbolCheck.valid) {
    return {
      success: false,
      error: symbolCheck.error,
    };
  }
  const normalizedTraits: {
    key: string;
    value: string;
    isPrivate: boolean;
    type: "string";
  }[] = [];
  for (const trait of data.traits) {
    const keyCheck = validateFieldByteLength(
      trait.key,
      "trait key",
      MAX_FIELD_STRING_BYTES
    );
    if (!keyCheck.valid) {
      return { success: false, error: keyCheck.error };
    }
    const valCheck = validateFieldByteLength(
      trait.value,
      "trait value",
      MAX_FIELD_STRING_BYTES
    );
    if (!valCheck.valid) {
      return { success: false, error: valCheck.error };
    }
    normalizedTraits.push({
      key: keyCheck.trimmed,
      value: valCheck.trimmed,
      isPrivate: Boolean(trait.isPrivate),
      type: "string",
    });
  }

  // D1: Always serialize all explicit permission booleans as a plain Flight-safe object (no class instances)
  const plainNftData = buildNftDataPayload({
    nftPermissions: data.nftPermissions,
  });
  const permCheck = validateNftPermissionsCombination(plainNftData);
  if (!permCheck.valid) {
    return { success: false, error: permCheck.error };
  }

  const cmsNft: CmsnftData = {
    collectionAddress: data.collectionAddress,
    symbol: symbolCheck.trimmed,
    name: nameCheck.trimmed,
    ...(data.description ? { description: data.description } : {}),
    imageURL: safeImage,
    traits: normalizedTraits,
    nftData: plainNftData,
  };

  return {
    success: true,
    nft: cmsNft,
  };
}

export const CMS_READ_SIGNATURE_TTL_MS = 60 * 60 * 1000;
export const CMS_READ_SIGNATURE_MAX_TTL_MS = 24 * 60 * 60 * 1000;
export const CMS_READ_SIGNATURE_BUFFER_MS = 30 * 1000;

export interface CachedCmsReadSignature {
  account: string;
  collectionAddress: string;
  expiry: number;
  signature: string;
}

export function buildCmsReadMessage(params: {
  collectionAddress: string;
  expiry: number;
}): string {
  if (!isValidMinaAddress(params.collectionAddress)) {
    throw new Error("A valid collection address is required.");
  }
  if (!Number.isSafeInteger(params.expiry) || params.expiry <= 0) {
    throw new Error("A valid signature expiry timestamp is required.");
  }
  return JSON.stringify({
    collectionAddress: params.collectionAddress,
    expiry: params.expiry,
  });
}

export function serializeCmsReadSignature(params: {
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
  if (
    typeof params.field !== "string" ||
    params.field.trim().length === 0 ||
    typeof params.scalar !== "string" ||
    params.scalar.trim().length === 0
  ) {
    throw new Error("A complete wallet signature (field and scalar) is required.");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(params.message);
  } catch {
    throw new Error("Signed draft-read message must be valid JSON.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Signed draft-read message must be a JSON object.");
  }
  const obj = parsed as Record<string, unknown>;
  if (obj.action !== undefined) {
    throw new Error("Signed draft-read message must not specify an action.");
  }
  if (!isValidMinaAddress(obj.collectionAddress)) {
    throw new Error("Signed draft-read message has an invalid collection address.");
  }
  if (obj.expiry !== params.expiry) {
    throw new Error("Signed draft-read message expiry must match envelope expiry.");
  }
  return JSON.stringify({
    data: params.message,
    field: params.field.trim(),
    scalar: params.scalar.trim(),
    expiry: params.expiry,
    publicKey: params.publicKey,
  });
}

export function isCmsReadSignatureValidFor(
  cached: CachedCmsReadSignature | null,
  account: string | undefined,
  collectionAddress: string | undefined,
  now = Date.now()
): cached is CachedCmsReadSignature {
  return Boolean(
    cached &&
      account &&
      collectionAddress &&
      cached.account === account &&
      cached.collectionAddress === collectionAddress &&
      cached.expiry > now + CMS_READ_SIGNATURE_BUFFER_MS
  );
}

export function validateCmsReadSignatureEnvelope(params: {
  signature: unknown;
  collectionAddress: string;
  now?: number;
}): { valid: true } | { valid: false; expired?: boolean; error: string } {
  const now = params.now ?? Date.now();
  if (!isValidMinaAddress(params.collectionAddress)) {
    return {
      valid: false,
      error: "Invalid collection address.",
    };
  }
  if (typeof params.signature !== "string" || params.signature.trim().length === 0) {
    return {
      valid: false,
      error: "A wallet signature is required to view saved drafts.",
    };
  }
  let envelope: unknown;
  try {
    envelope = JSON.parse(params.signature);
  } catch {
    return {
      valid: false,
      error: "Invalid draft-read signature format.",
    };
  }
  if (!envelope || typeof envelope !== "object" || Array.isArray(envelope)) {
    return {
      valid: false,
      error: "Invalid draft-read signature format.",
    };
  }
  const envObj = envelope as Record<string, unknown>;
  if (
    typeof envObj.data !== "string" ||
    typeof envObj.expiry !== "number" ||
    !Number.isSafeInteger(envObj.expiry) ||
    envObj.expiry <= 0 ||
    !isValidMinaAddress(envObj.publicKey)
  ) {
    return {
      valid: false,
      error: "Invalid draft-read signature payload.",
    };
  }
  if (
    typeof envObj.field !== "string" ||
    envObj.field.trim().length === 0 ||
    typeof envObj.scalar !== "string" ||
    envObj.scalar.trim().length === 0
  ) {
    return {
      valid: false,
      error: "Invalid draft-read signature fields.",
    };
  }
  let signedData: unknown;
  try {
    signedData = JSON.parse(envObj.data);
  } catch {
    return {
      valid: false,
      error: "Invalid signed draft-read message.",
    };
  }
  if (!signedData || typeof signedData !== "object" || Array.isArray(signedData)) {
    return {
      valid: false,
      error: "Invalid signed draft-read message.",
    };
  }
  const dataObj = signedData as Record<string, unknown>;
  if (dataObj.action !== undefined) {
    return {
      valid: false,
      error: "Signature is not authorized to view saved drafts.",
    };
  }
  if (dataObj.collectionAddress !== params.collectionAddress) {
    return {
      valid: false,
      error: "Signature does not match the selected collection.",
    };
  }
  if (dataObj.expiry !== envObj.expiry) {
    return {
      valid: false,
      error: "Signature expiry mismatch.",
    };
  }
  if (envObj.expiry <= now) {
    return {
      valid: false,
      expired: true,
      error: "Your signature to view saved drafts has expired. Please sign again.",
    };
  }
  if (envObj.expiry > now + CMS_READ_SIGNATURE_MAX_TTL_MS) {
    return {
      valid: false,
      error: "Signature expiry exceeds the 24-hour maximum.",
    };
  }
  return { valid: true };
}

const MAX_JSON_COMPARE_DEPTH = 32;

function isPlainJsonObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function deepEqualJson(a: unknown, b: unknown, depth = 0): boolean {
  if (depth > MAX_JSON_COMPARE_DEPTH) return false;
  if (a === b) return true;
  if (
    a === null ||
    b === null ||
    typeof a !== "object" ||
    typeof b !== "object"
  ) {
    return false;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
      return false;
    }
    for (let i = 0; i < a.length; i += 1) {
      if (!deepEqualJson(a[i], b[i], depth + 1)) return false;
    }
    return true;
  }
  if (!isPlainJsonObject(a) || !isPlainJsonObject(b)) {
    return false;
  }
  const keysA = Object.keys(a).filter((k) => a[k] !== undefined);
  const keysB = Object.keys(b).filter((k) => b[k] !== undefined);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (key === "__proto__") return false;
    if (!Object.hasOwn(b, key) || b[key] === undefined) return false;
    if (!deepEqualJson(a[key], b[key], depth + 1)) return false;
  }
  return true;
}

export function validateCmsStoreSignatureEnvelope(params: {
  signature: unknown;
  collectionAddress: string;
  nftName: string;
  nft?: CmsnftData;
  now?: number;
}): { valid: true } | { valid: false; expired?: boolean; error: string } {
  const now = params.now ?? Date.now();
  if (!isValidMinaAddress(params.collectionAddress)) {
    return {
      valid: false,
      error: "Invalid collection address.",
    };
  }
  if (typeof params.nftName !== "string" || params.nftName.length === 0) {
    return {
      valid: false,
      error: "Invalid draft NFT name.",
    };
  }
  if (
    typeof params.signature !== "string" ||
    params.signature.trim().length === 0
  ) {
    return {
      valid: false,
      error: "A wallet signature is required to save a draft.",
    };
  }
  let envelope: unknown;
  try {
    envelope = JSON.parse(params.signature);
  } catch {
    return {
      valid: false,
      error: "Invalid draft signature format.",
    };
  }
  if (!envelope || typeof envelope !== "object" || Array.isArray(envelope)) {
    return {
      valid: false,
      error: "Invalid draft signature format.",
    };
  }
  const envObj = envelope as Record<string, unknown>;
  if (
    typeof envObj.data !== "string" ||
    typeof envObj.expiry !== "number" ||
    !Number.isSafeInteger(envObj.expiry) ||
    envObj.expiry <= 0 ||
    !isValidMinaAddress(envObj.publicKey)
  ) {
    return {
      valid: false,
      error: "Invalid draft signature payload.",
    };
  }
  if (
    typeof envObj.field !== "string" ||
    envObj.field.trim().length === 0 ||
    typeof envObj.scalar !== "string" ||
    envObj.scalar.trim().length === 0
  ) {
    return {
      valid: false,
      error: "Invalid draft signature fields.",
    };
  }
  let signedData: unknown;
  try {
    signedData = JSON.parse(envObj.data);
  } catch {
    return {
      valid: false,
      error: "Invalid signed draft message.",
    };
  }
  if (
    !signedData ||
    typeof signedData !== "object" ||
    Array.isArray(signedData)
  ) {
    return {
      valid: false,
      error: "Invalid signed draft message.",
    };
  }
  const dataObj = signedData as Record<string, unknown>;
  if (dataObj.action !== undefined) {
    return {
      valid: false,
      error: "Signature is not authorized to save drafts.",
    };
  }
  const signedNft = dataObj.nft;
  if (!signedNft || typeof signedNft !== "object" || Array.isArray(signedNft)) {
    return {
      valid: false,
      error: "Signed draft message must include the draft NFT.",
    };
  }
  const nftObj = signedNft as Record<string, unknown>;
  if (nftObj.collectionAddress !== params.collectionAddress) {
    return {
      valid: false,
      error: "Signature does not match the selected collection.",
    };
  }
  if (nftObj.name !== params.nftName) {
    return {
      valid: false,
      error: "Signature does not match the draft NFT.",
    };
  }
  if (params.nft !== undefined && !deepEqualJson(signedNft, params.nft)) {
    return {
      valid: false,
      error: "Signature does not match the draft NFT payload.",
    };
  }
  if (dataObj.expiry !== envObj.expiry) {
    return {
      valid: false,
      error: "Signature expiry mismatch.",
    };
  }
  if (envObj.expiry <= now) {
    return {
      valid: false,
      expired: true,
      error: "Your draft signature has expired. Please sign again.",
    };
  }
  if (envObj.expiry > now + CMS_READ_SIGNATURE_MAX_TTL_MS) {
    return {
      valid: false,
      error: "Signature expiry exceeds the 24-hour maximum.",
    };
  }
  return { valid: true };
}

export const CMS_DELETE_ACTION = "cms:delete" as const;

export interface SavedDraftEntry {
  id: string;
  cmsId?: number;
  nft: CmsnftData;
}

export function extractPositiveDraftId(value: unknown): number | undefined {
  return typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value > 0
    ? value
    : undefined;
}

export function parseCmsStoreReply(
  data: unknown
): { success: true; id?: number } | { success: false } {
  if (!isPlainJsonObject(data)) {
    return { success: false };
  }
  const obj = data as { success?: unknown; error?: unknown; id?: unknown };
  if ("success" in obj && obj.success !== true) {
    return { success: false };
  }
  const hasTruthyError =
    obj.error !== undefined &&
    obj.error !== null &&
    obj.error !== false &&
    (typeof obj.error !== "string" || obj.error.trim().length > 0);
  if (obj.success !== true && hasTruthyError) {
    return { success: false };
  }
  const id = extractPositiveDraftId(obj.id);
  return {
    success: true,
    ...(id !== undefined ? { id } : {}),
  };
}

export function extractDraftCmsId(nft: CmsnftData): number | undefined {
  return extractPositiveDraftId((nft as { id?: unknown }).id);
}

export function createSavedDraftEntry(params: {
  entryKey: string;
  nft: CmsnftData;
  storedId?: number;
}): SavedDraftEntry {
  const cmsId =
    extractPositiveDraftId(params.storedId) ?? extractDraftCmsId(params.nft);
  return {
    id: params.entryKey,
    ...(cmsId !== undefined ? { cmsId } : {}),
    nft: params.nft,
  };
}

export function toSavedDraftEntries(
  list: CmsnftData[],
  allocateKey: () => string
): SavedDraftEntry[] {
  return list.map((nft) =>
    createSavedDraftEntry({ entryKey: allocateKey(), nft })
  );
}

export interface CmsDeleteMessageParams {
  collectionAddress: string;
  id: number;
  nftName?: string;
  expiry: number;
}

export function buildCmsDeleteMessage(params: CmsDeleteMessageParams): string {
  if (!isValidMinaAddress(params.collectionAddress)) {
    throw new Error("A valid collection address is required.");
  }
  if (!Number.isSafeInteger(params.expiry) || params.expiry <= 0) {
    throw new Error("A valid signature expiry timestamp is required.");
  }
  const validId = extractPositiveDraftId(params.id);
  if (validId === undefined) {
    throw new Error("Draft ID must be a positive integer.");
  }
  let trimmedName: string | undefined;
  if (params.nftName !== undefined) {
    const nameCheck = validateFieldByteLength(
      params.nftName,
      "name",
      MAX_FIELD_STRING_BYTES
    );
    if (!nameCheck.valid) {
      throw new Error(nameCheck.error);
    }
    trimmedName = nameCheck.trimmed;
  }
  return JSON.stringify({
    action: CMS_DELETE_ACTION,
    collectionAddress: params.collectionAddress,
    id: validId,
    ...(trimmedName !== undefined ? { nftName: trimmedName } : {}),
    expiry: params.expiry,
  });
}

export function serializeCmsDeleteSignature(params: {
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
  if (
    typeof params.field !== "string" ||
    params.field.trim().length === 0 ||
    typeof params.scalar !== "string" ||
    params.scalar.trim().length === 0
  ) {
    throw new Error(
      "A complete wallet signature (field and scalar) is required."
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(params.message);
  } catch {
    throw new Error("Signed draft-delete message must be valid JSON.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Signed draft-delete message must be a JSON object.");
  }
  const obj = parsed as Record<string, unknown>;
  if (obj.action !== CMS_DELETE_ACTION) {
    throw new Error("Signed draft-delete message has an invalid action.");
  }
  if (!isValidMinaAddress(obj.collectionAddress)) {
    throw new Error(
      "Signed draft-delete message has an invalid collection address."
    );
  }
  if (extractPositiveDraftId(obj.id) === undefined) {
    throw new Error(
      "Signed draft-delete message must include a positive integer draft ID."
    );
  }
  if (
    obj.nftName !== undefined &&
    !validateFieldByteLength(obj.nftName, "name", MAX_FIELD_STRING_BYTES, {
      rejectOuterWhitespace: true,
    }).valid
  ) {
    throw new Error("Signed draft-delete message has an invalid NFT name.");
  }
  if (obj.expiry !== params.expiry) {
    throw new Error(
      "Signed draft-delete message expiry must match envelope expiry."
    );
  }
  return JSON.stringify({
    data: params.message,
    field: params.field.trim(),
    scalar: params.scalar.trim(),
    expiry: params.expiry,
    publicKey: params.publicKey,
  });
}

export function validateCmsDeleteSignatureEnvelope(params: {
  signature: unknown;
  collectionAddress: string;
  id: number;
  now?: number;
}): { valid: true } | { valid: false; expired?: boolean; error: string } {
  const now = params.now ?? Date.now();
  if (!isValidMinaAddress(params.collectionAddress)) {
    return {
      valid: false,
      error: "Invalid collection address.",
    };
  }
  const expectedId = extractPositiveDraftId(params.id);
  if (expectedId === undefined) {
    return {
      valid: false,
      error: "A valid draft ID is required to delete a saved draft.",
    };
  }
  if (
    typeof params.signature !== "string" ||
    params.signature.trim().length === 0
  ) {
    return {
      valid: false,
      error: "A wallet signature is required to delete a saved draft.",
    };
  }
  let envelope: unknown;
  try {
    envelope = JSON.parse(params.signature);
  } catch {
    return {
      valid: false,
      error: "Invalid draft-delete signature format.",
    };
  }
  if (!envelope || typeof envelope !== "object" || Array.isArray(envelope)) {
    return {
      valid: false,
      error: "Invalid draft-delete signature format.",
    };
  }
  const envObj = envelope as Record<string, unknown>;
  if (
    typeof envObj.data !== "string" ||
    typeof envObj.expiry !== "number" ||
    !Number.isSafeInteger(envObj.expiry) ||
    envObj.expiry <= 0 ||
    !isValidMinaAddress(envObj.publicKey)
  ) {
    return {
      valid: false,
      error: "Invalid draft-delete signature payload.",
    };
  }
  if (
    typeof envObj.field !== "string" ||
    envObj.field.trim().length === 0 ||
    typeof envObj.scalar !== "string" ||
    envObj.scalar.trim().length === 0
  ) {
    return {
      valid: false,
      error: "Invalid draft-delete signature fields.",
    };
  }
  let signedData: unknown;
  try {
    signedData = JSON.parse(envObj.data);
  } catch {
    return {
      valid: false,
      error: "Invalid signed draft-delete message.",
    };
  }
  if (
    !signedData ||
    typeof signedData !== "object" ||
    Array.isArray(signedData)
  ) {
    return {
      valid: false,
      error: "Invalid signed draft-delete message.",
    };
  }
  const dataObj = signedData as Record<string, unknown>;
  if (dataObj.action !== CMS_DELETE_ACTION) {
    return {
      valid: false,
      error: "Signature is not authorized to delete drafts.",
    };
  }
  if (dataObj.collectionAddress !== params.collectionAddress) {
    return {
      valid: false,
      error: "Signature does not match the selected collection.",
    };
  }
  const signedId = extractPositiveDraftId(dataObj.id);
  if (signedId === undefined) {
    return {
      valid: false,
      error: "Signed delete message must specify a valid draft ID.",
    };
  }
  if (signedId !== expectedId) {
    return {
      valid: false,
      error: "Signature does not match the draft ID.",
    };
  }
  if (
    dataObj.nftName !== undefined &&
    !validateFieldByteLength(dataObj.nftName, "name", MAX_FIELD_STRING_BYTES, {
      rejectOuterWhitespace: true,
    }).valid
  ) {
    return {
      valid: false,
      error: "Signed delete message has an invalid draft name.",
    };
  }
  if (dataObj.expiry !== envObj.expiry) {
    return {
      valid: false,
      error: "Signature expiry mismatch.",
    };
  }
  if (envObj.expiry <= now) {
    return {
      valid: false,
      expired: true,
      error: "Your delete signature has expired. Please sign again.",
    };
  }
  if (envObj.expiry > now + CMS_READ_SIGNATURE_MAX_TTL_MS) {
    return {
      valid: false,
      error: "Signature expiry exceeds the 24-hour maximum.",
    };
  }
  return { valid: true };
}
