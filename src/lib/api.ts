"use server";

import {
  type CmsnftData,
  type JobResults,
  type LaunchNftCollectionStandardAdminParams,
  type NftApproveTransactionParams,
  type NftBuyTransactionParams,
  type NftMintTransactionParams,
  type NftRequestAnswer,
  type NftSellTransactionParams,
  type NftTransaction,
  type NftTransferTransactionParams,
  type SendTransactionReply,
  type TokenHolder,
  type TransactionData,
  type TransactionStatus,
  approveNft,
  buyNft,
  cmsReadNft,
  cmsStoreNft,
  config,
  getNftInfo,
  getProof,
  getTokenBalance,
  getTokenHolders as getTokenHoldersApi,
  getTransactions as getTransactionsApi,
  launchNftCollection,
  mintNft,
  prove,
  sellNft,
  sendTransaction as sendTransactionApi,
  transferNft,
  txStatus,
} from "@silvana-one/api";
import {
  type ApiCallKind,
  type ApiRecoveryAction,
  classifyApiFailure,
  extractBackendErrorMessage,
} from "./api-errors";
import { getChain } from "./chain";
import {
  extractPositiveDraftId,
  parseCmsStoreReply,
  validateCmsDeleteSignatureEnvelope,
  validateCmsReadSignatureEnvelope,
  validateCmsStoreSignatureEnvelope,
} from "./cms";
import {
  type RateLimitMessageScope,
  type RateLimitReason,
  formatRateLimitMessage,
} from "./rate-limit-core";
import { checkRateLimit, peekRateLimit } from "./server/rate-limit";
import {
  DEFAULT_COLLECTION_PERMISSIONS,
  DEFAULT_NFT_PERMISSIONS,
  buildCollectionDataPayload,
  buildNftDataPayload,
  resolveNftPermissionFlags,
  validateNftPermissionsCombination,
} from "./token";
import {
  MAX_COLLECTIONS_PER_TX_QUERY,
  MAX_FIELD_STRING_BYTES,
  MAX_SYMBOL_BYTES,
  isAllowedPinataIpfsUrl,
  isValidMinaAddress,
  utf8ByteLength,
  validateFieldByteLength,
} from "./validation";

const SEND_TRANSACTION = true;
const MAX_SIGNED_DATA_BYTES = 256 * 1024;
const MAX_SERIALIZED_TX_BYTES = 512 * 1024;
const MAX_SIGNATURE_BYTES = 8 * 1024;
const MAX_CMS_SIGNATURE_BYTES = 144 * 1024;
const MAX_BUILD_PAYLOAD_BYTES = 128 * 1024;
const MAX_CMS_NFT_BYTES = 64 * 1024;
const MAX_TRAITS_COUNT = 50;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

const NFT_PERMISSION_KEYS = Object.keys(DEFAULT_NFT_PERMISSIONS);
const COLLECTION_PERMISSION_KEYS = [
  ...Object.keys(DEFAULT_COLLECTION_PERMISSIONS),
  "isPaused",
];

function validatePermissionFlagsObject(
  value: unknown,
  booleanKeys: readonly string[],
  label: string
): string | null {
  if (value === undefined) return null;
  if (!isPlainObject(value)) {
    return `Invalid ${label} permissions payload.`;
  }
  for (const key of booleanKeys) {
    const flag = value[key];
    if (flag !== undefined && typeof flag !== "boolean") {
      return `${label} permission "${key}" must be a boolean.`;
    }
  }
  return null;
}

function validateNftDataFields(value: unknown, label: string): string | null {
  const flagsErr = validatePermissionFlagsObject(
    value,
    NFT_PERMISSION_KEYS,
    label
  );
  if (flagsErr) return flagsErr;
  if (value === undefined) return null;
  const obj = value as Record<string, unknown>;
  if (obj.owner !== undefined && !isValidMinaAddress(obj.owner)) {
    return `Invalid ${label} owner address.`;
  }
  if (obj.approved !== undefined && !isValidMinaAddress(obj.approved)) {
    return `Invalid ${label} approved address.`;
  }
  if (
    obj.id !== undefined &&
    (typeof obj.id !== "string" ||
      obj.id.length > 128 ||
      obj.id.trim().length === 0)
  ) {
    return `Invalid ${label} ID.`;
  }
  if (
    obj.version !== undefined &&
    (typeof obj.version !== "number" ||
      !Number.isSafeInteger(obj.version) ||
      obj.version < 0)
  ) {
    return `Invalid ${label} version.`;
  }
  if (
    obj.metadataVerificationKeyHash !== undefined &&
    (typeof obj.metadataVerificationKeyHash !== "string" ||
      obj.metadataVerificationKeyHash.trim().length === 0 ||
      obj.metadataVerificationKeyHash.length > 256)
  ) {
    return `Invalid ${label} metadata verification key hash.`;
  }
  return null;
}

function validateCollectionDataFields(value: unknown): string | null {
  const flagsErr = validatePermissionFlagsObject(
    value,
    COLLECTION_PERMISSION_KEYS,
    "Collection"
  );
  if (flagsErr) return flagsErr;
  if (value === undefined) return null;
  const obj = value as Record<string, unknown>;
  if (
    obj.royaltyFee !== undefined &&
    (typeof obj.royaltyFee !== "number" ||
      !Number.isFinite(obj.royaltyFee) ||
      obj.royaltyFee < 0 ||
      obj.royaltyFee > 100000)
  ) {
    return "Invalid collection royalty fee.";
  }
  if (
    obj.transferFee !== undefined &&
    (typeof obj.transferFee !== "number" ||
      !Number.isFinite(obj.transferFee) ||
      obj.transferFee < 0)
  ) {
    return "Invalid collection transfer fee.";
  }
  return null;
}

function serializedByteLength(value: unknown): number | null {
  try {
    return new TextEncoder().encode(JSON.stringify(value)).byteLength;
  } catch {
    return null;
  }
}

type TraitsValidationResult<T> =
  | { valid: true; traits?: T[] }
  | { valid: false; error: string };

function validateTraitsList<T extends Record<string, unknown>>(
  traits: unknown,
  options: { strictRaw?: boolean } = {}
): TraitsValidationResult<T> {
  if (traits === undefined) return { valid: true };
  if (!Array.isArray(traits)) {
    return { valid: false, error: "Traits must be an array." };
  }
  if (traits.length > MAX_TRAITS_COUNT) {
    return {
      valid: false,
      error: `At most ${MAX_TRAITS_COUNT} traits are allowed.`,
    };
  }
  const normalized: T[] = [];
  for (const trait of traits) {
    if (!isPlainObject(trait)) {
      return { valid: false, error: "Invalid trait entry." };
    }
    const keyCheck = validateFieldByteLength(
      trait.key,
      "trait key",
      MAX_FIELD_STRING_BYTES,
      { rejectOuterWhitespace: options.strictRaw }
    );
    if (!keyCheck.valid) {
      return { valid: false, error: keyCheck.error };
    }
    if (
      typeof trait.value !== "string" &&
      typeof trait.value !== "number"
    ) {
      return {
        valid: false,
        error: "Trait value must be a string or number.",
      };
    }
    if (typeof trait.value === "string") {
      const valueCheck = validateFieldByteLength(
        trait.value,
        "trait value",
        MAX_FIELD_STRING_BYTES,
        { rejectOuterWhitespace: options.strictRaw }
      );
      if (!valueCheck.valid) {
        return { valid: false, error: valueCheck.error };
      }
      normalized.push({
        ...trait,
        key: keyCheck.trimmed,
        value: valueCheck.trimmed,
      } as unknown as T);
    } else if (
      !Number.isFinite(trait.value) ||
      utf8ByteLength(String(trait.value)) > MAX_FIELD_STRING_BYTES
    ) {
      return {
        valid: false,
        error: `The trait value is too long: max ${MAX_FIELD_STRING_BYTES} bytes.`,
      };
    } else {
      normalized.push({
        ...trait,
        key: keyCheck.trimmed,
      } as unknown as T);
    }
  }
  return { valid: true, traits: normalized };
}

