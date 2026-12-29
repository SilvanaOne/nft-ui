"use client";

import type { CmsnftData, CollectionInfo } from "@silvana-one/api";
import { Copy, LockOpen, Plus, Sparkles, Trash2 } from "lucide-react";
import Image from "next/image";
import { useContext, useEffect, useId, useRef, useState } from "react";
import { toast } from "react-toastify";
import { DecryptKeysDialog } from "@/components/launch/DecryptKeysDialog";
import { PermissionsModal } from "@/components/modals/PermissionsModal";
import { TraitsModal } from "@/components/modals/TraitsModal";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { AddressContext } from "@/context/address";
import { generateImage } from "@/lib/ai";
import { readNft, storeNft } from "@/lib/api";
import {
  extractBackendErrorMessage,
  formatAuroError,
} from "@/lib/api-errors";
import { getChainId } from "@/lib/chain";
import {
  CMS_READ_SIGNATURE_TTL_MS,
  type CachedCmsReadSignature,
  type SavedDraftEntry,
  buildCmsReadMessage,
  cmsStoreNFT,
  createSavedDraftEntry,
  isCmsReadSignatureValidFor,
  serializeCmsReadSignature,
  toSavedDraftEntries,
} from "@/lib/cms";
import { signAndDeleteDraft } from "@/lib/draft-delete";
import { ensureIpfsImageUrl } from "@/lib/ipfs-client";
import { log } from "@/lib/log";
import {
  randomBanner,
  randomImage,
  randomName,
  randomText,
} from "@/lib/random";
import { algoliaGetCollectionList } from "@/lib/search";
import { shortenString } from "@/lib/short";
import { sleep } from "@/lib/sleep";
import {
  CollectionPermissions,
  type LaunchCollectionData,
  NftPermissions,
  type Permissions,
  type SourceDraftRef,
  type Trait,
  resolveNftPermissionFlags,
  validateNftPermissionsCombination,
} from "@/lib/token";
import {
  MAX_FIELD_STRING_BYTES,
  MAX_SYMBOL_BYTES,
  isValidMinaAddress,
  utf8ByteLength,
  validateFieldByteLength,
} from "@/lib/validation";
import { connectWallet, getAuroProvider, getWalletInfo } from "@/lib/wallet";
import { FileUpload } from "./FileUpload";

export interface CmsSignature {
  data: string;
  field?: string;
  scalar?: string;
  expiry: number;
  publicKey?: string;
}

