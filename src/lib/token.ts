import type {
  CollectionInfo,
  NftApproveTransactionParams,
  NftBuyTransactionParams,
  NftInfo,
  NftSellTransactionParams,
  NftTransferTransactionParams,
} from "@silvana-one/api";

export type { NftInfo, CollectionInfo };

export type TokenAction = "mint" | "transfer" | "sell" | "approve" | "buy";

export interface MintAddress {
  amount: number | "" | undefined;
  address: string;
}

export interface Trait {
  key: string;
  value: string;
  isPrivate?: boolean;
}

export interface NftPermissionFlags {
  canChangeOwnerByProof: boolean;
  canTransfer: boolean;
  canApprove: boolean;
  canChangeMetadata: boolean;
  canChangeStorage: boolean;
  canChangeName: boolean;
  canChangeMetadataVerificationKeyHash: boolean;
  canPause: boolean;
  isPaused: boolean;
  requireOwnerAuthorizationToUpgrade: boolean;
}

export const DEFAULT_NFT_PERMISSIONS: Readonly<NftPermissionFlags> =
  Object.freeze({
    canChangeOwnerByProof: false,
    canTransfer: true,
    canApprove: true,
    canChangeMetadata: false,
    canChangeStorage: false,
    canChangeName: false,
    canChangeMetadataVerificationKeyHash: false,
    canPause: true,
    isPaused: false,
    requireOwnerAuthorizationToUpgrade: false,
  });

export interface CollectionPermissionFlags {
  requireTransferApproval: boolean;
  mintingIsLimited: boolean;
}

export const DEFAULT_COLLECTION_PERMISSIONS: Readonly<CollectionPermissionFlags> =
  Object.freeze({
    requireTransferApproval: false,
    mintingIsLimited: false,
  });

export function resolveNftPermissionFlags(
  perms?: Partial<NftPermissionFlags>
): NftPermissionFlags {
  return {
    canChangeOwnerByProof: Boolean(
      perms?.canChangeOwnerByProof ??
        DEFAULT_NFT_PERMISSIONS.canChangeOwnerByProof
    ),
    canTransfer: Boolean(
      perms?.canTransfer ?? DEFAULT_NFT_PERMISSIONS.canTransfer
    ),
    canApprove: Boolean(
      perms?.canApprove ?? DEFAULT_NFT_PERMISSIONS.canApprove
    ),
    canChangeMetadata: Boolean(
      perms?.canChangeMetadata ?? DEFAULT_NFT_PERMISSIONS.canChangeMetadata
    ),
    canChangeStorage: Boolean(
      perms?.canChangeStorage ?? DEFAULT_NFT_PERMISSIONS.canChangeStorage
    ),
    canChangeName: Boolean(
      perms?.canChangeName ?? DEFAULT_NFT_PERMISSIONS.canChangeName
    ),
    canChangeMetadataVerificationKeyHash: Boolean(
      perms?.canChangeMetadataVerificationKeyHash ??
        DEFAULT_NFT_PERMISSIONS.canChangeMetadataVerificationKeyHash
    ),
    canPause: Boolean(perms?.canPause ?? DEFAULT_NFT_PERMISSIONS.canPause),
    isPaused: Boolean(perms?.isPaused ?? DEFAULT_NFT_PERMISSIONS.isPaused),
    requireOwnerAuthorizationToUpgrade: Boolean(
      perms?.requireOwnerAuthorizationToUpgrade ??
        DEFAULT_NFT_PERMISSIONS.requireOwnerAuthorizationToUpgrade
    ),
  };
}

export function validateNftPermissionsCombination(
  perms: Pick<NftPermissionFlags, "canPause" | "isPaused">
): { valid: true } | { valid: false; error: string } {
  if (perms.isPaused && !perms.canPause) {
    return {
      valid: false,
      error:
        'Cannot enable "Is paused" when "Can pause" is turned off — the contract requires "Can pause" to resume a paused NFT.',
    };
  }
  return { valid: true };
}

const STRICT_NON_NEGATIVE_NUMBER_RE = /^(?:0|[1-9]\d*)(?:\.\d+)?$/;