let configuredKey: string | undefined;

function resolveApiBaseUrl(chain: "mina:mainnet" | "mina:devnet"): string {
  const custom = process.env.MINATOKENS_API_URL?.trim();
  if (custom) return custom.replace(/\/+$/, "");
  return chain === "mina:devnet"
    ? "https://devnet.minatokens.com/api/v1"
    : "https://minatokens.com/api/v1";
}

function ensureApiConfig():
  | { ok: true; apiKey: string; baseUrl: string }
  | { ok: false; error: string } {
  const apiKey = process.env.MINATOKENS_JWT_KEY?.trim();
  if (!apiKey) {
    return { ok: false, error: "Backend API is not configured." };
  }
  const chain = getChain();
  const baseUrl = process.env.MINATOKENS_API_URL?.trim() || undefined;
  const cacheKey = `${chain}|${baseUrl ?? ""}|${apiKey.length}`;
  if (configuredKey !== cacheKey) {
    config({
      apiKey,
      chain,
      ...(baseUrl ? { baseUrl } : {}),
      throwOnError: false,
    });
    configuredKey = cacheKey;
  }
  return { ok: true, apiKey, baseUrl: resolveApiBaseUrl(chain) };
}

export interface ApiActionError {
  success: false;
  error: string;
  recoveryAction: ApiRecoveryAction;
  updatedPriceRaw?: string;
  rateLimitedLocally?: boolean;
}

function makeRateLimitError(
  callKind: ApiCallKind,
  reason?: RateLimitReason,
  retryAfterSeconds?: number,
  scope: RateLimitMessageScope = callKind === "prove" ? "prove" : "default"
): ApiActionError {
  const message = formatRateLimitMessage({
    scope,
    reason,
    retryAfterSeconds,
  });
  const classified = classifyApiFailure({
    callKind,
    hasResponse: false,
    rateLimitedLocally: true,
    message,
  });
  return {
    success: false,
    error: classified.message,
    recoveryAction: classified.action,
    rateLimitedLocally: true,
  };
}

export async function checkProveQuota(): Promise<
  { success: true } | ApiActionError
> {
  const statusLimit = await checkRateLimit("api:status");
  if (!statusLimit.allowed) {
    return makeRateLimitError(
      "status",
      statusLimit.reason,
      statusLimit.retryAfterSeconds
    );
  }
  const proveLimit = await peekRateLimit("api:prove");
  if (!proveLimit.allowed) {
    return makeRateLimitError(
      "build",
      proveLimit.reason,
      proveLimit.retryAfterSeconds,
      "prove"
    );
  }
  return { success: true };
}

function makeCallError(params: {
  callKind: ApiCallKind;
  response?: Response;
  error?: unknown;
  fallbackMessage: string;
}): ApiActionError {
  const hasResponse = params.response !== undefined;
  const responseStatus = params.response?.status;
  const statusText =
    params.response?.statusText &&
    params.response.statusText.toUpperCase() !== "OK"
      ? params.response.statusText
      : undefined;
  const rawMessage =
    params.error !== undefined
      ? extractBackendErrorMessage(params.error, params.fallbackMessage)
      : statusText || params.fallbackMessage;

  const classified = classifyApiFailure({
    callKind: params.callKind,
    hasResponse,
    responseStatus,
    message: rawMessage,
  });

  return {
    success: false,
    error: classified.message,
    recoveryAction: classified.action,
    ...(classified.updatedPrice
      ? { updatedPriceRaw: classified.updatedPrice.raw }
      : {}),
  };
}

export async function getNFTInfo(params: {
  collectionAddress: string;
  nftAddress?: string;
}): Promise<
  | {
      success: true;
      info: NftRequestAnswer;
    }
  | ApiActionError
> {
  const limit = await checkRateLimit("api:read");
  if (!limit.allowed) {
    return makeRateLimitError("read", limit.reason, limit.retryAfterSeconds);
  }

  if (!isPlainObject(params) || !isValidMinaAddress(params.collectionAddress)) {
    return {
      success: false,
      error: "Invalid collection address.",
      recoveryAction: "final_refusal",
    };
  }
  if (params.nftAddress !== undefined && !isValidMinaAddress(params.nftAddress)) {
    return {
      success: false,
      error: "Invalid NFT address.",
      recoveryAction: "final_refusal",
    };
  }

  const cfg = ensureApiConfig();
  if (!cfg.ok) {
    return {
      success: false,
      error: cfg.error,
      recoveryAction: "final_refusal",
    };
  }

  try {
    const result = await getNftInfo({
      body: {
        collectionAddress: params.collectionAddress,
        ...(params.nftAddress ? { nftAddress: params.nftAddress } : {}),
      },
      throwOnError: false,
    });
    if (!result.data) {
      return makeCallError({
        callKind: "read",
        response: result.response,
        error: result.error,
        fallbackMessage: "Could not load NFT details.",
      });
    }
    return { success: true, info: result.data };
  } catch (error: unknown) {
    return makeCallError({
      callKind: "read",
      error,
      fallbackMessage: "Could not load NFT details.",
    });
  }
}

export interface MintTransaction {
  mintType: "collection" | "nft";
  tx: NftTransaction;
  collectionAddress: string;
  collectionName: string;
  privateMetadata: string;
  metadataFileName: string;
  privateKeys: string;
  keysFileName: string;
  storage: string;
  metadataRoot: string;
  nftName: string;
  nftAddress: string;
}

export async function buildCollectionLaunchTransaction(
  params: LaunchNftCollectionStandardAdminParams
): Promise<
  | {
      success: true;
      tx: MintTransaction;
    }
  | ApiActionError
