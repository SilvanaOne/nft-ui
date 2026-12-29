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

export class NftPermissions {
  owner: string | undefined;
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
    this.owner = params.owner;
    this.id = params.id;
    this.canChangeOwnerByProof = params.canChangeOwnerByProof;
    this.canTransfer = params.canTransfer;
    this.canApprove = params.canApprove;
    this.canChangeMetadata = params.canChangeMetadata;
    this.canChangeStorage = params.canChangeStorage;
    this.canChangeName = params.canChangeName;
    this.canChangeMetadataVerificationKeyHash =
      params.canChangeMetadataVerificationKeyHash;
    this.canPause = params.canPause;
    this.isPaused = params.isPaused;
    this.requireOwnerAuthorizationToUpgrade =
      params.requireOwnerAuthorizationToUpgrade;
    this.metadataVerificationKeyHash = params.metadataVerificationKeyHash;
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
      (this.canChangeOwnerByProof ?? false) === false &&
      (this.canTransfer ?? true) === true &&
      (this.canApprove ?? true) === true &&
      (this.canChangeMetadata ?? false) === false &&
      (this.canChangeStorage ?? false) === false &&
      (this.canChangeName ?? false) === false &&
      (this.canChangeMetadataVerificationKeyHash ?? false) === false &&
      (this.canPause ?? true) === true &&
      (this.isPaused ?? false) === false &&
      (this.requireOwnerAuthorizationToUpgrade ?? false) === false
    );
  }
}

export class CollectionPermissions {
  royaltyFee?: number;
  transferFee?: number | bigint | string;
  requireTransferApproval?: boolean;
  mintingIsLimited?: boolean;

  constructor(
    params: {
      royaltyFee?: number;
      transferFee?: number | bigint | string;
      requireTransferApproval?: boolean;
      mintingIsLimited?: boolean;
    } = {}
  ) {
    this.royaltyFee = params.royaltyFee;
    this.transferFee = params.transferFee;
    this.requireTransferApproval = params.requireTransferApproval ?? false;
    this.mintingIsLimited = params.mintingIsLimited ?? false;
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
