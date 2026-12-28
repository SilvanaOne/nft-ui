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
import { checkRateLimit } from "./server/rate-limit";
import {
  MAX_COLLECTIONS_PER_TX_QUERY,
  isAllowedPinataIpfsUrl,
  isValidMinaAddress,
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
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function serializedByteLength(value: unknown): number | null {
  try {
    return new TextEncoder().encode(JSON.stringify(value)).byteLength;
  } catch {
    return null;
  }
}

function validateTraitsList(traits: unknown): string | null {
  if (traits === undefined) return null;
  if (!Array.isArray(traits)) return "Traits must be an array.";
  if (traits.length > MAX_TRAITS_COUNT) {
    return `At most ${MAX_TRAITS_COUNT} traits are allowed.`;
  }
  for (const trait of traits) {
    if (!isPlainObject(trait)) return "Invalid trait entry.";
    if (
      typeof trait.key !== "string" ||
      trait.key.length === 0 ||
      trait.key.length > 64
    ) {
      return "Trait key must be between 1 and 64 characters.";
    }
    if (
      typeof trait.value !== "string" &&
      typeof trait.value !== "number"
    ) {
      return "Trait value must be a string or number.";
    }
    if (typeof trait.value === "string" && trait.value.length > 128) {
      return "Trait value is too long.";
    }
  }
  return null;
}

let configuredKey: string | undefined;

function ensureApiConfig(): { ok: true } | { ok: false; error: string } {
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
  return { ok: true };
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
  reason?: "limit" | "global_limit" | "unavailable"
): ApiActionError {
  const message =
    reason === "unavailable"
      ? "Service rate-limit check is temporarily unavailable. Please try again shortly."
      : "Too many requests. Please wait a moment before trying again.";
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
  if (!limit.allowed) return makeRateLimitError("read", limit.reason);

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
  const limit = await checkRateLimit("api:build");
  if (!limit.allowed) return makeRateLimitError("build", limit.reason);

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
    typeof params.collectionName !== "string" ||
    params.collectionName.trim().length === 0 ||
    params.collectionName.trim().length > 64
  ) {
    return {
      success: false,
      error: "Collection name must be between 1 and 64 characters.",
      recoveryAction: "final_refusal",
    };
  }
  if (
    params.symbol !== undefined &&
    (typeof params.symbol !== "string" || params.symbol.trim().length > 6)
  ) {
    return {
      success: false,
      error: "Collection symbol must be at most 6 characters.",
      recoveryAction: "final_refusal",
    };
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
  const masterMeta = params.masterNFT?.metadata;
  if (
    !isPlainObject(masterMeta) ||
    typeof masterMeta.name !== "string" ||
    masterMeta.name.trim().length === 0 ||
    masterMeta.name.trim().length > 64
  ) {
    return {
      success: false,
      error: "Master NFT name must be between 1 and 64 characters.",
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
  const traitsError = validateTraitsList(masterMeta.traits);
  if (traitsError) {
    return {
      success: false,
      error: traitsError,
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
    const result = await launchNftCollection({
      body: params,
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
  const limit = await checkRateLimit("api:build");
  if (!limit.allowed) return makeRateLimitError("build", limit.reason);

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
      new TextEncoder().encode(params.memo).byteLength > 32)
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
  const nftMeta = params.nftMintParams?.metadata;
  if (
    !isPlainObject(nftMeta) ||
    typeof nftMeta.name !== "string" ||
    nftMeta.name.trim().length === 0 ||
    nftMeta.name.trim().length > 64
  ) {
    return {
      success: false,
      error: "NFT name must be between 1 and 64 characters.",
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
  const traitsError = validateTraitsList(nftMeta.traits);
  if (traitsError) {
    return {
      success: false,
      error: traitsError,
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
    const result = await mintNft({
      body: params,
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
  const limit = await checkRateLimit("api:build");
  if (!limit.allowed) return makeRateLimitError("build", limit.reason);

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
      new TextEncoder().encode(params.memo).byteLength > 32)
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
  if (!limit.allowed) return makeRateLimitError("prove", limit.reason);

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
  if (!limit.allowed) return makeRateLimitError("status", limit.reason);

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
  if (!limit.allowed) return makeRateLimitError("status", limit.reason);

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
  if (!limit.allowed) return makeRateLimitError("send", limit.reason);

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
  if (!limit.allowed) return makeRateLimitError("read", limit.reason);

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
  if (!limit.allowed) return makeRateLimitError("read", limit.reason);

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
  if (!limit.allowed) return makeRateLimitError("read", limit.reason);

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
  if (!limit.allowed) return makeRateLimitError("read", limit.reason);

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
}): Promise<{ success: true } | ApiActionError> {
  const limit = await checkRateLimit("api:send");
  if (!limit.allowed) return makeRateLimitError("send", limit.reason);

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
  if (
    typeof params.nft.name !== "string" ||
    params.nft.name.trim().length === 0 ||
    params.nft.name.trim().length > 64
  ) {
    return {
      success: false,
      error: "Draft NFT name must be between 1 and 64 characters.",
      recoveryAction: "final_refusal",
    };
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
  const traitsError = validateTraitsList(params.nft.traits);
  if (traitsError) {
    return {
      success: false,
      error: traitsError,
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
    return { success: true };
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
  signature?: string;
}): Promise<
  | {
      success: true;
      nfts: CmsnftData[];
    }
  | ApiActionError
> {
  const limit = await checkRateLimit("api:read");
  if (!limit.allowed) return makeRateLimitError("read", limit.reason);

  if (!isPlainObject(params) || !isValidMinaAddress(params.collectionAddress)) {
    return {
      success: false,
      error: "Invalid collection address.",
      recoveryAction: "final_refusal",
    };
  }
  if (
    params.nftName !== undefined &&
    (typeof params.nftName !== "string" || params.nftName.length > 64)
  ) {
    return {
      success: false,
      error: "Invalid NFT name.",
      recoveryAction: "final_refusal",
    };
  }
  if (
    params.signature !== undefined &&
    (typeof params.signature !== "string" ||
      new TextEncoder().encode(params.signature).byteLength > MAX_SIGNATURE_BYTES)
  ) {
    return {
      success: false,
      error: "Invalid signature.",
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
        ...(params.nftName ? { nftName: params.nftName } : {}),
        ...(params.signature ? { signature: params.signature } : {}),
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