export function LaunchForm({
  initialData,
  onLaunch,
}: {
  initialData?: LaunchCollectionData | null;
  onLaunch: (data: LaunchCollectionData) => void;
}) {
  const baseId = useId();
  const collectionSelectId = `${baseId}-collection`;
  const savedNftSelectId = `${baseId}-saved-nft`;
  const nameInputId = `${baseId}-name`;
  const descriptionInputId = `${baseId}-description`;
  const symbolInputId = `${baseId}-symbol`;

  const [image, setImage] = useState<File | undefined>(initialData?.image);
  const [imageURL, setImageURL] = useState<string | undefined>(
    initialData?.imageURL
  );
  const [banner, setBanner] = useState<File | undefined>(initialData?.banner);
  const [bannerURL, setBannerURL] = useState<string | undefined>(
    initialData?.bannerURL
  );
  const [name, setName] = useState<string>(initialData?.name ?? "");
  const [symbol, setSymbol] = useState<string>(initialData?.symbol ?? "NFT");
  const [description, setDescription] = useState<string>(
    initialData?.description ?? ""
  );
  const [mintType, setMintType] = useState<"collection" | "nft">(
    initialData?.mintType ?? "collection"
  );
  const [traits, setTraits] = useState<Trait[]>(initialData?.traits ?? []);
  const [permissions, setPermissions] = useState<Permissions | undefined>(
    initialData?.nftPermissions || initialData?.collectionPermissions
      ? {
          nft: initialData.nftPermissions ?? new NftPermissions(),
          collection:
            initialData.collectionPermissions ?? new CollectionPermissions(),
        }
      : undefined
  );
  const [adminAddress, setAdminAddress] = useState<string>(
    initialData?.adminAddress ?? ""
  );
  const [collections, setCollections] = useState<CollectionInfo[]>([]);
  const [collectionsError, setCollectionsError] = useState<string | undefined>(
    undefined
  );
  const [collectionsTruncated, setCollectionsTruncated] = useState(false);
  const [collectionAddress, setCollectionAddress] = useState<string>(
    initialData?.collectionAddress ?? ""
  );
  const initialCollectionRef = useRef<{
    adminAddress: string;
    collectionAddress: string;
  } | null>(
    initialData?.collectionAddress && initialData?.adminAddress
      ? {
          adminAddress: initialData.adminAddress,
          collectionAddress: initialData.collectionAddress,
        }
      : null
  );
  const [nftData, setNftData] = useState<SavedDraftEntry[]>([]);
  const [draftsReadFromServer, setDraftsReadFromServer] = useState(false);
  const [loadingDrafts, setLoadingDrafts] = useState(false);
  const [deletingDraft, setDeletingDraft] = useState(false);
  const [draftsError, setDraftsError] = useState<string | undefined>(undefined);
  const [draftsExpired, setDraftsExpired] = useState(false);
  const [selectedDraftId, setSelectedDraftId] = useState<string>("");
  const nextDraftKeyRef = useRef(1);
  const initialSourceDraftRef = useRef<SourceDraftRef | undefined>(
    initialData?.sourceDraft
  );
  const initialAdminAddressRef = useRef<string | undefined>(
    initialData?.adminAddress
  );

  const allocateDraftKey = () => {
    const id = `draft-${nextDraftKeyRef.current}`;
    nextDraftKeyRef.current += 1;
    return id;
  };

  const toDraftEntries = (list: CmsnftData[]): SavedDraftEntry[] =>
    toSavedDraftEntries(list, allocateDraftKey);

  const [traitsOpen, setTraitsOpen] = useState(false);
  const [permissionsOpen, setPermissionsOpen] = useState(false);
  const [decryptOpen, setDecryptOpen] = useState(false);

  const [imageGenerating, setImageGenerating] = useState(false);
  const [imageError, setImageError] = useState<string | undefined>(undefined);
  const [bannerError, setBannerError] = useState<string | undefined>(undefined);
  const [formErrors, setFormErrors] = useState<{
    name?: string;
    symbol?: string;
    traits?: string;
    permissions?: string;
    wallet?: string;
    collection?: string;
    general?: string;
  }>({});
  const [savingDraft, setSavingDraft] = useState(false);
  const isMountedRef = useRef(true);
  const imageSelectionGenRef = useRef(0);
  const aiRequestSeqRef = useRef(0);
  // A6: Keep draft-read signature strictly in page memory, scoped to (account, collectionAddress)
  const cachedDraftSigRef = useRef<CachedCmsReadSignature | null>(null);
  const draftReadEpochRef = useRef(0);
  const prevDraftScopeRef = useRef<string>("");
  const deletingDraftRef = useRef(false);
  const loadingDraftsRef = useRef(false);
  const savingDraftRef = useRef(false);
  const pendingDraftNoticeRef = useRef<{
    account: string;
    notice: string;
  } | null>(null);

  const { address, setAddress } = useContext(AddressContext);

  const addressValid = isValidMinaAddress(adminAddress);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    setAdminAddress(address ?? "");
  }, [address]);

  useEffect(() => {
    let active = true;
    const expectedChain = getChainId();
    void getWalletInfo().then((info) => {
      if (!active) return;
      if (info.address && info.network === expectedChain) {
        setAdminAddress(info.address);
        setAddress(info.address);
      }
    });
    return () => {
      active = false;
    };
  }, [setAddress]);

  useEffect(() => {
    let active = true;
    async function loadCollections() {
      setCollections([]);
      setCollectionsError(undefined);
      setCollectionsTruncated(false);
      setCollectionAddress("");
      if (!address) {
        return;
      }
      const res = await algoliaGetCollectionList({ creator: address });
      if (!active) return;
      if (res.ok) {
        const sorted = [...res.collections].sort(
          (a, b) => (b.updated ?? 0) - (a.updated ?? 0)
        );
        const preferred =
          initialCollectionRef.current?.adminAddress === address
            ? initialCollectionRef.current.collectionAddress
            : undefined;
        initialCollectionRef.current = null;
        setCollections(sorted);
        setCollectionsTruncated(Boolean(res.truncated));
        const nextCollection =
          preferred && sorted.some((c) => c.collectionAddress === preferred)
            ? preferred
            : (sorted[0]?.collectionAddress ?? "");
        if (
          nextCollection === "" &&
          pendingDraftNoticeRef.current?.account === address
        ) {
          pendingDraftNoticeRef.current = null;
        }
        setCollectionAddress(nextCollection);
      } else {
        setCollections([]);
        setCollectionsTruncated(false);
        setCollectionAddress("");
        if (pendingDraftNoticeRef.current?.account === address) {
          pendingDraftNoticeRef.current = null;
        }
        setCollectionsError(
          res.error || "Could not load your collections. Please try again."
        );
      }
    }
    void loadCollections();
    return () => {
      active = false;
    };
  }, [address]);

  // A6: Clear saved drafts, in-memory read signature, and selection immediately whenever account or collection changes
  useEffect(() => {
    const scope = `${address ?? ""}:${collectionAddress}`;
    if (prevDraftScopeRef.current === scope) return;
    prevDraftScopeRef.current = scope;
    draftReadEpochRef.current += 1;
    cachedDraftSigRef.current = null;
    deletingDraftRef.current = false;
    loadingDraftsRef.current = false;
    setNftData([]);
    setDraftsReadFromServer(false);
    setLoadingDrafts(false);
    setDeletingDraft(false);
    const pending = pendingDraftNoticeRef.current;
    if (pending && pending.account === address) {
      setDraftsError(pending.notice);
      if (collectionAddress !== "") {
        pendingDraftNoticeRef.current = null;
      }
    } else {
      if (pending) {
        pendingDraftNoticeRef.current = null;
      }
      setDraftsError(undefined);
    }
    setDraftsExpired(false);
    setSelectedDraftId("");
    if (
      initialSourceDraftRef.current &&
      ((collectionAddress !== "" &&
        initialSourceDraftRef.current.collectionAddress !==
          collectionAddress) ||
        (address &&
          initialAdminAddressRef.current &&
          address !== initialAdminAddressRef.current))
    ) {
      initialSourceDraftRef.current = undefined;
    }
  }, [address, collectionAddress]);

  const traitsSummary =
    traits.length === 0
      ? "No traits"
      : traits
          .map((trait) => `${trait.key}: ${trait.value}`)
          .join(", ")
          .slice(0, 40);

  const permissionsSummary =
    permissions &&
    (!permissions.nft.isDefault() ||
      (mintType === "collection" && !permissions.collection.isDefault()))
      ? "Custom"
      : "Standard";

  const handleSelectImageFile = (nextFile: File | undefined) => {
    imageSelectionGenRef.current += 1;
    setImage(nextFile);
  };

  const restoreSavedNFT = (nft: CmsnftData) => {
    imageSelectionGenRef.current += 1;
    setName(nft.name ?? "");
    setDescription(nft.description ?? "");
    setImage(undefined);
    setImageURL(nft.imageURL);
    setImageError(undefined);
    setDraftsError(undefined);

    if (nft.traits && nft.traits.length > 0) {
      setTraits(
        nft.traits.map((trait) => ({
          key: trait.key,
          value: String(trait.value ?? ""),
          isPrivate: Boolean(trait.isPrivate),
        }))
      );
    } else {
      setTraits([]);
    }

    if (nft.nftData) {
      setPermissions({
        nft: new NftPermissions({ ...nft.nftData }),
        collection: permissions?.collection ?? new CollectionPermissions(),
      });
    } else {
      setPermissions(undefined);
    }
  };

  const handleDeleteSelectedDraft = async () => {
    if (
      !selectedDraftId ||
      !isValidMinaAddress(collectionAddress) ||
      deletingDraftRef.current ||
      loadingDraftsRef.current ||
      savingDraftRef.current ||
      deletingDraft ||
      loadingDrafts ||
      savingDraft
    ) {
      return;
    }
    if (!address) {
      setDraftsError("Connect your wallet to delete a saved draft.");
      return;
    }
    const selectedEntry = nftData.find((entry) => entry.id === selectedDraftId);
    if (!selectedEntry || selectedEntry.cmsId === undefined) return;

    const targetDraftId = selectedEntry.cmsId;
    const myEpoch = ++draftReadEpochRef.current;
    const targetCollection = collectionAddress;
    deletingDraftRef.current = true;
    setDeletingDraft(true);
    setDraftsError(undefined);

    try {
      const result = await signAndDeleteDraft({
        collectionAddress: targetCollection,
        id: targetDraftId,
        nftName: selectedEntry.nft.name,
        expectedAccount: address,
        isCancelled: () =>
          !isMountedRef.current || draftReadEpochRef.current !== myEpoch,
      });

      if (!isMountedRef.current || draftReadEpochRef.current !== myEpoch) {
        return;
      }

      if (result.status === "cancelled") return;

      if (result.status === "account_changed") {
        const notice =
          "Your Auro Wallet account changed. Select a collection and click Show my saved drafts again.";
        pendingDraftNoticeRef.current = {
          account: result.actualAccount,
          notice,
        };
        cachedDraftSigRef.current = null;
        setNftData([]);
        setDraftsReadFromServer(false);
        setDraftsExpired(false);
        setSelectedDraftId("");
        setCollectionAddress("");
        setAdminAddress(result.actualAccount);
        setAddress(result.actualAccount);
        setDraftsError(notice);
        toast.info(notice);
        return;
      }

      if (result.status === "error") {
        setDraftsError(result.error);
        return;
      }

      setNftData((prev) =>
        prev.filter(
          (entry) =>
            entry.id !== selectedEntry.id && entry.cmsId !== targetDraftId
        )
      );
      setSelectedDraftId("");
      setDraftsError(undefined);
      if (initialSourceDraftRef.current?.cmsId === targetDraftId) {
        initialSourceDraftRef.current = undefined;
      }
      toast.success(
        result.deleted === 0
          ? "Saved draft was already removed from the server."
          : "Saved draft deleted."
      );
    } finally {
      if (draftReadEpochRef.current === myEpoch) {
        deletingDraftRef.current = false;
        if (isMountedRef.current) {
          setDeletingDraft(false);
        }
      }
    }
  };

  const handleShowSavedDrafts = async (forceResign = false) => {
    if (
      !isValidMinaAddress(collectionAddress) ||
      loadingDraftsRef.current ||
      deletingDraftRef.current ||
      savingDraftRef.current ||
      loadingDrafts ||
      deletingDraft ||
      savingDraft
    ) {
      return;
    }

    const myEpoch = ++draftReadEpochRef.current;
    const targetCollection = collectionAddress;
    loadingDraftsRef.current = true;
    deletingDraftRef.current = false;
    setDeletingDraft(false);
    setLoadingDrafts(true);
    setDraftsError(undefined);

    try {
      const expectedChain = getChainId();
      let walletInfo = await getWalletInfo();
      if (!isMountedRef.current || draftReadEpochRef.current !== myEpoch) {
        return;
      }
      if (!walletInfo.address || walletInfo.network !== expectedChain) {
        const connectRes = await connectWallet();
        if (!isMountedRef.current || draftReadEpochRef.current !== myEpoch) {
          return;
        }
        if (!connectRes.success) {
          setDraftsError(
            connectRes.error ??
              `Switch Auro Wallet to ${expectedChain} to view saved drafts.`
          );
          return;
        }
        walletInfo = await getWalletInfo();
        if (!isMountedRef.current || draftReadEpochRef.current !== myEpoch) {
          return;
        }
      }
      if (!walletInfo.address || walletInfo.network !== expectedChain) {
        setDraftsError(
          `Switch Auro Wallet to ${expectedChain} to view saved drafts.`
        );
        return;
      }

      const targetAccount = walletInfo.address;
      if (address && targetAccount !== address) {
        // M1: Wallet account switched before AddressContext updated -> clear previous account's drafts & notify
        const notice =
          "Your Auro Wallet account changed. Select a collection and click Show my saved drafts again.";
        pendingDraftNoticeRef.current = {
          account: targetAccount,
          notice,
        };
        cachedDraftSigRef.current = null;
        setNftData([]);
        setDraftsReadFromServer(false);
        setDraftsExpired(false);
        setSelectedDraftId("");
        setCollectionAddress("");
        setAdminAddress(targetAccount);
        setAddress(targetAccount);
        setDraftsError(notice);
        toast.info(notice);
        return;
      }
      if (!address) {
        // Hydrate AddressContext and collections first so loadCollections cannot cancel an open sign prompt
        const notice = "Wallet connected. Click Show my saved drafts again.";
        initialCollectionRef.current = {
          adminAddress: targetAccount,
          collectionAddress: targetCollection,
        };
        pendingDraftNoticeRef.current = {
          account: targetAccount,
          notice,
        };
        cachedDraftSigRef.current = null;
        setCollectionAddress("");
        setAdminAddress(targetAccount);
        setAddress(targetAccount);
        setDraftsError(notice);
        toast.info(notice);
        return;
      }

      const mina = getAuroProvider();
      if (!mina?.signMessage) {
        setDraftsError("Auro Wallet is required to sign and view saved drafts.");
        return;
      }

      let signature: string;
      let usedCachedSig = false;
      const cached = cachedDraftSigRef.current;
      if (
        !forceResign &&
        isCmsReadSignatureValidFor(cached, targetAccount, targetCollection)
      ) {
        signature = cached.signature;
        usedCachedSig = true;
      } else {
        const hadExpiredCache = Boolean(
          cached &&
            cached.account === targetAccount &&
            cached.collectionAddress === targetCollection
        );
        if (hadExpiredCache) {
          cachedDraftSigRef.current = null;
          setDraftsExpired(true);
        }

        const expiry = Date.now() + CMS_READ_SIGNATURE_TTL_MS;
        const message = buildCmsReadMessage({
          collectionAddress: targetCollection,
          expiry,
        });

        let signed:
          | {
              publicKey?: string;
              signature?: { field?: string; scalar?: string };
              code?: unknown;
              message?: unknown;
            }
          | undefined;
        try {
          signed = await mina.signMessage({ message });
        } catch (err: unknown) {
          if (!isMountedRef.current || draftReadEpochRef.current !== myEpoch) {
            return;
          }
          const code =
            err && typeof err === "object" && "code" in err
              ? Number((err as { code?: unknown }).code)
              : undefined;
          const rawMsg =
            err && typeof err === "object" && "message" in err
              ? String((err as { message?: unknown }).message ?? "")
              : "";
          setDraftsError(
            code === 1002 || /user\s+reject|cancel/i.test(rawMsg)
              ? "You cancelled signing the draft access request in Auro Wallet."
              : formatAuroError(err)
          );
          return;
        }

        if (!isMountedRef.current || draftReadEpochRef.current !== myEpoch) {
          return;
        }

        const sigField =
          signed && typeof signed === "object"
            ? signed.signature?.field
            : undefined;
        const sigScalar =
          signed && typeof signed === "object"
            ? signed.signature?.scalar
            : undefined;
        if (
          typeof sigField !== "string" ||
          sigField.trim().length === 0 ||
          typeof sigScalar !== "string" ||
          sigScalar.trim().length === 0
        ) {
          const code =
            signed && typeof signed === "object" && "code" in signed
              ? Number(signed.code)
              : undefined;
          const rawMsg =
            signed && typeof signed === "object" && "message" in signed
              ? String(signed.message ?? "")
              : "";
          setDraftsError(
            code === 1002 || /user\s+reject|cancel/i.test(rawMsg)
              ? "You cancelled signing the draft access request in Auro Wallet."
              : formatAuroError(signed ?? "Incomplete signature returned by Auro Wallet.")
          );
          return;
        }

        if (
          signed?.publicKey !== undefined &&
          signed.publicKey !== targetAccount
        ) {
          setDraftsError(
            "Auro Wallet signed with a different account than the connected address. Please try again."
          );
          return;
        }

        signature = serializeCmsReadSignature({
          message,
          expiry,
          publicKey: targetAccount,
          field: sigField,
          scalar: sigScalar,
        });

        cachedDraftSigRef.current = {
          account: targetAccount,
          collectionAddress: targetCollection,
          expiry,
          signature,
        };
      }

      const res = await readNft({
        collectionAddress: targetCollection,
        signature,
      });

      if (!isMountedRef.current || draftReadEpochRef.current !== myEpoch) {
        return;
      }

      if (res.success) {
        setNftData(toDraftEntries(res.nfts));
        setDraftsReadFromServer(true);
        setDraftsExpired(false);
        setDraftsError(undefined);
        setSelectedDraftId("");
      } else {
        const isExpiredOrAuthError =
          /expired|signature|401|unauthorized/i.test(res.error);
        if (isExpiredOrAuthError) {
          cachedDraftSigRef.current = null;
          setDraftsExpired(true);
          setDraftsError(
            usedCachedSig || /expired/i.test(res.error)
              ? "Your signature to view saved drafts has expired. Please sign again to load your drafts."
              : res.error
          );
        } else {
          setDraftsError(res.error);
        }
      }
    } catch (error: unknown) {
      if (!isMountedRef.current || draftReadEpochRef.current !== myEpoch) {
        return;
      }
      setDraftsError(
        extractBackendErrorMessage(
          error,
          "Could not load saved drafts right now."
        )
      );
    } finally {
      if (draftReadEpochRef.current === myEpoch) {
        loadingDraftsRef.current = false;
        if (isMountedRef.current) {
          setLoadingDrafts(false);
        }
      }
    }
  };

  const handleConnectWallet = async () => {
    const connected = await connectWallet();
    if (connected.success && connected.address) {
      setAdminAddress(connected.address);
      setAddress(connected.address);
      setFormErrors((prev) => ({ ...prev, wallet: undefined }));
    } else if (connected.error) {
      setFormErrors((prev) => ({ ...prev, wallet: connected.error }));
    }
  };

  const handleGenerateImageWithAI = async () => {
    if (!symbol.trim() || !name.trim()) {
      setImageError("Enter a name and symbol before generating an image.");
      return;
    }
    const aiSeq = ++aiRequestSeqRef.current;
    const genSeq = ++imageSelectionGenRef.current;
    setImageGenerating(true);
    setImageError(undefined);
    try {
      const result = await generateImage({
        symbol: symbol.trim(),
        name: name.trim(),
        description: description.trim(),
        address: addressValid ? adminAddress : undefined,
      });

      if (!isMountedRef.current || imageSelectionGenRef.current !== genSeq) {
        return;
      }

      if (!result.b64Json) {
        setImageError(result.error ?? "Could not generate an AI image.");
        return;
      }

      const binary = atob(result.b64Json);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
      }
      const file = new File([bytes], `${symbol.trim() || "ai-nft"}.webp`, {
        type: "image/webp",
      });

      setImage(file);
      setImageURL(undefined);
    } catch {
      if (isMountedRef.current && imageSelectionGenRef.current === genSeq) {
        setImageError("Could not generate an AI image right now.");
      }
    } finally {
      if (isMountedRef.current && aiRequestSeqRef.current === aiSeq) {
        setImageGenerating(false);
      }
    }
  };

  const handleGenerateRandomData = () => {
    imageSelectionGenRef.current += 1;
    initialSourceDraftRef.current = undefined;
    setSelectedDraftId("");
    setName(randomName());
    setSymbol("NFT");
    setDescription(randomText());
    setImage(undefined);
    setImageURL(randomImage());
    if (mintType === "collection") {
      setBanner(undefined);
      setBannerURL(randomBanner());
    }
    setFormErrors({});
    setImageError(undefined);
    setBannerError(undefined);
  };

  const validateBeforeSubmit = (): boolean => {
    const nextErrors: typeof formErrors = {};
    if (!addressValid) {
      nextErrors.wallet = "Connect a valid Mina wallet address first.";
    }
    const nameCheck = validateFieldByteLength(
      name,
      mintType === "collection" ? "collection name" : "name",
      MAX_FIELD_STRING_BYTES
    );
    if (!nameCheck.valid) {
      nextErrors.name = nameCheck.error;
    }
    if (mintType === "collection") {
      const symbolCheck = validateFieldByteLength(
        symbol,
        "symbol",
        MAX_SYMBOL_BYTES
      );
      if (!symbolCheck.valid) {
        nextErrors.symbol = symbolCheck.error;
      }
    }
    for (const trait of traits) {
      const shortKey = Array.from(trait.key.trim()).slice(0, 12).join("");
      const keyCheck = validateFieldByteLength(
        trait.key,
        `trait key "${shortKey}"`,
        MAX_FIELD_STRING_BYTES
      );
      if (!keyCheck.valid) {
        nextErrors.traits = keyCheck.error;
        break;
      }
      const valCheck = validateFieldByteLength(
        trait.value,
        `trait value for "${shortKey}"`,
        MAX_FIELD_STRING_BYTES
      );
      if (!valCheck.valid) {
        nextErrors.traits = valCheck.error;
        break;
      }
    }
    const permCheck = validateNftPermissionsCombination(
      resolveNftPermissionFlags(permissions?.nft)
    );
    if (!permCheck.valid) {
      nextErrors.permissions = permCheck.error;
    }
    if (mintType === "nft" && !isValidMinaAddress(collectionAddress)) {
      nextErrors.collection = "Select a valid collection first.";
    }
    if (!image && !imageURL) {
      setImageError("Upload or generate an image (PNG, JPEG, WebP, or GIF, up to 5 MB).");
      nextErrors.general = "Please fix the highlighted fields above.";
    }
    if (mintType === "collection" && !banner && !bannerURL) {
      setBannerError("Upload a collection banner (PNG, JPEG, WebP, or GIF, up to 5 MB).");
      nextErrors.general = "Please fix the highlighted fields above.";
    }
    setFormErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const handleSubmit = async (storeInCMS: boolean) => {
    if (!addressValid) {
      await handleConnectWallet();
      return;
    }
    if (!validateBeforeSubmit()) return;

    const selectedCollection =
      mintType === "nft"
        ? collections.find((c) => c.collectionAddress === collectionAddress)
        : undefined;
    const rawCollectionSymbol = selectedCollection?.symbol?.trim();
    const effectiveSymbol =
      mintType === "collection"
        ? symbol.trim() || "NFT"
        : rawCollectionSymbol &&
            validateFieldByteLength(
              rawCollectionSymbol,
              "symbol",
              MAX_SYMBOL_BYTES
            ).valid
          ? rawCollectionSymbol
          : "NFT";

    const normalizedTraits = traits.map((trait) => ({
      key: trait.key.trim(),
      value: trait.value.trim(),
      isPrivate: Boolean(trait.isPrivate),
    }));

    const selectedDraft =
      mintType === "nft" && selectedDraftId
        ? nftData.find((entry) => entry.id === selectedDraftId)
        : undefined;
    const trimmedSelectedDraftName = selectedDraft?.nft.name?.trim();
    const sourceDraft: SourceDraftRef | undefined =
      mintType === "nft" &&
      selectedDraft &&
      selectedDraft.cmsId !== undefined &&
      isValidMinaAddress(collectionAddress)
        ? {
            collectionAddress,
            cmsId: selectedDraft.cmsId,
            ...(trimmedSelectedDraftName
              ? { nftName: trimmedSelectedDraftName }
              : {}),
          }
        : mintType === "nft" &&
            !selectedDraft &&
            initialSourceDraftRef.current?.collectionAddress ===
              collectionAddress
          ? initialSourceDraftRef.current
          : undefined;

    const launchData: LaunchCollectionData = {
      symbol: effectiveSymbol,
      mintType,
      collectionAddress:
        mintType === "nft" ? collectionAddress : undefined,
      name: name.trim(),
      description: description.trim() || undefined,
      image,
      imageURL,
      banner: mintType === "collection" ? banner : undefined,
      bannerURL: mintType === "collection" ? bannerURL : undefined,
      adminAddress,
      traits: normalizedTraits,
      collectionPermissions:
        permissions?.collection ?? new CollectionPermissions(),
      nftPermissions: permissions?.nft ?? new NftPermissions(),
      ...(!storeInCMS && sourceDraft ? { sourceDraft } : {}),
    };

    if (!storeInCMS) {
      if (
        savingDraftRef.current ||
        deletingDraftRef.current ||
        loadingDraftsRef.current
      ) {
        return;
      }
      onLaunch(launchData);
      return;
    }

    if (
      savingDraftRef.current ||
      deletingDraftRef.current ||
      loadingDraftsRef.current
    ) {
      return;
    }
    savingDraftRef.current = true;
    setSavingDraft(true);
    setFormErrors((prev) => ({ ...prev, general: undefined, wallet: undefined }));
    // H1: Capture collection and draft epoch BEFORE any await so account/collection switches never leak drafts
    const saveCollectionAddress = collectionAddress;
    const saveEpoch = draftReadEpochRef.current;
    try {
      // Verify active-chain wallet connection BEFORE uploading draft artwork to IPFS
      const expectedChain = getChainId();
      let walletInfo = await getWalletInfo();
      if (!isMountedRef.current || draftReadEpochRef.current !== saveEpoch) {
        return;
      }
      if (!walletInfo.address || walletInfo.network !== expectedChain) {
        const connectRes = await connectWallet();
        if (!isMountedRef.current || draftReadEpochRef.current !== saveEpoch) {
          return;
        }
        if (!connectRes.success) {
          setFormErrors((prev) => ({
            ...prev,
            wallet:
              connectRes.error ??
              `Switch Auro Wallet to ${expectedChain} before saving a draft.`,
          }));
          return;
        }
        walletInfo = await getWalletInfo();
        if (!isMountedRef.current || draftReadEpochRef.current !== saveEpoch) {
          return;
        }
      }
      if (!walletInfo.address || walletInfo.network !== expectedChain) {
        setFormErrors((prev) => ({
          ...prev,
          wallet: `Switch Auro Wallet to ${expectedChain} before saving a draft.`,
        }));
        return;
      }
      if (walletInfo.address !== adminAddress) {
        const notice =
          "Your Auro Wallet account changed. Select a collection for the active account and click Save draft again.";
        pendingDraftNoticeRef.current = {
          account: walletInfo.address,
          notice,
        };
        setCollectionAddress("");
        setAdminAddress(walletInfo.address);
        setAddress(walletInfo.address);
        setFormErrors((prev) => ({
          ...prev,
          wallet: notice,
        }));
        toast.info(notice);
        return;
      }

      const mina = getAuroProvider();
      if (!mina?.signMessage) {
        setFormErrors((prev) => ({
          ...prev,
          wallet: "Auro Wallet is required to sign and save a draft.",
        }));
        return;
      }

      const uploaded = await ensureIpfsImageUrl({
        file: launchData.image,
        existingUrl: launchData.imageURL,
      });
      if (!isMountedRef.current || draftReadEpochRef.current !== saveEpoch) {
        return;
      }
      if (!uploaded.success || !uploaded.url) {
        setImageError(uploaded.error ?? "Failed to upload draft image to IPFS.");
        return;
      }

      const convertResult = cmsStoreNFT({
        data: {
          ...launchData,
          collectionAddress: saveCollectionAddress,
          adminAddress: walletInfo.address,
          image: undefined,
          imageURL: uploaded.url,
        },
      });
      if (!convertResult.success) {
        setFormErrors((prev) => ({ ...prev, general: convertResult.error }));
        return;
      }

      const expiry = Date.now() + 60 * 60 * 1000;
      const message = JSON.stringify({ nft: convertResult.nft, expiry });

      let signed:
        | {
            publicKey?: string;
            signature?: { field?: string; scalar?: string };
            code?: unknown;
            message?: unknown;
          }
        | undefined;
      try {
        signed = await mina.signMessage({ message });
      } catch (err: unknown) {
        if (!isMountedRef.current || draftReadEpochRef.current !== saveEpoch) {
          return;
        }
        setFormErrors((prev) => ({
          ...prev,
          wallet: formatAuroError(err),
        }));
        return;
      }
      if (!isMountedRef.current || draftReadEpochRef.current !== saveEpoch) {
        return;
      }

      const sigField =
        signed && typeof signed === "object"
          ? signed.signature?.field
          : undefined;
      const sigScalar =
        signed && typeof signed === "object"
          ? signed.signature?.scalar
          : undefined;
      if (
        typeof sigField !== "string" ||
        sigField.trim().length === 0 ||
        typeof sigScalar !== "string" ||
        sigScalar.trim().length === 0
      ) {
        setFormErrors((prev) => ({
          ...prev,
          wallet: formatAuroError(
            signed ?? "Incomplete signature returned by Auro Wallet."
          ),
        }));
        return;
      }
      if (
        signed?.publicKey !== undefined &&
        signed.publicKey !== walletInfo.address
      ) {
        setFormErrors((prev) => ({
          ...prev,
          wallet:
            "Auro Wallet signed with a different account than the connected address. Please try again.",
        }));
        return;
      }

      const signatureData: CmsSignature = {
        data: message,
        field: sigField.trim(),
        scalar: sigScalar.trim(),
        expiry,
        publicKey: walletInfo.address,
      };

      const storeResult = await storeNft({
        nft: convertResult.nft,
        signature: JSON.stringify(signatureData),
      });
      if (!isMountedRef.current) {
        return;
      }

      if (storeResult.success) {
        toast.success("NFT draft saved for minting later.");
        const saveScope = `${walletInfo.address}:${saveCollectionAddress}`;
        if (
          saveCollectionAddress &&
          isMountedRef.current &&
          draftReadEpochRef.current === saveEpoch &&
          prevDraftScopeRef.current === saveScope
        ) {
          const cached = cachedDraftSigRef.current;
          if (
            isCmsReadSignatureValidFor(
              cached,
              walletInfo.address,
              saveCollectionAddress
            )
          ) {
            await sleep(1000);
            if (
              isMountedRef.current &&
              draftReadEpochRef.current === saveEpoch &&
              prevDraftScopeRef.current === saveScope
            ) {
              const refreshed = await readNft({
                collectionAddress: saveCollectionAddress,
                signature: cached.signature,
              });
              if (
                isMountedRef.current &&
                draftReadEpochRef.current === saveEpoch &&
                prevDraftScopeRef.current === saveScope
              ) {
                if (refreshed.success) {
                  setNftData(toDraftEntries(refreshed.nfts));
                  setDraftsReadFromServer(true);
                  setDraftsExpired(false);
                  setDraftsError(undefined);
                  setSelectedDraftId("");
                } else {
                  cachedDraftSigRef.current = null;
                  setNftData((prev) => [
                    ...prev,
                    createSavedDraftEntry({
                      entryKey: allocateDraftKey(),
                      nft: convertResult.nft,
                      storedId: storeResult.id,
                    }),
                  ]);
                  setSelectedDraftId("");
                }
              }
            }
          } else {
            // A6/E1/S1: Do not open the wallet a second time; add the saved draft with its returned ID
            // without marking the server draft list as loaded.
            setNftData((prev) => [
              ...prev,
              createSavedDraftEntry({
                entryKey: allocateDraftKey(),
                nft: convertResult.nft,
                storedId: storeResult.id,
              }),
            ]);
            setDraftsError(undefined);
            setSelectedDraftId("");
          }
        }
      } else {
        log.error("cms_store_nft_failed", { message: storeResult.error });
        if (isMountedRef.current && draftReadEpochRef.current === saveEpoch) {
          setFormErrors((prev) => ({
            ...prev,
            general: storeResult.error,
          }));
        }
      }
    } catch (error: unknown) {
      const message = extractBackendErrorMessage(
        error,
        "Could not save NFT draft right now."
      );
      log.error("cms_store_nft_exception", { message });
      if (isMountedRef.current && draftReadEpochRef.current === saveEpoch) {
        setFormErrors((prev) => ({
          ...prev,
          general: message,
        }));
      }
    } finally {
      savingDraftRef.current = false;
      if (isMountedRef.current) {
        setSavingDraft(false);
      }
    }
  };

  const showFields =
    mintType === "collection" ||
    (mintType === "nft" && isValidMinaAddress(collectionAddress));

  const selectedDraftEntry = selectedDraftId
    ? nftData.find((entry) => entry.id === selectedDraftId)
    : undefined;

  return (
    <section className="relative py-24 dark:bg-jacarta-800">
      <picture className="pointer-events-none absolute inset-0 -z-10 dark:hidden">
        <Image
          width={1920}
          height={789}
          src="/img/gradient_light.jpg"
          priority
          alt=""
          className="h-full w-full object-cover"
        />
      </picture>

      <div className="container px-4 sm:px-6">
        <div className="mx-auto max-w-[48.125rem] pt-10 text-center sm:pt-14">
          <h1 className="font-display text-3xl font-medium text-jacarta-700 dark:text-white sm:text-4xl">
            {mintType === "collection" ? "Launch NFT collection" : "Mint NFT"}
          </h1>
          <div className="mt-4 flex justify-center">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setDecryptOpen(true)}
            >
              <LockOpen className="h-4 w-4" aria-hidden="true" />
              Decrypt saved key file
            </Button>
          </div>
        </div>

        <div className="mx-auto mt-8 max-w-[48.125rem] gap-8 md:flex md:items-start">
          <div className="mb-10 space-y-6 md:mb-0 md:w-1/2">
            {/* Mint type */}
            <fieldset>
              <legend className="mb-2 block font-display text-sm font-medium text-jacarta-700 dark:text-white">
                Mint type
              </legend>
              <div className="flex rounded-lg border border-jacarta-100 bg-white dark:border-jacarta-600 dark:bg-jacarta-700">
                <button
                  type="button"
                  aria-pressed={mintType === "collection"}
                  disabled={loadingDrafts || deletingDraft || savingDraft}
                  className={`flex-1 rounded-l-lg px-4 py-3 text-center text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-60 ${
                    mintType === "collection"
                      ? "bg-accent text-white"
                      : "text-jacarta-600 hover:bg-jacarta-50 dark:text-jacarta-200 dark:hover:bg-jacarta-600"
                  }`}
                  onClick={() => setMintType("collection")}
                >
                  Collection
                </button>
                <button
                  type="button"
                  aria-pressed={mintType === "nft"}
                  disabled={loadingDrafts || deletingDraft || savingDraft}
                  className={`flex-1 rounded-r-lg px-4 py-3 text-center text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-60 ${
                    mintType === "nft"
                      ? "bg-accent text-white"
                      : "text-jacarta-600 hover:bg-jacarta-50 dark:text-jacarta-200 dark:hover:bg-jacarta-600"
                  }`}
                  onClick={() => setMintType("nft")}
                >
                  NFT
                </button>
              </div>
            </fieldset>

            {mintType === "nft" && collections.length > 0 && (
              <Field
                id={collectionSelectId}
                label="Collection"
                required
                hint={
                  collectionsTruncated
                    ? `Showing your first ${collections.length} collections.`
                    : undefined
                }
                error={formErrors.collection}
              >
                <select
                  id={collectionSelectId}
                  disabled={loadingDrafts || deletingDraft || savingDraft}
                  aria-invalid={Boolean(formErrors.collection)}
                  aria-describedby={
                    formErrors.collection
                      ? `${collectionSelectId}-error`
                      : collectionsTruncated
                        ? `${collectionSelectId}-hint`
                        : undefined
                  }
                  className="w-full rounded-lg border border-jacarta-100 bg-white py-3 text-sm text-jacarta-700 focus:border-accent focus:ring-accent dark:border-jacarta-600 dark:bg-jacarta-700 dark:text-white"
                  onChange={(e) => setCollectionAddress(e.target.value)}
                  value={collectionAddress}
                >
                  {collections.map((col) => (
                    <option
                      key={col.collectionAddress}
                      value={col.collectionAddress}
                    >
                      {col.collectionName}
                    </option>
                  ))}
                </select>
              </Field>
            )}

            {mintType === "nft" && collections.length === 0 && (
              <p
                role={collectionsError ? "alert" : undefined}
                className="rounded-lg border border-jacarta-100 bg-white p-4 text-sm text-jacarta-600 dark:border-jacarta-600 dark:bg-jacarta-700 dark:text-jacarta-200"
              >
                {collectionsError
                  ? collectionsError
                  : addressValid
                    ? "You do not have any collections yet. Create a collection first."
                    : "Connect your wallet to see your collections."}
              </p>
            )}

            {mintType === "nft" && isValidMinaAddress(collectionAddress) && (
              <div className="space-y-3 rounded-lg border border-jacarta-100 bg-white p-4 dark:border-jacarta-600 dark:bg-jacarta-700/60">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-display text-sm font-medium text-jacarta-700 dark:text-white">
                    Saved drafts
                  </span>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={loadingDrafts || deletingDraft || savingDraft}
                    onClick={() => {
                      void handleShowSavedDrafts(draftsExpired);
                    }}
                  >
                    {loadingDrafts
                      ? "Loading saved drafts..."
                      : draftsExpired
                        ? "Sign again to show saved drafts"
                        : draftsReadFromServer
                          ? "Refresh saved drafts"
                          : "Show my saved drafts"}
                  </Button>
                </div>

                {draftsError && (
                  <p
                    role="alert"
                    className="text-xs font-medium text-red-700 dark:text-red-300"
                  >
                    {draftsError}
                  </p>
                )}

                {draftsReadFromServer && nftData.length === 0 && !draftsError && (
                  <p className="text-xs text-jacarta-500 dark:text-jacarta-300">
                    You have no saved drafts in this collection.
                  </p>
                )}

                {nftData.length > 0 && (
                  <>
                    <Field id={savedNftSelectId} label="Saved NFTs">
                      <select
                        id={savedNftSelectId}
                        value={selectedDraftId}
                        disabled={loadingDrafts || deletingDraft || savingDraft}
                        className="w-full rounded-lg border border-jacarta-100 bg-white py-3 text-sm text-jacarta-700 focus:border-accent focus:ring-accent dark:border-jacarta-600 dark:bg-jacarta-700 dark:text-white"
                        onChange={(e) => {
                          const nextId = e.target.value;
                          setSelectedDraftId(nextId);
                          initialSourceDraftRef.current = undefined;
                          if (!nextId) return;
                          const found = nftData.find(
                            (entry) => entry.id === nextId
                          );
                          if (found) restoreSavedNFT(found.nft);
                        }}
                      >
                        <option value="">Select a saved NFT draft...</option>
                        {nftData.map((entry, index) => {
                          const draftName = entry.nft.name || "Unnamed draft";
                          const hasDuplicateName =
                            nftData.filter(
                              (d) =>
                                (d.nft.name || "Unnamed draft") === draftName
                            ).length > 1;
                          return (
                            <option key={entry.id} value={entry.id}>
                              {hasDuplicateName
                                ? `${draftName} (#${index + 1})`
                                : draftName}
                            </option>
                          );
                        })}
                      </select>
                    </Field>
                    {selectedDraftEntry?.cmsId !== undefined && (
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <span className="text-xs text-jacarta-500 dark:text-jacarta-300">
                          Remove this saved draft from the server
                        </span>
                        <Button
                          variant="destructive"
                          size="sm"
                          disabled={
                            deletingDraft || loadingDrafts || savingDraft
                          }
                          onClick={() => {
                            void handleDeleteSelectedDraft();
                          }}
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                          {deletingDraft ? "Deleting draft..." : "Delete draft"}
                        </Button>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {showFields && (
              <>
                <Field
                  id={nameInputId}
                  label={
                    mintType === "collection"
                      ? "NFT collection name"
                      : "NFT name"
                  }
                  required
                  hint={`Up to ${MAX_FIELD_STRING_BYTES} bytes (${utf8ByteLength(name.trim())}/${MAX_FIELD_STRING_BYTES} bytes).`}
                  error={formErrors.name}
                >
                  <input
                    id={nameInputId}
                    type="text"
                    maxLength={64}
                    required
                    autoComplete="off"
                    value={name}
                    aria-invalid={Boolean(formErrors.name)}
                    aria-describedby={
                      formErrors.name
                        ? `${nameInputId}-error`
                        : `${nameInputId}-hint`
                    }
                    onChange={(e) => {
                      setName(e.target.value);
                      if (formErrors.name) {
                        setFormErrors((prev) => ({ ...prev, name: undefined }));
                      }
                    }}
                    placeholder={
                      mintType === "collection"
                        ? "Enter NFT collection name"
                        : "Enter NFT name"
                    }
                    className="w-full rounded-lg border border-jacarta-100 bg-white py-3 text-sm text-jacarta-700 focus:border-accent focus:ring-accent dark:border-jacarta-600 dark:bg-jacarta-700 dark:text-white dark:placeholder:text-jacarta-300"
                  />
                </Field>

                <Field
                  id={descriptionInputId}
                  label={
                    mintType === "collection"
                      ? "NFT collection description"
                      : "NFT description"
                  }
                  hint="Optional, up to 500 characters."
                >
                  <textarea
                    id={descriptionInputId}
                    maxLength={500}
                    rows={3}
                    autoComplete="off"
                    value={description}
                    aria-describedby={`${descriptionInputId}-hint`}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder={
                      mintType === "collection"
                        ? "Tell the world about your NFT collection"
                        : "Tell the world about your NFT"
                    }
                    className="w-full rounded-lg border border-jacarta-100 bg-white py-3 text-sm text-jacarta-700 focus:border-accent focus:ring-accent dark:border-jacarta-600 dark:bg-jacarta-700 dark:text-white dark:placeholder:text-jacarta-300"
                  />
                </Field>

                {mintType === "collection" && (
                  <Field
                    id={symbolInputId}
                    label="NFT collection symbol"
                    required
                    hint={`Up to ${MAX_SYMBOL_BYTES} bytes.`}
                    error={formErrors.symbol}
                  >
                    <input
                      id={symbolInputId}
                      type="text"
                      maxLength={6}
                      required
                      autoComplete="off"
                      value={symbol}
                      aria-invalid={Boolean(formErrors.symbol)}
                      aria-describedby={
                        formErrors.symbol
                          ? `${symbolInputId}-error`
                          : `${symbolInputId}-hint`
                      }
                      onChange={(e) => {
                        setSymbol(e.target.value);
                        if (formErrors.symbol) {
                          setFormErrors((prev) => ({
                            ...prev,
                            symbol: undefined,
                          }));
                        }
                      }}
                      placeholder="NFT"
                      className="w-full rounded-lg border border-jacarta-100 bg-white py-3 text-sm text-jacarta-700 focus:border-accent focus:ring-accent dark:border-jacarta-600 dark:bg-jacarta-700 dark:text-white dark:placeholder:text-jacarta-300"
                    />
                  </Field>
                )}

                <div>
                  <span
                    id={`${baseId}-traits-label`}
                    className="mb-2 block font-display text-sm font-medium text-jacarta-700 dark:text-white"
                  >
                    Traits
                  </span>
                  <button
                    type="button"
                    aria-label={`Edit traits: ${traitsSummary}`}
                    aria-describedby={
                      formErrors.traits ? `${baseId}-traits-error` : undefined
                    }
                    onClick={() => setTraitsOpen(true)}
                    className="flex w-full items-center justify-between rounded-lg border border-jacarta-100 bg-white px-4 py-3 text-sm text-jacarta-700 transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:border-jacarta-600 dark:bg-jacarta-700 dark:text-jacarta-200"
                  >
                    <span className="truncate">{traitsSummary}</span>
                    <Plus
                      className="h-4 w-4 shrink-0 text-accent dark:text-accent-light"
                      aria-hidden="true"
                    />
                  </button>
                  {formErrors.traits && (
                    <p
                      id={`${baseId}-traits-error`}
                      role="alert"
                      className="mt-1.5 text-xs font-medium text-red-700 dark:text-red-300"
                    >
                      {formErrors.traits}
                    </p>
                  )}
                </div>

                <div>
                  <span
                    id={`${baseId}-permissions-label`}
                    className="mb-2 block font-display text-sm font-medium text-jacarta-700 dark:text-white"
                  >
                    Permissions
                  </span>
                  <button
                    type="button"
                    aria-label={`Edit permissions: ${permissionsSummary}`}
                    aria-describedby={
                      formErrors.permissions
                        ? `${baseId}-permissions-error`
                        : undefined
                    }
                    onClick={() => setPermissionsOpen(true)}
                    className="flex w-full items-center justify-between rounded-lg border border-jacarta-100 bg-white px-4 py-3 text-sm text-jacarta-700 transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:border-jacarta-600 dark:bg-jacarta-700 dark:text-jacarta-200"
                  >
                    <span>{permissionsSummary}</span>
                    <Plus
                      className="h-4 w-4 shrink-0 text-accent dark:text-accent-light"
                      aria-hidden="true"
                    />
                  </button>
                  {formErrors.permissions && (
                    <p
                      id={`${baseId}-permissions-error`}
                      role="alert"
                      className="mt-1.5 text-xs font-medium text-red-700 dark:text-red-300"
                    >
                      {formErrors.permissions}
                    </p>
                  )}
                </div>

                <div>
                  <span
                    id={`${baseId}-wallet-label`}
                    className="mb-2 block font-display text-sm font-medium text-jacarta-700 dark:text-white"
                  >
                    Your Wallet Address
                    <span
                      className="ml-0.5 text-red-600 dark:text-red-400"
                      aria-hidden="true"
                    >
                      *
                    </span>
                  </span>
                  <button
                    type="button"
                    aria-labelledby={`${baseId}-wallet-label ${baseId}-wallet-value`}
                    aria-describedby={
                      formErrors.wallet ? `${baseId}-wallet-error` : undefined
                    }
                    onClick={() => {
                      if (addressValid) {
                        void navigator.clipboard
                          .writeText(adminAddress)
                          .then(() => toast.success("Wallet address copied."))
                          .catch(() =>
                            toast.error("Could not copy wallet address.")
                          );
                      } else {
                        void handleConnectWallet();
                      }
                    }}
                    className={`flex w-full items-center justify-between rounded-lg border bg-white px-4 py-3 text-sm transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:bg-jacarta-700 ${
                      addressValid
                        ? "border-jacarta-100 font-mono text-jacarta-700 dark:border-jacarta-600 dark:text-jacarta-100"
                        : "border-jacarta-200 text-jacarta-500 dark:border-jacarta-500 dark:text-jacarta-300"
                    }`}
                  >
                    <span id={`${baseId}-wallet-value`} className="truncate">
                      {addressValid
                        ? shortenString(adminAddress, 16)
                        : "Click to connect Auro Wallet"}
                    </span>
                    <Copy
                      className="h-4 w-4 shrink-0 text-jacarta-400 dark:text-jacarta-300"
                      aria-hidden="true"
                    />
                  </button>
                  {formErrors.wallet && (
                    <p
                      id={`${baseId}-wallet-error`}
                      role="alert"
                      className="mt-1.5 text-xs font-medium text-red-700 dark:text-red-300"
                    >
                      {formErrors.wallet}
                    </p>
                  )}
                </div>

                {formErrors.general && (
                  <p
                    role="alert"
                    className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200"
                  >
                    {formErrors.general}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <Button
                    variant="primary"
                    size="lg"
                    disabled={savingDraft || deletingDraft || loadingDrafts}
                    onClick={() => {
                      void handleSubmit(false);
                    }}
                  >
                    {addressValid
                      ? mintType === "collection"
                        ? "Launch NFT collection"
                        : "Mint NFT"
                      : "Connect Wallet"}
                  </Button>

                  {addressValid && mintType === "nft" && (
                    <Button
                      variant="secondary"
                      size="lg"
                      disabled={savingDraft || deletingDraft || loadingDrafts}
                      onClick={() => {
                        void handleSubmit(true);
                      }}
                    >
                      {savingDraft ? "Saving draft..." : "Save draft"}
                    </Button>
                  )}
                </div>
              </>
            )}
          </div>

          {showFields && (
            <div className="space-y-6 md:w-1/2">
              <FileUpload
                setImage={handleSelectImageFile}
                setImageURL={setImageURL}
                file={image}
                url={imageURL}
                label={
                  mintType === "collection"
                    ? "NFT collection image"
                    : "NFT image"
                }
                description="PNG, JPEG, WebP, or GIF up to 5 MB."
                error={imageError}
                onValidationError={setImageError}
              />

              {symbol.trim() && name.trim() && (
                <div>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={imageGenerating}
                    onClick={() => {
                      void handleGenerateImageWithAI();
                    }}
                  >
                    <Sparkles className="h-4 w-4" aria-hidden="true" />
                    {imageGenerating
                      ? "Generating AI image..."
                      : "Generate image with AI"}
                  </Button>
                </div>
              )}

              {mintType === "collection" && (
                <FileUpload
                  setImage={setBanner}
                  setImageURL={setBannerURL}
                  file={banner}
                  url={bannerURL}
                  label="NFT collection banner"
                  description="PNG, JPEG, WebP, or GIF up to 5 MB. Recommended 1920x300 px."
                  error={bannerError}
                  onValidationError={setBannerError}
                />
              )}

              <div>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={handleGenerateRandomData}
                >
                  Generate random data
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>

      <TraitsModal
        open={traitsOpen}
        onOpenChange={setTraitsOpen}
        initialTraits={traits}
        onSubmit={(nextTraits) => {
          setTraits(nextTraits);
          if (formErrors.traits) {
            setFormErrors((prev) => ({ ...prev, traits: undefined }));
          }
        }}
      />

      <PermissionsModal
        open={permissionsOpen}
        onOpenChange={setPermissionsOpen}
        initialPermissions={permissions}
        onSubmit={(nextPermissions) => {
          setPermissions(nextPermissions);
          if (formErrors.permissions) {
            setFormErrors((prev) => ({ ...prev, permissions: undefined }));
          }
        }}
        mintType={mintType}
      />

      <DecryptKeysDialog open={decryptOpen} onOpenChange={setDecryptOpen} />
    </section>
  );
}