export function buildNftDataPayload(params: {
  nftPermissions?: Partial<NftPermissions>;
  owner?: string;
}): NftPermissionFlags & {
  owner?: string;
  id?: string;
  metadataVerificationKeyHash?: string;
} {
  const flags = resolveNftPermissionFlags(params.nftPermissions);
  const resolvedOwner = params.owner ?? params.nftPermissions?.owner;
  const trimmedOwner =
    typeof resolvedOwner === "string" ? resolvedOwner.trim() : "";
  const rawId = params.nftPermissions?.id;
  const serializedId =
    typeof rawId === "bigint"
      ? rawId.toString()
      : typeof rawId === "string" && rawId.trim() !== ""
        ? rawId.trim()
        : undefined;
  const metadataVerificationKeyHash =
    params.nftPermissions?.metadataVerificationKeyHash;
  const trimmedMetadataVkHash =
    typeof metadataVerificationKeyHash === "string"
      ? metadataVerificationKeyHash.trim()
      : "";
  return {
    ...flags,
    ...(trimmedOwner !== "" ? { owner: trimmedOwner } : {}),
    ...(serializedId !== undefined ? { id: serializedId } : {}),
    ...(trimmedMetadataVkHash !== ""
      ? { metadataVerificationKeyHash: trimmedMetadataVkHash }
      : {}),
  };
}

export function buildCollectionDataPayload(
  collectionPermissions?: Partial<CollectionPermissions>
): {
  requireTransferApproval: boolean;
  mintingIsLimited: boolean;
  royaltyFee?: number;
  transferFee?: number;
} {
  const rawTransferFee = collectionPermissions?.transferFee;
  let transferFee: number | undefined;
  if (typeof rawTransferFee === "number") {
    transferFee = rawTransferFee;
  } else if (typeof rawTransferFee === "bigint" && rawTransferFee >= BigInt(0)) {
    transferFee = Number(rawTransferFee);
  } else if (typeof rawTransferFee === "string") {
    const trimmed = rawTransferFee.trim();
    if (STRICT_NON_NEGATIVE_NUMBER_RE.test(trimmed)) {
      transferFee = Number(trimmed);
    }
  }
  const royaltyFee = collectionPermissions?.royaltyFee;
  return {
    requireTransferApproval: Boolean(
      collectionPermissions?.requireTransferApproval ??
        DEFAULT_COLLECTION_PERMISSIONS.requireTransferApproval
    ),
    mintingIsLimited: Boolean(
      collectionPermissions?.mintingIsLimited ??
        DEFAULT_COLLECTION_PERMISSIONS.mintingIsLimited
    ),
    ...(typeof royaltyFee === "number" &&
    Number.isFinite(royaltyFee) &&
    royaltyFee >= 0
      ? { royaltyFee }
      : {}),
    ...(transferFee !== undefined &&
    Number.isFinite(transferFee) &&
    transferFee >= 0
      ? { transferFee }
      : {}),
  };
}

export class NftPermissions {
  owner: string | undefined;
  id?: bigint | string;
  canChangeOwnerByProof: boolean;
  canTransfer: boolean;
  canApprove: boolean;
  canChangeMetadata: boolean;
  canChangeStorage: boolean;
  canChangeName: boolean;
  canChangeMetadataVerificationKeyHash: boolean;
  canPause: boolean;
  isPaused: boolean;
  requireOwnerAuthorizationToUpgrade: boolean;
  metadataVerificationKeyHash: string | undefined;

  constructor(
    params: {
      owner?: string;
      id?: bigint | string;
      canChangeOwnerByProof?: boolean;
      canTransfer?: boolean;
      canApprove?: boolean;
      canChangeMetadata?: boolean;
      canChangeStorage?: boolean;
      canChangeName?: boolean;
      canChangeMetadataVerificationKeyHash?: boolean;
      canPause?: boolean;
      isPaused?: boolean;
      requireOwnerAuthorizationToUpgrade?: boolean;
      metadataVerificationKeyHash?: string;
    } = {}
  ) {
    const flags = resolveNftPermissionFlags(params);
    this.owner = params.owner ?? undefined;
    this.id = params.id ?? undefined;
    this.canChangeOwnerByProof = flags.canChangeOwnerByProof;
    this.canTransfer = flags.canTransfer;
    this.canApprove = flags.canApprove;
    this.canChangeMetadata = flags.canChangeMetadata;
    this.canChangeStorage = flags.canChangeStorage;
    this.canChangeName = flags.canChangeName;
    this.canChangeMetadataVerificationKeyHash =
      flags.canChangeMetadataVerificationKeyHash;
    this.canPause = flags.canPause;
    this.isPaused = flags.isPaused;
    this.requireOwnerAuthorizationToUpgrade =
      flags.requireOwnerAuthorizationToUpgrade;
    this.metadataVerificationKeyHash =
      params.metadataVerificationKeyHash ?? undefined;
  }

