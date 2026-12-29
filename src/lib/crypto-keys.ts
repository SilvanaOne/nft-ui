export const KEY_FILE_FORMAT = "minanft-encrypted-keys";
export const KEY_FILE_VERSION = 1;
export const KEY_KDF = "PBKDF2-SHA256";
export const KEY_CIPHER = "AES-256-GCM";
export const DEFAULT_KDF_ITERATIONS = 600_000;
export const MIN_KDF_ITERATIONS = 100_000;
export const MAX_KDF_ITERATIONS = 1_000_000;
export const MIN_PASSWORD_LENGTH = 12;
export const MAX_KEY_FILE_BYTES = 64 * 1024;
export const SALT_BYTES = 16;
export const IV_BYTES = 12;

export interface EncryptedKeyMetadata {
  chain: "mina:mainnet" | "mina:devnet";
  mintType: "collection" | "nft";
  collectionAddress: string;
  nftAddress?: string;
  createdAt: string;
}

export interface EncryptedKeyFile {
  format: typeof KEY_FILE_FORMAT;
  version: typeof KEY_FILE_VERSION;
  kdf: typeof KEY_KDF;
  iterations: number;
  cipher: typeof KEY_CIPHER;
  salt: string;
  iv: string;
  ciphertext: string;
  metadata: EncryptedKeyMetadata;
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes).toString("base64");
  }
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i] ?? 0);
  }
  return btoa(binary);
}

function base64ToBytes(encoded: string): Uint8Array | null {
  if (typeof encoded !== "string" || encoded.length === 0) return null;
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded) || encoded.length % 4 !== 0) {
    return null;
  }
  try {
    if (typeof Buffer !== "undefined") {
      return new Uint8Array(Buffer.from(encoded, "base64"));
    }
    const binary = atob(encoded);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}

function buildCanonicalAadBytes(params: {
  metadata: EncryptedKeyMetadata;
  iterations: number;
}): Uint8Array {
  const { metadata, iterations } = params;
  const canonical = JSON.stringify({
    format: KEY_FILE_FORMAT,
    version: KEY_FILE_VERSION,
    kdf: KEY_KDF,
    iterations,
    cipher: KEY_CIPHER,
    chain: metadata.chain,
    mintType: metadata.mintType,
    collectionAddress: metadata.collectionAddress,
    nftAddress: metadata.nftAddress ?? null,
    createdAt: metadata.createdAt,
  });
  return new TextEncoder().encode(canonical);
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

async function deriveAesKey(
  password: string,
  salt: Uint8Array,
  iterations: number,
  usage: KeyUsage[]
): Promise<CryptoKey> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error("Web Crypto API is not available in this browser.");
  }
  const passwordBytes = new TextEncoder().encode(password);
  const keyMaterial = await subtle.importKey(
    "raw",
    toArrayBuffer(passwordBytes),
    { name: "PBKDF2" },
    false,
    ["deriveKey"]
  );
  return subtle.deriveKey(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: toArrayBuffer(salt),
      iterations,
    },
    keyMaterial,
    { name: "AES-GCM", length: 256 },
    false,
    usage
  );
}

export async function encryptKeysPayload(params: {
  payload: unknown;
  password: string;
  metadata: EncryptedKeyMetadata;
  iterations?: number;
}): Promise<{ file: EncryptedKeyFile; jsonText: string }> {
  const { payload, password, metadata } = params;
  const iterations = params.iterations ?? DEFAULT_KDF_ITERATIONS;

  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(
      `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`
    );
  }
  if (
    !Number.isInteger(iterations) ||
    iterations < MIN_KDF_ITERATIONS ||
    iterations > MAX_KDF_ITERATIONS
  ) {
    throw new Error("Invalid key derivation iteration count.");
  }

  const salt = new Uint8Array(SALT_BYTES);
  const iv = new Uint8Array(IV_BYTES);
  globalThis.crypto.getRandomValues(salt);
  globalThis.crypto.getRandomValues(iv);

  const key = await deriveAesKey(password, salt, iterations, ["encrypt"]);
  const plaintextBytes = new TextEncoder().encode(JSON.stringify(payload));
  const aadBytes = buildCanonicalAadBytes({ metadata, iterations });

  const encryptedBuffer = await globalThis.crypto.subtle.encrypt(
    {
      name: "AES-GCM",
      iv: toArrayBuffer(iv),
      additionalData: toArrayBuffer(aadBytes),
      tagLength: 128,
    },
    key,
    toArrayBuffer(plaintextBytes)
  );

  const file: EncryptedKeyFile = {
    format: KEY_FILE_FORMAT,
    version: KEY_FILE_VERSION,
    kdf: KEY_KDF,
    iterations,
    cipher: KEY_CIPHER,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(encryptedBuffer)),
    metadata: {
      chain: metadata.chain,
      mintType: metadata.mintType,
      collectionAddress: metadata.collectionAddress,
      ...(metadata.nftAddress ? { nftAddress: metadata.nftAddress } : {}),
      createdAt: metadata.createdAt,
    },
  };

  return { file, jsonText: `${JSON.stringify(file, null, 2)}\n` };
}