> {
  const proveLimit = await peekRateLimit("api:prove");
  if (!proveLimit.allowed) {
    return makeRateLimitError(
      "build",
      proveLimit.reason,
      proveLimit.retryAfterSeconds,
      "prove"
    );
  }
  const limit = await checkRateLimit("api:build");
  if (!limit.allowed) {
    return makeRateLimitError("build", limit.reason, limit.retryAfterSeconds);
  }

  if (!isPlainObject(params) || !isValidMinaAddress(params.sender)) {
    return {
      success: false,
      error: "Invalid wallet address.",
      recoveryAction: "final_refusal",
    };
  }
  const payloadSize = serializedByteLength(params);
  if (payloadSize === null || payloadSize > MAX_BUILD_PAYLOAD_BYTES) {
    return {
      success: false,
      error: "Collection launch request payload is too large.",
      recoveryAction: "final_refusal",
    };
  }
  if (
    params.memo !== undefined &&
    (typeof params.memo !== "string" ||
      !params.memo.isWellFormed() ||
      utf8ByteLength(params.memo) > 32)
  ) {
    return {
      success: false,
      error: "Transaction memo must be at most 32 bytes.",
      recoveryAction: "final_refusal",
    };
  }
  const collectionNameCheck = validateFieldByteLength(
    params.collectionName,
    "collection name",
    MAX_FIELD_STRING_BYTES
  );
  if (!collectionNameCheck.valid) {
    return {
      success: false,
      error: collectionNameCheck.error,
      recoveryAction: "final_refusal",
    };
  }
  let normalizedSymbol: string | undefined;
  if (params.symbol !== undefined) {
    const symbolCheck = validateFieldByteLength(
      params.symbol,
      "symbol",
      MAX_SYMBOL_BYTES
    );
    if (!symbolCheck.valid) {
      return {
        success: false,
        error: symbolCheck.error,
        recoveryAction: "final_refusal",
      };
    }
    normalizedSymbol = symbolCheck.trimmed;
  }
  if (
    params.masterNFT?.data?.owner !== undefined &&
    !isValidMinaAddress(params.masterNFT.data.owner)
  ) {
    return {
      success: false,
      error: "Invalid owner address.",
      recoveryAction: "final_refusal",
    };
  }
  const masterNameCheck = validateFieldByteLength(
    params.masterNFT?.name,
    "master NFT name",
    MAX_FIELD_STRING_BYTES
  );
  if (!masterNameCheck.valid) {
    return {
      success: false,
      error: masterNameCheck.error,
      recoveryAction: "final_refusal",
    };
  }
  const masterMeta = params.masterNFT?.metadata;
  if (!isPlainObject(masterMeta)) {
    return {
      success: false,
      error: "Master NFT metadata is required.",
      recoveryAction: "final_refusal",
    };
  }
  const masterMetaNameCheck = validateFieldByteLength(
    masterMeta.name,
    "master NFT name",
    MAX_FIELD_STRING_BYTES
  );
  if (!masterMetaNameCheck.valid) {
    return {
      success: false,
      error: masterMetaNameCheck.error,
      recoveryAction: "final_refusal",
    };
  }
  if (
    masterMeta.description !== undefined &&
    (typeof masterMeta.description !== "string" ||
      masterMeta.description.length > 500)
  ) {
    return {
      success: false,
      error: "Description must be at most 500 characters.",
      recoveryAction: "final_refusal",
    };
  }
  if (!isAllowedPinataIpfsUrl(masterMeta.image)) {
    return {
      success: false,
      error: "Collection image must be a valid gateway.pinata.cloud IPFS URL.",
      recoveryAction: "final_refusal",
    };
  }
  if (
    masterMeta.banner !== undefined &&
    masterMeta.banner !== "" &&
    !isAllowedPinataIpfsUrl(masterMeta.banner)
  ) {
    return {
      success: false,
      error: "Collection banner must be a valid gateway.pinata.cloud IPFS URL.",
      recoveryAction: "final_refusal",
    };
  }
  const traitsCheck = validateTraitsList(masterMeta.traits);
  if (!traitsCheck.valid) {
    return {
      success: false,
      error: traitsCheck.error,
      recoveryAction: "final_refusal",
    };
  }

  const masterDataTypeErr = validateNftDataFields(
    params.masterNFT?.data,
    "Master NFT"
  );
  if (masterDataTypeErr) {
    return {
      success: false,
      error: masterDataTypeErr,
      recoveryAction: "final_refusal",
    };
  }
  const collectionDataTypeErr = validateCollectionDataFields(
    params.collectionData
  );
  if (collectionDataTypeErr) {
    return {
      success: false,
      error: collectionDataTypeErr,
      recoveryAction: "final_refusal",
    };
  }
  const normalizedMasterData = {
    ...buildNftDataPayload({
      nftPermissions: params.masterNFT?.data,
      owner: params.masterNFT?.data?.owner ?? params.sender,
    }),
    ...(isValidMinaAddress(params.masterNFT?.data?.approved)
      ? { approved: params.masterNFT?.data?.approved }
      : {}),
    ...(typeof params.masterNFT?.data?.version === "number" &&
    Number.isSafeInteger(params.masterNFT.data.version) &&
    params.masterNFT.data.version >= 0
      ? { version: params.masterNFT.data.version }
      : {}),
  };
  const masterPermCheck =
    validateNftPermissionsCombination(normalizedMasterData);
  if (!masterPermCheck.valid) {
    return {
      success: false,
      error: masterPermCheck.error,
      recoveryAction: "final_refusal",
    };
  }
  const normalizedCollectionData = {
    ...buildCollectionDataPayload(params.collectionData),
    ...(typeof params.collectionData?.isPaused === "boolean"
      ? { isPaused: params.collectionData.isPaused }
      : {}),
  };

  const normalizedMasterMeta = {
    ...masterMeta,
    name: masterMetaNameCheck.trimmed,
    ...(traitsCheck.traits !== undefined ? { traits: traitsCheck.traits } : {}),
  } as unknown as LaunchNftCollectionStandardAdminParams["masterNFT"]["metadata"];

  const normalizedParams: LaunchNftCollectionStandardAdminParams = {
    ...params,
    collectionName: collectionNameCheck.trimmed,
    collectionData: normalizedCollectionData,
    ...(normalizedSymbol !== undefined ? { symbol: normalizedSymbol } : {}),
    masterNFT: {
      ...params.masterNFT,
      name: masterNameCheck.trimmed,
      data: normalizedMasterData,
      metadata: normalizedMasterMeta,
    },
  };

  const cfg = ensureApiConfig();
  if (!cfg.ok) {
    return {
      success: false,
      error: cfg.error,
      recoveryAction: "final_refusal",
    };
  }

  try {
    const result = await launchNftCollection({
      body: normalizedParams,
      throwOnError: false,
    });
    if (!result.data) {
      return makeCallError({
        callKind: "build",
        response: result.response,
        error: result.error,
        fallbackMessage: "Failed to build collection launch transaction.",
      });
    }

    const tx = result.data;
    if (!tx.privateMetadata || !tx.storage || !tx.metadataRoot) {
      return {
        success: false,
        error: "Backend returned incomplete collection metadata.",
        recoveryAction: "final_refusal",
      };
    }

    if (!tx.request || !("adminContractAddress" in tx.request)) {
      return {
        success: false,
        error: "Backend did not return an admin contract address.",
        recoveryAction: "final_refusal",
      };
    }

    const adminContractAddress = tx.request.adminContractAddress;
    const collectionAddress = tx.request.collectionAddress;
    if (!collectionAddress) {
      return {
        success: false,
        error: "Backend did not return a collection address.",
        recoveryAction: "final_refusal",
      };
    }

    const metadataFileName = `collection-${collectionAddress}-metadata.json`;
    const privateMetadata = tx.privateMetadata;
    tx.privateMetadata = undefined;

    const keysFileName = `collection-${collectionAddress}-keys.encrypted.json`;
    const privateKeys = JSON.stringify(
      {
        collectionName: tx.collectionName,
        collectionAddress,
        masterNFT: tx.nftName,
        adminContractAddress,
        collectionContractPrivateKey: tx.request.collectionContractPrivateKey,
        adminContractPrivateKey: tx.request.adminContractPrivateKey,
        storage: tx.storage,
        metadataRoot: tx.metadataRoot,
      },
      null,
      2
    );

    tx.request.collectionContractPrivateKey = undefined;
    tx.request.adminContractPrivateKey = undefined;

    return {
      success: true,
      tx: {
        mintType: "collection",
        tx,
        collectionAddress,
        collectionName: tx.collectionName,
        privateMetadata,
        metadataFileName,
        privateKeys,
        keysFileName,
        storage: tx.storage,
        metadataRoot: tx.metadataRoot,
        nftName: tx.nftName,
        nftAddress: collectionAddress,
      },
    };
  } catch (error: unknown) {
    return makeCallError({
      callKind: "build",
      error,
      fallbackMessage: "Failed to build collection launch transaction.",
    });
  }
}

