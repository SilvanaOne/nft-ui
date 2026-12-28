"use client";

import type { CmsnftData, CollectionInfo } from "@silvana-one/api";
import { Copy, LockOpen, Plus, Sparkles } from "lucide-react";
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
import { formatAuroError } from "@/lib/api-errors";
import { getChainId } from "@/lib/chain";
import { cmsStoreNFT } from "@/lib/cms";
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
  type Trait,
} from "@/lib/token";
import { isValidMinaAddress } from "@/lib/validation";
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
  const [nftData, setNftData] = useState<CmsnftData[]>([]);
  const [selectedDraftName, setSelectedDraftName] = useState<string>("");

  const [traitsOpen, setTraitsOpen] = useState(false);
  const [permissionsOpen, setPermissionsOpen] = useState(false);
  const [decryptOpen, setDecryptOpen] = useState(false);

  const [imageGenerating, setImageGenerating] = useState(false);
  const [imageError, setImageError] = useState<string | undefined>(undefined);
  const [bannerError, setBannerError] = useState<string | undefined>(undefined);
  const [formErrors, setFormErrors] = useState<{
    name?: string;
    symbol?: string;
    wallet?: string;
    collection?: string;
    general?: string;
  }>({});
  const [savingDraft, setSavingDraft] = useState(false);
  const isMountedRef = useRef(true);
  const imageSelectionGenRef = useRef(0);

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
      if (!address) {
        setCollections([]);
        setCollectionsError(undefined);
        setCollectionsTruncated(false);
        setCollectionAddress("");
        return;
      }
      setCollectionsError(undefined);
      const res = await algoliaGetCollectionList({ creator: address });
      if (!active) return;
      if (res.ok) {
        const sorted = [...res.collections].sort(
          (a, b) => (b.updated ?? 0) - (a.updated ?? 0)
        );
        setCollections(sorted);
        setCollectionsTruncated(Boolean(res.truncated));
        setCollectionAddress((prev) =>
          sorted.some((c) => c.collectionAddress === prev)
            ? prev
            : (sorted[0]?.collectionAddress ?? "")
        );
      } else {
        setCollections([]);
        setCollectionsTruncated(false);
        setCollectionAddress("");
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

  useEffect(() => {
    let active = true;
    async function loadSavedNfts() {
      if (!collectionAddress) {
        setNftData([]);
        return;
      }
      const res = await readNft({ collectionAddress });
      if (!active) return;
      if (res.success) {
        setNftData(res.nfts);
      } else {
        setNftData([]);
      }
    }
    void loadSavedNfts();
    return () => {
      active = false;
    };
  }, [collectionAddress]);

  const traitsSummary =
    traits.length === 0
      ? "No traits"
      : traits
          .map((trait) => `${trait.key}: ${trait.value}`)
          .join(", ")
          .slice(0, 40);

  const permissionsSummary =
    permissions &&
    (!permissions.nft.isDefault() || !permissions.collection.isDefault())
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
      if (isMountedRef.current && imageSelectionGenRef.current === genSeq) {
        setImageGenerating(false);
      }
    }
  };

  const handleGenerateRandomData = () => {
    imageSelectionGenRef.current += 1;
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
    if (!name.trim() || name.trim().length > 64) {
      nextErrors.name = "Enter a name (1 to 64 characters).";
    }
    if (
      mintType === "collection" &&
      (!symbol.trim() || symbol.trim().length > 6)
    ) {
      nextErrors.symbol = "Enter a symbol (1 to 6 characters).";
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

    const launchData: LaunchCollectionData = {
      symbol: symbol.trim() || "NFT",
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
      traits,
      collectionPermissions: permissions?.collection,
      nftPermissions: permissions?.nft,
    };

    if (!storeInCMS) {
      onLaunch(launchData);
      return;
    }

    setSavingDraft(true);
    setFormErrors((prev) => ({ ...prev, general: undefined, wallet: undefined }));
    try {
      // Verify active-chain wallet connection BEFORE uploading draft artwork to IPFS
      const expectedChain = getChainId();
      let walletInfo = await getWalletInfo();
      if (!walletInfo.address || walletInfo.network !== expectedChain) {
        const connectRes = await connectWallet();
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
      }
      if (!walletInfo.address || walletInfo.network !== expectedChain) {
        setFormErrors((prev) => ({
          ...prev,
          wallet: `Switch Auro Wallet to ${expectedChain} before saving a draft.`,
        }));
        return;
      }
      if (walletInfo.address !== adminAddress) {
        setAdminAddress(walletInfo.address);
        setAddress(walletInfo.address);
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
      if (!uploaded.success || !uploaded.url) {
        setImageError(uploaded.error ?? "Failed to upload draft image to IPFS.");
        return;
      }

      const convertResult = cmsStoreNFT({
        data: {
          ...launchData,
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

      let signed: {
        publicKey?: string;
        signature?: { field?: string; scalar?: string };
      };
      try {
        signed = await mina.signMessage({ message });
      } catch (err: unknown) {
        setFormErrors((prev) => ({
          ...prev,
          wallet: formatAuroError(err),
        }));
        return;
      }

      const signatureData: CmsSignature = {
        data: message,
        field: signed.signature?.field,
        scalar: signed.signature?.scalar,
        expiry,
        publicKey: signed.publicKey,
      };

      const storeResult = await storeNft({
        nft: convertResult.nft,
        signature: JSON.stringify(signatureData),
      });

      if (storeResult.success) {
        toast.success("NFT draft saved for minting later.");
        if (collectionAddress) {
          await sleep(1000);
          const refreshed = await readNft({ collectionAddress });
          if (refreshed.success) {
            setNftData(refreshed.nfts);
          }
        }
      } else {
        log.error("cms_store_nft_failed", { message: storeResult.error });
        setFormErrors((prev) => ({
          ...prev,
          general: storeResult.error,
        }));
      }
    } catch (error: unknown) {
      const message =
        error instanceof Error
          ? error.message
          : "Could not save NFT draft right now.";
      log.error("cms_store_nft_exception", { message });
      setFormErrors((prev) => ({
        ...prev,
        general: message,
      }));
    } finally {
      setSavingDraft(false);
    }
  };

  const showFields =
    mintType === "collection" ||
    (mintType === "nft" && isValidMinaAddress(collectionAddress));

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
                  className={`flex-1 rounded-l-lg px-4 py-3 text-center text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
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
                  className={`flex-1 rounded-r-lg px-4 py-3 text-center text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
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

            {mintType === "nft" && nftData.length > 0 && (
              <Field id={savedNftSelectId} label="Saved NFTs">
                <select
                  id={savedNftSelectId}
                  value={selectedDraftName}
                  className="w-full rounded-lg border border-jacarta-100 bg-white py-3 text-sm text-jacarta-700 focus:border-accent focus:ring-accent dark:border-jacarta-600 dark:bg-jacarta-700 dark:text-white"
                  onChange={(e) => {
                    setSelectedDraftName(e.target.value);
                    const found = nftData.find(
                      (nft) => nft.name === e.target.value
                    );
                    if (found) restoreSavedNFT(found);
                  }}
                >
                  <option value="">Select a saved NFT draft...</option>
                  {nftData.map((nft) => (
                    <option key={nft.name} value={nft.name}>
                      {nft.name}
                    </option>
                  ))}
                </select>
              </Field>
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
                      formErrors.name ? `${nameInputId}-error` : undefined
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
                    hint="Up to 6 characters."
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
                    onClick={() => setTraitsOpen(true)}
                    className="flex w-full items-center justify-between rounded-lg border border-jacarta-100 bg-white px-4 py-3 text-sm text-jacarta-700 transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:border-jacarta-600 dark:bg-jacarta-700 dark:text-jacarta-200"
                  >
                    <span className="truncate">{traitsSummary}</span>
                    <Plus
                      className="h-4 w-4 shrink-0 text-accent dark:text-accent-light"
                      aria-hidden="true"
                    />
                  </button>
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
                    onClick={() => setPermissionsOpen(true)}
                    className="flex w-full items-center justify-between rounded-lg border border-jacarta-100 bg-white px-4 py-3 text-sm text-jacarta-700 transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:border-jacarta-600 dark:bg-jacarta-700 dark:text-jacarta-200"
                  >
                    <span>{permissionsSummary}</span>
                    <Plus
                      className="h-4 w-4 shrink-0 text-accent dark:text-accent-light"
                      aria-hidden="true"
                    />
                  </button>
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
                    aria-invalid={Boolean(formErrors.wallet)}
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
                      disabled={savingDraft}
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
        onSubmit={setTraits}
      />

      <PermissionsModal
        open={permissionsOpen}
        onOpenChange={setPermissionsOpen}
        initialPermissions={permissions}
        onSubmit={setPermissions}
        mintType={mintType}
      />

      <DecryptKeysDialog open={decryptOpen} onOpenChange={setDecryptOpen} />
    </section>
  );
}