export function validateEncryptedKeyFileText(text: string): EncryptedKeyFile {
  const byteLength = new TextEncoder().encode(text).byteLength;
  if (byteLength === 0 || byteLength > MAX_KEY_FILE_BYTES) {
    throw new Error("Key file must be non-empty and at most 64 KB.");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("File is not valid JSON.");
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Invalid key file structure.");
  }

  const obj = parsed as Record<string, unknown>;
  if (obj.format !== KEY_FILE_FORMAT) {
    throw new Error("Unsupported key file format.");
  }
  if (obj.version !== KEY_FILE_VERSION) {
    throw new Error("Unsupported key file version.");
  }
  if (obj.kdf !== KEY_KDF) {
    throw new Error("Unsupported key derivation function.");
  }
  if (obj.cipher !== KEY_CIPHER) {
    throw new Error("Unsupported encryption cipher.");
  }
  if (
    typeof obj.iterations !== "number" ||
    !Number.isInteger(obj.iterations) ||
    obj.iterations < MIN_KDF_ITERATIONS ||
    obj.iterations > MAX_KDF_ITERATIONS
  ) {
    throw new Error(
      `Unsupported KDF iterations (expected ${MIN_KDF_ITERATIONS}..${MAX_KDF_ITERATIONS}).`
    );
  }

  if (typeof obj.salt !== "string" || typeof obj.iv !== "string") {
    throw new Error("Missing encryption salt or IV.");
  }
  const saltBytes = base64ToBytes(obj.salt);
  const ivBytes = base64ToBytes(obj.iv);
  if (!saltBytes || saltBytes.byteLength !== SALT_BYTES) {
    throw new Error("Invalid salt length.");
  }
  if (!ivBytes || ivBytes.byteLength !== IV_BYTES) {
    throw new Error("Invalid IV length.");
  }

  if (typeof obj.ciphertext !== "string") {
    throw new Error("Missing ciphertext.");
  }
  const cipherBytes = base64ToBytes(obj.ciphertext);
  if (!cipherBytes || cipherBytes.byteLength < 17) {
    throw new Error("Invalid ciphertext.");
  }

  const meta = obj.metadata;
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) {
    throw new Error("Missing key file metadata.");
  }
  const metaRec = meta as Record<string, unknown>;
  if (metaRec.chain !== "mina:mainnet" && metaRec.chain !== "mina:devnet") {
    throw new Error("Invalid chain in key file metadata.");
  }
  if (metaRec.mintType !== "collection" && metaRec.mintType !== "nft") {
    throw new Error("Invalid mintType in key file metadata.");
  }
  if (
    typeof metaRec.collectionAddress !== "string" ||
    metaRec.collectionAddress.length === 0 ||
    metaRec.collectionAddress.length > 128
  ) {
    throw new Error("Invalid collectionAddress in key file metadata.");
  }
  if (
    metaRec.nftAddress !== undefined &&
    (typeof metaRec.nftAddress !== "string" || metaRec.nftAddress.length > 128)
  ) {
    throw new Error("Invalid nftAddress in key file metadata.");
  }
  if (
    typeof metaRec.createdAt !== "string" ||
    metaRec.createdAt.length === 0 ||
    metaRec.createdAt.length > 64
  ) {
    throw new Error("Invalid createdAt in key file metadata.");
  }

  return {
    format: KEY_FILE_FORMAT,
    version: KEY_FILE_VERSION,
    kdf: KEY_KDF,
    iterations: obj.iterations,
    cipher: KEY_CIPHER,
    salt: obj.salt,
    iv: obj.iv,
    ciphertext: obj.ciphertext,
    metadata: {
      chain: metaRec.chain,
      mintType: metaRec.mintType,
      collectionAddress: metaRec.collectionAddress,
      ...(metaRec.nftAddress ? { nftAddress: metaRec.nftAddress } : {}),
      createdAt: metaRec.createdAt,
    },
  };
}

export async function decryptKeysFile(params: {
  fileText: string;
  password: string;
}): Promise<{ metadata: EncryptedKeyMetadata; payload: unknown }> {
  const { fileText, password } = params;
  if (!password) {
    throw new Error("Enter the password used to encrypt this file.");
  }

  const validated = validateEncryptedKeyFileText(fileText);
  const saltBytes = base64ToBytes(validated.salt);
  const ivBytes = base64ToBytes(validated.iv);
  const cipherBytes = base64ToBytes(validated.ciphertext);
  if (!saltBytes || !ivBytes || !cipherBytes) {
    throw new Error("Malformed encrypted key material.");
  }

  const key = await deriveAesKey(password, saltBytes, validated.iterations, [
    "decrypt",
  ]);
  const aadBytes = buildCanonicalAadBytes({
    metadata: validated.metadata,
    iterations: validated.iterations,
  });

  let decryptedBuffer: ArrayBuffer;
  try {
    decryptedBuffer = await globalThis.crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: toArrayBuffer(ivBytes),
        additionalData: toArrayBuffer(aadBytes),
        tagLength: 128,
      },
      key,
      toArrayBuffer(cipherBytes)
    );
  } catch {
    throw new Error(
      "Could not decrypt the file. Check your password or ensure the file was not modified."
    );
  }

  const decodedText = new TextDecoder().decode(decryptedBuffer);
  const payload: unknown = JSON.parse(decodedText);
  return { metadata: validated.metadata, payload };
}