export async function buildMintTransaction(
  params: NftMintTransactionParams
): Promise<
  | {
      success: true;
      tx: MintTransaction;
    }
  | ApiActionError
> {
  const proveLimit = await peekRateLimit("api:prove");
  if (!proveLimit.allowed) {
    return makeRateLimitError(
      "build",
      proveLimit.reason,
      proveLimit.retryAfterSeconds,
      "prove"
    );
  }
  const limit = await checkRateLimit("api:build");
  if (!limit.allowed) {
    return makeRateLimitError("build", limit.reason, limit.retryAfterSeconds);
  }

  if (
    !isPlainObject(params) ||
    !isValidMinaAddress(params.sender) ||
    !isValidMinaAddress(params.collectionAddress)
  ) {
    return {
      success: false,
      error: "Invalid sender or collection address.",
      recoveryAction: "final_refusal",
    };
  }
  const payloadSize = serializedByteLength(params);
  if (payloadSize === null || payloadSize > MAX_BUILD_PAYLOAD_BYTES) {
    return {
      success: false,
      error: "Mint request payload is too large.",
      recoveryAction: "final_refusal",
    };
  }
  if (
    params.memo !== undefined &&
    (typeof params.memo !== "string" ||
      !params.memo.isWellFormed() ||
      utf8ByteLength(params.memo) > 32)
  ) {
    return {
      success: false,
      error: "Transaction memo must be at most 32 bytes.",
      recoveryAction: "final_refusal",
    };
  }
  if (
    params.nftMintParams?.data?.owner !== undefined &&
    !isValidMinaAddress(params.nftMintParams.data.owner)
  ) {
    return {
      success: false,
      error: "Invalid NFT owner address.",
      recoveryAction: "final_refusal",
    };
  }
  const nftMintNameCheck = validateFieldByteLength(
    params.nftMintParams?.name,
    "NFT name",
    MAX_FIELD_STRING_BYTES
  );
  if (!nftMintNameCheck.valid) {
    return {
      success: false,
      error: nftMintNameCheck.error,
      recoveryAction: "final_refusal",
    };
  }
  const nftMeta = params.nftMintParams?.metadata;
  if (!isPlainObject(nftMeta)) {
    return {
      success: false,
      error: "NFT metadata is required.",
      recoveryAction: "final_refusal",
    };
  }
  const nftMetaNameCheck = validateFieldByteLength(
    nftMeta.name,
    "NFT name",
    MAX_FIELD_STRING_BYTES
  );
  if (!nftMetaNameCheck.valid) {
    return {
      success: false,
      error: nftMetaNameCheck.error,
      recoveryAction: "final_refusal",
    };
  }
  if (
    nftMeta.description !== undefined &&
    (typeof nftMeta.description !== "string" ||
      nftMeta.description.length > 500)
  ) {
    return {
      success: false,
      error: "Description must be at most 500 characters.",
      recoveryAction: "final_refusal",
    };
  }
  if (!isAllowedPinataIpfsUrl(nftMeta.image)) {
    return {
      success: false,
      error: "NFT image must be a valid gateway.pinata.cloud IPFS URL.",
      recoveryAction: "final_refusal",
    };
  }
  if (
    nftMeta.banner !== undefined &&
    nftMeta.banner !== "" &&
    !isAllowedPinataIpfsUrl(nftMeta.banner)
  ) {
    return {
      success: false,
      error: "NFT banner must be a valid gateway.pinata.cloud IPFS URL.",
      recoveryAction: "final_refusal",
    };
  }
  const traitsCheck = validateTraitsList(nftMeta.traits);
  if (!traitsCheck.valid) {
    return {
      success: false,
      error: traitsCheck.error,
      recoveryAction: "final_refusal",
    };
  }

  const nftDataTypeErr = validateNftDataFields(
    params.nftMintParams?.data,
    "NFT"
  );
  if (nftDataTypeErr) {
    return {
      success: false,
      error: nftDataTypeErr,
      recoveryAction: "final_refusal",
    };
  }
  const normalizedNftData = {
    ...buildNftDataPayload({
      nftPermissions: params.nftMintParams?.data,
      owner: params.nftMintParams?.data?.owner ?? params.sender,
    }),
    ...(isValidMinaAddress(params.nftMintParams?.data?.approved)
      ? { approved: params.nftMintParams?.data?.approved }
      : {}),
    ...(typeof params.nftMintParams?.data?.version === "number" &&
    Number.isSafeInteger(params.nftMintParams.data.version) &&
    params.nftMintParams.data.version >= 0
      ? { version: params.nftMintParams.data.version }
      : {}),
  };
  const nftPermCheck = validateNftPermissionsCombination(normalizedNftData);
  if (!nftPermCheck.valid) {
    return {
      success: false,
      error: nftPermCheck.error,
      recoveryAction: "final_refusal",
    };
  }

  const normalizedNftMeta = {
    ...nftMeta,
    name: nftMetaNameCheck.trimmed,
    ...(traitsCheck.traits !== undefined ? { traits: traitsCheck.traits } : {}),
  } as unknown as NftMintTransactionParams["nftMintParams"]["metadata"];

  const normalizedParams: NftMintTransactionParams = {
    ...params,
    nftMintParams: {
      ...params.nftMintParams,
      name: nftMintNameCheck.trimmed,
      data: normalizedNftData,
      metadata: normalizedNftMeta,
    },
  };

  const cfg = ensureApiConfig();
  if (!cfg.ok) {
    return {
      success: false,
      error: cfg.error,
      recoveryAction: "final_refusal",
    };
  }

  try {
    const result = await mintNft({
      body: normalizedParams,
      throwOnError: false,
    });
    if (!result.data) {
      return makeCallError({
        callKind: "build",
        response: result.response,
        error: result.error,
        fallbackMessage: "Failed to build NFT mint transaction.",
      });
    }

    const tx = result.data;
    if (!tx.privateMetadata || !tx.storage || !tx.metadataRoot) {
      return {
        success: false,
        error: "Backend returned incomplete NFT metadata.",
        recoveryAction: "final_refusal",
      };
    }

    const collectionAddress = tx.request?.collectionAddress;
    const collectionName = tx.collectionName;
    const nftMintParams = (tx.request as NftMintTransactionParams)
      ?.nftMintParams;
    const nftAddress = nftMintParams?.address;
    const nftName = tx.nftName;

    if (!collectionAddress || !collectionName || !nftAddress || !nftName) {
      return {
        success: false,
        error: "Backend returned incomplete mint details.",
        recoveryAction: "final_refusal",
      };
    }

    const metadataFileName = `nft-${collectionAddress}-${nftAddress}-metadata.json`;
    const privateMetadata = tx.privateMetadata;
    tx.privateMetadata = undefined;

    const keysFileName = `nft-${collectionAddress}-${nftAddress}-keys.encrypted.json`;
    const privateKeys = JSON.stringify(
      {
        nftName,
        collectionName,
        collectionAddress,
        nftAddress,
        nftContractPrivateKey: nftMintParams?.addressPrivateKey,
        storage: tx.storage,
        metadataRoot: tx.metadataRoot,
      },
      null,
      2
    );

    if (nftMintParams) {
      nftMintParams.addressPrivateKey = undefined;
    }

    return {
      success: true,
      tx: {
        mintType: "nft",
        tx,
        privateMetadata,
        metadataFileName,
        privateKeys,
        keysFileName,
        collectionName,
        nftName,
        nftAddress,
        collectionAddress,
        storage: tx.storage,
        metadataRoot: tx.metadataRoot,
      },
    };
  } catch (error: unknown) {
    return makeCallError({
      callKind: "build",
      error,
      fallbackMessage: "Failed to build NFT mint transaction.",
    });
  }
}