  isEqual(other: NftPermissions): boolean {
    return (
      this.owner === other.owner &&
      this.id === other.id &&
      this.canChangeOwnerByProof === other.canChangeOwnerByProof &&
      this.canTransfer === other.canTransfer &&
      this.canApprove === other.canApprove &&
      this.canChangeMetadata === other.canChangeMetadata &&
      this.canChangeStorage === other.canChangeStorage &&
      this.canChangeName === other.canChangeName &&
      this.canChangeMetadataVerificationKeyHash ===
        other.canChangeMetadataVerificationKeyHash &&
      this.canPause === other.canPause &&
      this.isPaused === other.isPaused &&
      this.requireOwnerAuthorizationToUpgrade ===
        other.requireOwnerAuthorizationToUpgrade &&
      this.metadataVerificationKeyHash === other.metadataVerificationKeyHash
    );
  }

  isDefault(): boolean {
    return (
      this.owner === undefined &&
      this.id === undefined &&
      this.metadataVerificationKeyHash === undefined &&
      this.canChangeOwnerByProof ===
        DEFAULT_NFT_PERMISSIONS.canChangeOwnerByProof &&
      this.canTransfer === DEFAULT_NFT_PERMISSIONS.canTransfer &&
      this.canApprove === DEFAULT_NFT_PERMISSIONS.canApprove &&
      this.canChangeMetadata === DEFAULT_NFT_PERMISSIONS.canChangeMetadata &&
      this.canChangeStorage === DEFAULT_NFT_PERMISSIONS.canChangeStorage &&
      this.canChangeName === DEFAULT_NFT_PERMISSIONS.canChangeName &&
      this.canChangeMetadataVerificationKeyHash ===
        DEFAULT_NFT_PERMISSIONS.canChangeMetadataVerificationKeyHash &&
      this.canPause === DEFAULT_NFT_PERMISSIONS.canPause &&
      this.isPaused === DEFAULT_NFT_PERMISSIONS.isPaused &&
      this.requireOwnerAuthorizationToUpgrade ===
        DEFAULT_NFT_PERMISSIONS.requireOwnerAuthorizationToUpgrade
    );
  }
}

export class CollectionPermissions {
  royaltyFee?: number;
  transferFee?: number | bigint | string;
  requireTransferApproval: boolean;
  mintingIsLimited: boolean;

  constructor(
    params: {
      royaltyFee?: number;
      transferFee?: number | bigint | string;
      requireTransferApproval?: boolean;
      mintingIsLimited?: boolean;
    } = {}
  ) {
    this.royaltyFee = params.royaltyFee ?? undefined;
    this.transferFee = params.transferFee ?? undefined;
    this.requireTransferApproval = Boolean(
      params.requireTransferApproval ??
        DEFAULT_COLLECTION_PERMISSIONS.requireTransferApproval
    );
    this.mintingIsLimited = Boolean(
      params.mintingIsLimited ?? DEFAULT_COLLECTION_PERMISSIONS.mintingIsLimited
    );
  }

  isEqual(other: CollectionPermissions): boolean {
    return (
      this.royaltyFee === other.royaltyFee &&
      this.transferFee === other.transferFee &&
      this.requireTransferApproval === other.requireTransferApproval &&
      this.mintingIsLimited === other.mintingIsLimited
    );
  }

  isDefault(): boolean {
    const defaultPermissions = new CollectionPermissions();
    return this.isEqual(defaultPermissions);
  }
}

export interface Permissions {
  nft: NftPermissions;
  collection: CollectionPermissions;
}

export interface SourceDraftRef {
  collectionAddress: string;
  cmsId: number;
  nftName?: string;
}

export interface LaunchCollectionData {
  mintType: "collection" | "nft";
  collectionAddress?: string;
  symbol: string;
  name: string;
  description?: string;
  image?: File;
  imageURL?: string;
  banner?: File;
  bannerURL?: string;
  adminAddress: string;
  traits: Trait[];
  nftPermissions?: NftPermissions;
  collectionPermissions?: CollectionPermissions;
  sourceDraft?: SourceDraftRef;
}

export interface LaunchNftData extends LaunchCollectionData {
  mintType: "nft";
  collectionAddress: string;
  imageURL: string;
  nftPermissions: NftPermissions;
}

export type TokenActionTransactionParams =
  | NftTransferTransactionParams
  | NftApproveTransactionParams
  | NftSellTransactionParams
  | NftBuyTransactionParams;

export interface TokenActionData {
  nftName: string;
  collectionName: string;
  nftAddress: string;
  collectionAddress: string;
  txs: TokenActionTransactionParams[];
}
