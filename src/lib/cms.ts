import type { CmsnftData } from "@silvana-one/api";
import type { LaunchCollectionData } from "./token.ts";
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

  // Construct a plain serializable object (no class instances for React 19 / Next.js 16 Server Actions)
  const nftPerms = data.nftPermissions;
  const plainNftData = nftPerms
    ? {
        ...(nftPerms.owner !== undefined ? { owner: nftPerms.owner } : {}),
        ...(nftPerms.id !== undefined && nftPerms.id !== ""
          ? { id: String(nftPerms.id) }
          : {}),
        ...(nftPerms.canChangeOwnerByProof !== undefined
          ? { canChangeOwnerByProof: Boolean(nftPerms.canChangeOwnerByProof) }
          : {}),
        ...(nftPerms.canTransfer !== undefined
          ? { canTransfer: Boolean(nftPerms.canTransfer) }
          : {}),
        ...(nftPerms.canApprove !== undefined
          ? { canApprove: Boolean(nftPerms.canApprove) }
          : {}),
        ...(nftPerms.canChangeMetadata !== undefined
          ? { canChangeMetadata: Boolean(nftPerms.canChangeMetadata) }
          : {}),
        ...(nftPerms.canChangeStorage !== undefined
          ? { canChangeStorage: Boolean(nftPerms.canChangeStorage) }
          : {}),
        ...(nftPerms.canChangeName !== undefined
          ? { canChangeName: Boolean(nftPerms.canChangeName) }
          : {}),
        ...(nftPerms.canChangeMetadataVerificationKeyHash !== undefined
          ? {
              canChangeMetadataVerificationKeyHash: Boolean(
                nftPerms.canChangeMetadataVerificationKeyHash
              ),
            }
          : {}),
        ...(nftPerms.canPause !== undefined
          ? { canPause: Boolean(nftPerms.canPause) }
          : {}),
        ...(nftPerms.isPaused !== undefined
          ? { isPaused: Boolean(nftPerms.isPaused) }
          : {}),
        ...(nftPerms.requireOwnerAuthorizationToUpgrade !== undefined
          ? {
              requireOwnerAuthorizationToUpgrade: Boolean(
                nftPerms.requireOwnerAuthorizationToUpgrade
              ),
            }
          : {}),
        ...(nftPerms.metadataVerificationKeyHash !== undefined
          ? {
              metadataVerificationKeyHash:
                nftPerms.metadataVerificationKeyHash,
            }
          : {}),
      }
    : undefined;

  const cmsNft: CmsnftData = {
    collectionAddress: data.collectionAddress,
    symbol: symbolCheck.trimmed,
    name: nameCheck.trimmed,
    ...(data.description ? { description: data.description } : {}),
    imageURL: safeImage,
    traits: normalizedTraits,
    ...(plainNftData ? { nftData: plainNftData } : {}),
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
  if (!Number.isInteger(params.expiry) || params.expiry <= 0) {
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
  if (!Number.isInteger(params.expiry) || params.expiry <= 0) {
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
    !Number.isFinite(envObj.expiry) ||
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