export interface BuiltNftTransaction {
  tx: NftTransaction;
  collectionAddress: string;
  collectionName: string;
  privateMetadata?: string;
  metadataFileName?: string;
  privateKeys?: string;
  keysFileName?: string;
  storage?: string;
  metadataRoot?: string;
  nftName: string;
}

export async function buildTransaction(
  params:
    | NftTransferTransactionParams
    | NftApproveTransactionParams
    | NftSellTransactionParams
    | NftBuyTransactionParams
): Promise<
  | {
      success: true;
      tx: BuiltNftTransaction;
    }
  | ApiActionError
> {
  const proveLimit = await peekRateLimit("api:prove");
  if (!proveLimit.allowed) {
    return makeRateLimitError(
      "build",
      proveLimit.reason,
      proveLimit.retryAfterSeconds,
      "prove"
    );
  }
  const limit = await checkRateLimit("api:build");
  if (!limit.allowed) {
    return makeRateLimitError("build", limit.reason, limit.retryAfterSeconds);
  }

  if (
    !isPlainObject(params) ||
    !isValidMinaAddress(params.sender) ||
    !isValidMinaAddress(params.collectionAddress)
  ) {
    return {
      success: false,
      error: "Invalid sender or collection address.",
      recoveryAction: "final_refusal",
    };
  }
  const payloadSize = serializedByteLength(params);
  if (payloadSize === null || payloadSize > MAX_CMS_NFT_BYTES) {
    return {
      success: false,
      error: "Transaction request payload is too large.",
      recoveryAction: "final_refusal",
    };
  }
  if (
    params.memo !== undefined &&
    (typeof params.memo !== "string" ||
      !params.memo.isWellFormed() ||
      utf8ByteLength(params.memo) > 32)
  ) {
    return {
      success: false,
      error: "Transaction memo must be at most 32 bytes.",
      recoveryAction: "final_refusal",
    };
  }
  if (!isValidMinaAddress(params.nftAddress)) {
    return {
      success: false,
      error: "Invalid NFT address.",
      recoveryAction: "final_refusal",
    };
  }
  if (params.txType === "nft:transfer") {
    if (!isValidMinaAddress(params.nftTransferParams?.to)) {
      return {
        success: false,
        error: "Invalid recipient address.",
        recoveryAction: "final_refusal",
      };
    }
    if (
      params.nftTransferParams.from !== undefined &&
      !isValidMinaAddress(params.nftTransferParams.from)
    ) {
      return {
        success: false,
        error: "Invalid source owner address.",
        recoveryAction: "final_refusal",
      };
    }
  } else if (params.txType === "nft:approve") {
    if (
      params.nftApproveParams !== undefined &&
      !isPlainObject(params.nftApproveParams)
    ) {
      return {
        success: false,
        error: "Invalid approval parameters.",
        recoveryAction: "final_refusal",
      };
    }
    const rawTo = params.nftApproveParams?.to;
    if (rawTo !== undefined && rawTo !== "" && !isValidMinaAddress(rawTo)) {
      return {
        success: false,
        error: "Invalid approved address.",
        recoveryAction: "final_refusal",
      };
    }
    if (rawTo === "") {
      params = {
        ...params,
        nftApproveParams: {},
      };
    }
  } else if (params.txType === "nft:sell") {
    const p = params.nftSellParams?.price;
    if (typeof p !== "number" || !Number.isFinite(p) || p < 0) {
      return {
        success: false,
        error: "Invalid sale price.",
        recoveryAction: "final_refusal",
      };
    }
  } else if (params.txType === "nft:buy") {
    const p = params.nftBuyParams?.price;
    if (typeof p !== "number" || !Number.isFinite(p) || p <= 0) {
      return {
        success: false,
        error: "Invalid purchase price.",
        recoveryAction: "final_refusal",
      };
    }
    if (
      params.nftBuyParams.buyer !== undefined &&
      !isValidMinaAddress(params.nftBuyParams.buyer)
    ) {
      return {
        success: false,
        error: "Invalid buyer address.",
        recoveryAction: "final_refusal",
      };
    }
  }

  const cfg = ensureApiConfig();
  if (!cfg.ok) {
    return {
      success: false,
      error: cfg.error,
      recoveryAction: "final_refusal",
    };
  }

  try {
    const result =
      params.txType === "nft:transfer"
        ? await transferNft({ body: params, throwOnError: false })
        : params.txType === "nft:approve"
          ? await approveNft({ body: params, throwOnError: false })
          : params.txType === "nft:sell"
            ? await sellNft({ body: params, throwOnError: false })
            : params.txType === "nft:buy"
              ? await buyNft({ body: params, throwOnError: false })
              : undefined;

    if (!result) {
      return {
        success: false,
        error: "Unsupported NFT transaction type.",
        recoveryAction: "final_refusal",
      };
    }

    if (!result.data) {
      return makeCallError({
        callKind: "build",
        response: result.response,
        error: result.error,
        fallbackMessage: "Failed to build NFT transaction.",
      });
    }

    const tx = result.data;
    const collectionAddress =
      tx.request?.collectionAddress ?? params.collectionAddress;
    const collectionName = tx.collectionName;
    const nftName = tx.nftName;

    if (!collectionAddress || !collectionName || !nftName) {
      return {
        success: false,
        error: "Backend returned incomplete transaction details.",
        recoveryAction: "final_refusal",
      };
    }

    return {
      success: true,
      tx: {
        tx,
        nftName,
        collectionName,
        collectionAddress,
        ...(tx.storage ? { storage: tx.storage } : {}),
        ...(tx.metadataRoot ? { metadataRoot: tx.metadataRoot } : {}),
      },
    };
  } catch (error: unknown) {
    return makeCallError({
      callKind: "build",
      error,
      fallbackMessage: "Failed to build NFT transaction.",
    });
  }
}

export async function proveTransaction(params: {
  tx: NftTransaction;
  signedData: string;
  sendTransaction?: boolean;
}): Promise<
  | {
      success: true;
      jobId: string;
    }
  | ApiActionError
