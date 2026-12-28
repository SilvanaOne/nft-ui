import type { CmsnftData } from "@silvana-one/api";
import type { LaunchCollectionData } from "./token.ts";
import { isValidMinaAddress, toSafeHttpsUrl } from "./validation.ts";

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
    symbol: data.symbol,
    name: data.name,
    ...(data.description ? { description: data.description } : {}),
    imageURL: safeImage,
    traits: data.traits.map((trait) => ({
      key: trait.key,
      value: trait.value,
      isPrivate: Boolean(trait.isPrivate),
      type: "string",
    })),
    ...(plainNftData ? { nftData: plainNftData } : {}),
  };

  return {
    success: true,
    nft: cmsNft,
  };
}