> {
  if (
    !isPlainObject(params) ||
    !isPlainObject(params.tx) ||
    typeof params.signedData !== "string" ||
    params.signedData.length === 0 ||
    new TextEncoder().encode(params.signedData).byteLength > MAX_SIGNED_DATA_BYTES
  ) {
    return {
      success: false,
      error: "Invalid or oversized signed transaction payload.",
      recoveryAction: "final_refusal",
    };
  }
  const txBytes = serializedByteLength(params.tx);
  if (txBytes === null || txBytes > MAX_SERIALIZED_TX_BYTES) {
    return {
      success: false,
      error: "Transaction payload is too large.",
      recoveryAction: "final_refusal",
    };
  }

  const cfg = ensureApiConfig();
  if (!cfg.ok) {
    return {
      success: false,
      error: cfg.error,
      recoveryAction: "final_refusal",
    };
  }

  // Consume shared daily prove quota only after input & config validation pass
  const limit = await checkRateLimit("api:prove");
  if (!limit.allowed) {
    return makeRateLimitError(
      "prove",
      limit.reason,
      limit.retryAfterSeconds,
      "prove"
    );
  }

  try {
    const { sendTransaction = SEND_TRANSACTION } = params;
    const txPayload: NftTransaction = {
      ...params.tx,
      sendTransaction,
    };
    const result = await prove({
      body: {
        tx: txPayload,
        signedData: params.signedData,
        sendTransaction,
      },
      throwOnError: false,
    });
    if (!result.data?.jobId) {
      return makeCallError({
        callKind: "prove",
        response: result.response?.ok ? undefined : result.response,
        error: result.error,
        fallbackMessage: "Failed to start proof generation.",
      });
    }
    return { success: true, jobId: result.data.jobId };
  } catch (error: unknown) {
    return makeCallError({
      callKind: "prove",
      error,
      fallbackMessage: "Failed to start proof generation.",
    });
  }
}

export async function getResult(jobId: string): Promise<
  | {
      success: true;
      results: JobResults;
    }
  | ApiActionError
> {
  const limit = await checkRateLimit("api:status");
  if (!limit.allowed) {
    return makeRateLimitError("status", limit.reason, limit.retryAfterSeconds);
  }

  const trimmedJobId = typeof jobId === "string" ? jobId.trim() : "";
  if (!trimmedJobId || trimmedJobId.length > 128) {
    return {
      success: false,
      error: "Invalid job ID.",
      recoveryAction: "final_refusal",
    };
  }

  const cfg = ensureApiConfig();
  if (!cfg.ok) {
    return {
      success: false,
      error: cfg.error,
      recoveryAction: "final_refusal",
    };
  }

  try {
    const result = await getProof({
      body: { jobId: trimmedJobId },
      throwOnError: false,
    });
    if (!result.data) {
      return makeCallError({
        callKind: "status",
        response: result.response,
        error: result.error,
        fallbackMessage: "Could not check proof status.",
      });
    }
    return { success: true, results: result.data };
  } catch (error: unknown) {
    return makeCallError({
      callKind: "status",
      error,
      fallbackMessage: "Could not check proof status.",
    });
  }
}

export async function getTransactionStatus(txHash: string): Promise<
  | {
      success: true;
      status: TransactionStatus;
    }
  | ApiActionError
> {
  const limit = await checkRateLimit("api:status");
  if (!limit.allowed) {
    return makeRateLimitError("status", limit.reason, limit.retryAfterSeconds);
  }

  const trimmedHash = typeof txHash === "string" ? txHash.trim() : "";
  if (!trimmedHash || trimmedHash.length > 128) {
    return {
      success: false,
      error: "Invalid transaction hash.",
      recoveryAction: "final_refusal",
    };
  }

  const cfg = ensureApiConfig();
  if (!cfg.ok) {
    return {
      success: false,
      error: cfg.error,
      recoveryAction: "final_refusal",
    };
  }

  try {
    const result = await txStatus({
      body: { hash: trimmedHash },
      throwOnError: false,
    });
    if (!result.data) {
      return makeCallError({
        callKind: "status",
        response: result.response,
        error: result.error,
        fallbackMessage: "Could not check transaction status.",
      });
    }
    return { success: true, status: result.data };
  } catch (error: unknown) {
    return makeCallError({
      callKind: "status",
      error,
      fallbackMessage: "Could not check transaction status.",
    });
  }
}

export async function sendTransaction(transaction: string): Promise<
  | {
      success: true;
      reply: SendTransactionReply;
    }
  | ApiActionError
> {
  const limit = await checkRateLimit("api:send");
  if (!limit.allowed) {
    return makeRateLimitError("send", limit.reason, limit.retryAfterSeconds);
  }

  if (
    typeof transaction !== "string" ||
    transaction.length === 0 ||
    new TextEncoder().encode(transaction).byteLength > MAX_SERIALIZED_TX_BYTES
  ) {
    return {
      success: false,
      error: "Invalid or oversized transaction payload.",
      recoveryAction: "final_refusal",
    };
  }

  const cfg = ensureApiConfig();
  if (!cfg.ok) {
    return {
      success: false,
      error: cfg.error,
      recoveryAction: "final_refusal",
    };
  }

  try {
    const result = await sendTransactionApi({
      body: { transaction },
      throwOnError: false,
    });
    if (!result.data) {
      return makeCallError({
        callKind: "send",
        response: result.response,
        error: result.error,
        fallbackMessage: "Failed to broadcast transaction.",
      });
    }
    return { success: true, reply: result.data };
  } catch (error: unknown) {
    return makeCallError({
      callKind: "send",
      error,
      fallbackMessage: "Failed to broadcast transaction.",
    });
  }
}

export async function balance(address: string): Promise<
  | {
      success: true;
      balance: number | undefined;
      hasAccount: boolean;
    }
  | ApiActionError
> {
  const limit = await checkRateLimit("api:read");
  if (!limit.allowed) {
    return makeRateLimitError("read", limit.reason, limit.retryAfterSeconds);
  }

  if (!isValidMinaAddress(address)) {
    return {
      success: false,
      error: "Invalid Mina address.",
      recoveryAction: "final_refusal",
    };
  }

  const cfg = ensureApiConfig();
  if (!cfg.ok) {
    return {
      success: false,
      error: cfg.error,
      recoveryAction: "final_refusal",
    };
  }

  try {
    const result = await getTokenBalance({
      body: { address },
      throwOnError: false,
    });
    if (!result.data) {
      return makeCallError({
        callKind: "read",
        response: result.response,
        error: result.error,
        fallbackMessage: "Could not read account balance.",
      });
    }
    return {
      success: true,
      balance: result.data.balance,
      hasAccount: result.data.hasAccount ?? false,
    };
  } catch (error: unknown) {
    return makeCallError({
      callKind: "read",
      error,
      fallbackMessage: "Could not read account balance.",
    });
  }
}

export async function getTransactions(params: {
  collectionAddress: string;
  nftAddress?: string;
}): Promise<
  | {
      success: true;
      transactions: TransactionData[];
    }
  | ApiActionError
> {
  const limit = await checkRateLimit("api:read");
  if (!limit.allowed) {
    return makeRateLimitError("read", limit.reason, limit.retryAfterSeconds);
  }

  if (!isPlainObject(params) || !isValidMinaAddress(params.collectionAddress)) {
    return {
      success: false,
      error: "Invalid collection address.",
      recoveryAction: "final_refusal",
    };
  }
  if (params.nftAddress !== undefined && !isValidMinaAddress(params.nftAddress)) {
    return {
      success: false,
      error: "Invalid NFT address.",
      recoveryAction: "final_refusal",
    };
  }

  const cfg = ensureApiConfig();
  if (!cfg.ok) {
    return {
      success: false,
      error: cfg.error,
      recoveryAction: "final_refusal",
    };
  }

  try {
    const result = await getTransactionsApi({
      body: {
        tokenAddress: params.collectionAddress,
        ...(params.nftAddress ? { address: params.nftAddress } : {}),
      },
      throwOnError: false,
    });
    if (!result.data) {
      return makeCallError({
        callKind: "read",
        response: result.response,
        error: result.error,
        fallbackMessage: "Could not load transactions.",
      });
    }
    return {
      success: true,
      transactions: result.data.transactions ?? [],
    };
  } catch (error: unknown) {
    return makeCallError({
      callKind: "read",
      error,
      fallbackMessage: "Could not load transactions.",
    });
  }
}

export async function getUserTransactions(params: {
  collectionAddresses: string[];
  userAddress: string;
}): Promise<
  | {
      success: true;
      transactions: TransactionData[];
      truncated?: boolean;
      partialError?: string;
    }
  | ApiActionError
> {
  if (!isPlainObject(params) || !isValidMinaAddress(params.userAddress)) {
    return {
      success: false,
      error: "Invalid user address.",
      recoveryAction: "final_refusal",
    };
  }

  if (!Array.isArray(params.collectionAddresses)) {
    return {
      success: false,
      error: "Invalid collection address list.",
      recoveryAction: "final_refusal",
    };
  }

  const validUnique = Array.from(
    new Set(params.collectionAddresses.filter((a) => isValidMinaAddress(a)))
  );
  const truncated = validUnique.length > MAX_COLLECTIONS_PER_TX_QUERY;
  const bounded = validUnique.slice(0, MAX_COLLECTIONS_PER_TX_QUERY);

  const limit = await checkRateLimit("api:read", Math.max(1, bounded.length));
  if (!limit.allowed) {
    return makeRateLimitError("read", limit.reason, limit.retryAfterSeconds);
  }

  const cfg = ensureApiConfig();
  if (!cfg.ok) {
    return {
      success: false,
      error: cfg.error,
      recoveryAction: "final_refusal",
    };
  }

  const transactions: TransactionData[] = [];
  let failedCount = 0;
  let lastError: string | undefined;

  for (const collectionAddress of bounded) {
    try {
      const result = await getTransactionsApi({
        body: {
          tokenAddress: collectionAddress,
          address: params.userAddress,
        },
        throwOnError: false,
      });
      if (result.data?.transactions && Array.isArray(result.data.transactions)) {
        transactions.push(...result.data.transactions);
      } else {
        failedCount += 1;
        lastError = extractBackendErrorMessage(
          result.error,
          "Could not load transactions."
        );
      }
    } catch (error: unknown) {
      failedCount += 1;
      lastError = extractBackendErrorMessage(
        error,
        "Could not load transactions."
      );
    }
  }

  if (bounded.length > 0 && failedCount === bounded.length) {
    return {
      success: false,
      error: lastError ?? "Could not load transactions.",
      recoveryAction: "retry_call",
    };
  }

  return {
    success: true,
    transactions,
    ...(truncated ? { truncated: true } : {}),
    ...(failedCount > 0
      ? {
          partialError:
            "Some collection transactions could not be loaded right now.",
        }
      : {}),
  };
}

export async function getTokenHolders(params: {
  collectionAddress: string;
}): Promise<
  | {
      success: true;
      tokenHolders: TokenHolder[];
    }
  | ApiActionError
> {
  const limit = await checkRateLimit("api:read");
  if (!limit.allowed) {
    return makeRateLimitError("read", limit.reason, limit.retryAfterSeconds);
  }

  if (!isPlainObject(params) || !isValidMinaAddress(params.collectionAddress)) {
    return {
      success: false,
      error: "Invalid collection address.",
      recoveryAction: "final_refusal",
    };
  }

  const cfg = ensureApiConfig();
  if (!cfg.ok) {
    return {
      success: false,
      error: cfg.error,
      recoveryAction: "final_refusal",
    };
  }

  try {
    const result = await getTokenHoldersApi({
      body: { address: params.collectionAddress },
      throwOnError: false,
    });
    if (!result.data) {
      return makeCallError({
        callKind: "read",
        response: result.response,
        error: result.error,
        fallbackMessage: "Could not load holders.",
      });
    }
    return {
      success: true,
      tokenHolders: result.data.holders ?? [],
    };
  } catch (error: unknown) {
    return makeCallError({
      callKind: "read",
      error,
      fallbackMessage: "Could not load holders.",
    });
  }
}

export async function storeNft(params: {
  nft: CmsnftData;
  signature: string;
}): Promise<{ success: true; id?: number } | ApiActionError> {
  const limit = await checkRateLimit("api:send");
  if (!limit.allowed) {
    return makeRateLimitError("send", limit.reason, limit.retryAfterSeconds);
  }

  if (
    !isPlainObject(params) ||
    !isPlainObject(params.nft) ||
    typeof params.signature !== "string" ||
    params.signature.length === 0 ||
    new TextEncoder().encode(params.signature).byteLength >
      MAX_CMS_SIGNATURE_BYTES
  ) {
    return {
      success: false,
      error: "Invalid draft NFT or signature payload.",
      recoveryAction: "final_refusal",
    };
  }

  const nftBytes = serializedByteLength(params.nft);
  if (nftBytes === null || nftBytes > MAX_CMS_NFT_BYTES) {
    return {
      success: false,
      error: "Draft NFT payload is too large.",
      recoveryAction: "final_refusal",
    };
  }

  if (!isValidMinaAddress(params.nft.collectionAddress)) {
    return {
      success: false,
      error: "Invalid collection address.",
      recoveryAction: "final_refusal",
    };
  }
  // params.nft is signed by the wallet, so validate raw fields strictly without mutating params.nft
  const draftNameCheck = validateFieldByteLength(
    params.nft.name,
    "name",
    MAX_FIELD_STRING_BYTES,
    { rejectOuterWhitespace: true }
  );
  if (!draftNameCheck.valid) {
    return {
      success: false,
      error: draftNameCheck.error,
      recoveryAction: "final_refusal",
    };
  }
  if (params.nft.symbol !== undefined) {
    const draftSymbolCheck = validateFieldByteLength(
      params.nft.symbol,
      "symbol",
      MAX_SYMBOL_BYTES,
      { rejectOuterWhitespace: true }
    );
    if (!draftSymbolCheck.valid) {
      return {
        success: false,
        error: draftSymbolCheck.error,
        recoveryAction: "final_refusal",
      };
    }
  }
  if (
    params.nft.description !== undefined &&
    (typeof params.nft.description !== "string" ||
      params.nft.description.length > 500)
  ) {
    return {
      success: false,
      error: "Draft NFT description must be at most 500 characters.",
      recoveryAction: "final_refusal",
    };
  }
  if (
    params.nft.imageURL !== undefined &&
    params.nft.imageURL !== "" &&
    !isAllowedPinataIpfsUrl(params.nft.imageURL)
  ) {
    return {
      success: false,
      error: "Draft NFT image URL must be hosted on gateway.pinata.cloud/ipfs/.",
      recoveryAction: "final_refusal",
    };
  }
  const traitsCheck = validateTraitsList(params.nft.traits, {
    strictRaw: true,
  });
  if (!traitsCheck.valid) {
    return {
      success: false,
      error: traitsCheck.error,
      recoveryAction: "final_refusal",
    };
  }
  const draftDataTypeErr = validateNftDataFields(
    params.nft.nftData,
    "Draft NFT"
  );
  if (draftDataTypeErr) {
    return {
      success: false,
      error: draftDataTypeErr,
      recoveryAction: "final_refusal",
    };
  }
  const draftPermCheck = validateNftPermissionsCombination(
    resolveNftPermissionFlags(params.nft.nftData)
  );
  if (!draftPermCheck.valid) {
    return {
      success: false,
      error: draftPermCheck.error,
      recoveryAction: "final_refusal",
    };
  }

  const storeSigCheck = validateCmsStoreSignatureEnvelope({
    signature: params.signature,
    collectionAddress: params.nft.collectionAddress,
    nftName: params.nft.name,
    nft: params.nft,
  });
  if (!storeSigCheck.valid) {
    return {
      success: false,
      error: storeSigCheck.error,
      recoveryAction: "final_refusal",
    };
  }

  const cfg = ensureApiConfig();
  if (!cfg.ok) {
    return {
      success: false,
      error: cfg.error,
      recoveryAction: "final_refusal",
    };
  }

  try {
    const result = await cmsStoreNft({
      body: { nft: params.nft, signature: params.signature },
      throwOnError: false,
    });
    if (!result.data) {
      return makeCallError({
        callKind: "send",
        response: result.response,
        error: result.error,
        fallbackMessage: "Could not save draft NFT.",
      });
    }
    const parsedReply = parseCmsStoreReply(result.data);
    if (!parsedReply.success) {
      return makeCallError({
        callKind: "send",
        response: result.response,
        error: result.data,
        fallbackMessage: "Could not save draft NFT.",
      });
    }
    return parsedReply;
  } catch (error: unknown) {
    return makeCallError({
      callKind: "send",
      error,
      fallbackMessage: "Could not save draft NFT.",
    });
  }
}

export async function readNft(params: {
  collectionAddress: string;
  nftName?: string;
  signature: string;
}): Promise<
  | {
      success: true;
      nfts: CmsnftData[];
    }
  | ApiActionError
> {
  const limit = await checkRateLimit("api:read");
  if (!limit.allowed) {
    return makeRateLimitError("read", limit.reason, limit.retryAfterSeconds);
  }

  if (!isPlainObject(params) || !isValidMinaAddress(params.collectionAddress)) {
    return {
      success: false,
      error: "Invalid collection address.",
      recoveryAction: "final_refusal",
    };
  }
  let normalizedNftName: string | undefined;
  if (params.nftName !== undefined) {
    const readNameCheck = validateFieldByteLength(
      params.nftName,
      "name",
      MAX_FIELD_STRING_BYTES
    );
    if (!readNameCheck.valid) {
      return {
        success: false,
        error: readNameCheck.error,
        recoveryAction: "final_refusal",
      };
    }
    normalizedNftName = readNameCheck.trimmed;
  }
  if (
    typeof params.signature !== "string" ||
    utf8ByteLength(params.signature) > MAX_SIGNATURE_BYTES
  ) {
    return {
      success: false,
      error: "A valid wallet signature is required to view saved drafts.",
      recoveryAction: "final_refusal",
    };
  }
  const sigCheck = validateCmsReadSignatureEnvelope({
    signature: params.signature,
    collectionAddress: params.collectionAddress,
  });
  if (!sigCheck.valid) {
    return {
      success: false,
      error: sigCheck.error,
      recoveryAction: "final_refusal",
    };
  }

  const cfg = ensureApiConfig();
  if (!cfg.ok) {
    return {
      success: false,
      error: cfg.error,
      recoveryAction: "final_refusal",
    };
  }

  try {
    const result = await cmsReadNft({
      body: {
        collectionAddress: params.collectionAddress,
        ...(normalizedNftName ? { nftName: normalizedNftName } : {}),
        signature: params.signature,
      },
      throwOnError: false,
    });
    if (!result.data) {
      return makeCallError({
        callKind: "read",
        response: result.response,
        error: result.error,
        fallbackMessage: "Could not read saved draft NFTs.",
      });
    }
    return {
      success: true,
      nfts: result.data.nfts ?? [],
    };
  } catch (error: unknown) {
    return makeCallError({
      callKind: "read",
      error,
      fallbackMessage: "Could not read saved draft NFTs.",
    });
  }
}

export async function deleteNft(params: {
  collectionAddress: string;
  id: number;
  signature: string;
}): Promise<
  | {
      success: true;
      deleted?: number;
    }
  | ApiActionError
> {
  const limit = await checkRateLimit("api:send");
  if (!limit.allowed) {
    return makeRateLimitError("send", limit.reason, limit.retryAfterSeconds);
  }

  if (!isPlainObject(params) || !isValidMinaAddress(params.collectionAddress)) {
    return {
      success: false,
      error: "Invalid collection address.",
      recoveryAction: "final_refusal",
    };
  }
  const validId = extractPositiveDraftId(params.id);
  if (validId === undefined) {
    return {
      success: false,
      error: "Invalid draft ID.",
      recoveryAction: "final_refusal",
    };
  }
  if (
    typeof params.signature !== "string" ||
    utf8ByteLength(params.signature) > MAX_SIGNATURE_BYTES
  ) {
    return {
      success: false,
      error: "A valid wallet signature is required to delete a saved draft.",
      recoveryAction: "final_refusal",
    };
  }
  const sigCheck = validateCmsDeleteSignatureEnvelope({
    signature: params.signature,
    collectionAddress: params.collectionAddress,
    id: validId,
  });
  if (!sigCheck.valid) {
    return {
      success: false,
      error: sigCheck.error,
      recoveryAction: "final_refusal",
    };
  }

  const cfg = ensureApiConfig();
  if (!cfg.ok) {
    return {
      success: false,
      error: cfg.error,
      recoveryAction: "final_refusal",
    };
  }

  try {
    const response = await fetch(`${cfg.baseUrl}/nft/cms/delete`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": cfg.apiKey,
      },
      body: JSON.stringify({
        collectionAddress: params.collectionAddress,
        id: validId,
        signature: params.signature,
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });

    const contentType = (
      response.headers.get("content-type") ?? ""
    ).toLowerCase();
    let parsed: unknown;
    if (contentType.includes("application/json")) {
      try {
        parsed = await response.json();
      } catch {
        parsed = undefined;
      }
    }

    if (!response.ok) {
      if (response.status === 404 && parsed === undefined) {
        return {
          success: false,
          error: "Deleting saved drafts is not enabled on the API server yet.",
          recoveryAction: "final_refusal",
        };
      }
      return makeCallError({
        callKind: "send",
        response,
        error: parsed,
        fallbackMessage: "Could not delete saved draft.",
      });
    }

    if (response.status !== 204 && !isPlainObject(parsed)) {
      return makeCallError({
        callKind: "send",
        response,
        fallbackMessage: "Could not delete saved draft.",
      });
    }

    if (isPlainObject(parsed)) {
      const hasTruthyError =
        parsed.error !== undefined &&
        parsed.error !== null &&
        parsed.error !== false &&
        (typeof parsed.error !== "string" || parsed.error.trim().length > 0);
      if (
        ("success" in parsed && parsed.success !== true) ||
        (parsed.success !== true && hasTruthyError)
      ) {
        return makeCallError({
          callKind: "send",
          response,
          error: parsed,
          fallbackMessage: "Could not delete saved draft.",
        });
      }
    }

    const deleted =
      isPlainObject(parsed) &&
      typeof parsed.deleted === "number" &&
      Number.isSafeInteger(parsed.deleted) &&
      parsed.deleted >= 0
        ? parsed.deleted
        : undefined;

    return {
      success: true,
      ...(deleted !== undefined ? { deleted } : {}),
    };
  } catch (error: unknown) {
    return makeCallError({
      callKind: "send",
      error,
      fallbackMessage: "Could not delete saved draft.",
    });
  }
}
