import assert from "node:assert/strict";
import crypto from "node:crypto";
import { describe, it } from "node:test";
import {
  CMS_DELETE_ACTION,
  CMS_READ_SIGNATURE_TTL_MS,
  buildCmsDeleteMessage,
  buildCmsReadMessage,
  cmsStoreNFT,
  createSavedDraftEntry,
  isCmsReadSignatureValidFor,
  parseCmsStoreReply,
  serializeCmsDeleteSignature,
  serializeCmsReadSignature,
  toSavedDraftEntries,
  validateCmsDeleteSignatureEnvelope,
  validateCmsReadSignatureEnvelope,
  validateCmsStoreSignatureEnvelope,
} from "../src/lib/cms.ts";
import {
  CollectionPermissions,
  DEFAULT_COLLECTION_PERMISSIONS,
  DEFAULT_NFT_PERMISSIONS,
  NftPermissions,
  buildCollectionDataPayload,
  buildNftDataPayload,
  resolveNftPermissionFlags,
  validateNftPermissionsCombination,
} from "../src/lib/token.ts";
import {
  MAX_FIELD_STRING_BYTES,
  MAX_SYMBOL_BYTES,
  detectImageMimeFromHeader,
  extractIpLimitKeys,
  isAllowedPinataIpfsUrl,
  isValidFavoriteObjectId,
  isValidGoogleAnalyticsId,
  isValidIpfsCid,
  isValidMinaAddress,
  parsePositivePriceString,
  resolveNftImageSource,
  sanitizeClientLogEntry,
  toSafeHttpsUrl,
  truncateUtf8Bytes,
  utf8ByteLength,
  validateFieldByteLength,
} from "../src/lib/validation.ts";

const BASE58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

function makeRuntimeMinaAddress(): string {
  const bytes = crypto.randomBytes(51);
  let suffix = "";
  for (const b of bytes) {
    suffix += BASE58[b % BASE58.length];
  }
  return `B62q${suffix}`;
}

const VALID_ADDR_A = makeRuntimeMinaAddress();
const VALID_ADDR_B = makeRuntimeMinaAddress();

describe("validation helpers", () => {
  it("validates Mina addresses and favorite object IDs", () => {
    assert.equal(isValidMinaAddress(VALID_ADDR_A), true);
    assert.equal(isValidMinaAddress("B62short"), false);
    assert.equal(isValidMinaAddress(`B620${"1".repeat(51)}`), false); // '0' is invalid Base58
    assert.equal(isValidFavoriteObjectId(`${VALID_ADDR_A}.${VALID_ADDR_B}`), true);
    assert.equal(isValidFavoriteObjectId(`${VALID_ADDR_A}.invalid`), false);
    assert.equal(isValidFavoriteObjectId(VALID_ADDR_A), false);
  });

  it("validates IPFS CIDs and GA IDs", () => {
    assert.equal(
      isValidIpfsCid("QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG"),
      true
    );
    assert.equal(
      isValidIpfsCid(
        "bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi"
      ),
      true
    );
    assert.equal(isValidIpfsCid("../etc/passwd"), false);
    assert.equal(isValidGoogleAnalyticsId("G-ABC123XYZ"), true);
    assert.equal(isValidGoogleAnalyticsId("G-abc;alert(1)"), false);
  });

  it("detects PNG, JPEG, WebP, and GIF headers and rejects non-images", () => {
    assert.equal(
      detectImageMimeFromHeader([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      "image/png"
    );
    assert.equal(detectImageMimeFromHeader([0xff, 0xd8, 0xff, 0xe0]), "image/jpeg");
    assert.equal(
      detectImageMimeFromHeader([
        0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
      ]),
      "image/webp"
    );
    assert.equal(
      detectImageMimeFromHeader([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]),
      "image/gif"
    );
    assert.equal(
      detectImageMimeFromHeader([0x3c, 0x73, 0x76, 0x67, 0x3e]),
      null
    );
  });

  it("enforces strict https: URLs and allowed NFT image hosts", () => {
    assert.equal(toSafeHttpsUrl("https://minanft.io/docs"), "https://minanft.io/docs");
    assert.equal(toSafeHttpsUrl("https://minanft.io@evil.example/docs"), null);
    assert.equal(toSafeHttpsUrl("http://minanft.io/docs"), null);
    assert.equal(toSafeHttpsUrl("javascript:alert(1)"), null);
    assert.equal(toSafeHttpsUrl("data:text/html,<h1>x</h1>"), null);

    const validPinata =
      "https://gateway.pinata.cloud/ipfs/QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG";
    assert.equal(isAllowedPinataIpfsUrl(validPinata), true);
    assert.equal(
      isAllowedPinataIpfsUrl(
        "https://user:pass@gateway.pinata.cloud/ipfs/QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG"
      ),
      false
    );
    assert.equal(
      isAllowedPinataIpfsUrl(
        "https://gateway.pinata.cloud/ipfs/QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG?x=1"
      ),
      false
    );
    assert.equal(
      isAllowedPinataIpfsUrl(
        "https://gateway.pinata.cloud/ipfs/%2e%2e/secret"
      ),
      false
    );

    assert.deepEqual(resolveNftImageSource(validPinata), {
      mode: "next",
      url: validPinata,
    });
    assert.deepEqual(resolveNftImageSource("/img/samples/sample-1.webp"), {
      mode: "next",
      url: "/img/samples/sample-1.webp",
    });
    // Reject non-/img/ internal app routes to prevent /_next/image SSRF amplification
    assert.deepEqual(resolveNftImageSource(`/user/${VALID_ADDR_A}`), {
      mode: "placeholder",
    });
    assert.deepEqual(resolveNftImageSource("blob:https://minanft.io/123"), {
      mode: "placeholder",
    });
    assert.deepEqual(
      resolveNftImageSource("blob:https://minanft.io/123", {
        allowLocalPreview: true,
      }),
      { mode: "unoptimized", url: "blob:https://minanft.io/123" }
    );
    // Data-URI local previews larger than 2048 chars must work when allowLocalPreview is enabled
    const longDataUri = `data:image/webp;base64,${"A".repeat(4000)}`;
    assert.deepEqual(resolveNftImageSource(longDataUri), {
      mode: "placeholder",
    });
    assert.deepEqual(
      resolveNftImageSource(longDataUri, { allowLocalPreview: true }),
      { mode: "unoptimized", url: longDataUri }
    );
    assert.deepEqual(resolveNftImageSource("//evil.example/a.png"), {
      mode: "placeholder",
    });
    assert.deepEqual(resolveNftImageSource("https://evil.example/a.png"), {
      mode: "placeholder",
    });
    assert.deepEqual(
      resolveNftImageSource("https://gateway.pinata.cloud/other/path.png"),
      { mode: "placeholder" }
    );
  });

  it("extracts IPv4, dual IPv6 /64+/48, mapped IPv4, and shared ip:unknown keys", () => {
    assert.deepEqual(extractIpLimitKeys("203.0.113.42"), {
      primaryKey: "ip4:203.0.113.42",
      ipv6SiteKey: null,
    });
    assert.deepEqual(extractIpLimitKeys("2001:db8:abcd:12::99"), {
      primaryKey: "ip6_64:2001:0db8:abcd:0012",
      ipv6SiteKey: "ip6_48:2001:0db8:abcd",
    });
    assert.deepEqual(extractIpLimitKeys("::ffff:198.51.100.7"), {
      primaryKey: "ip4:198.51.100.7",
      ipv6SiteKey: null,
    });
    assert.deepEqual(extractIpLimitKeys(undefined), {
      primaryKey: "ip:unknown",
      ipv6SiteKey: null,
    });
    assert.deepEqual(extractIpLimitKeys("1.2.3.4, 5.6.7.8"), {
      primaryKey: "ip:unknown",
      ipv6SiteKey: null,
    });
  });

  it("sanitizes client log entries, strips line breaks, and drops unknown fields", () => {
    const cleaned = sanitizeClientLogEntry({
      level: "error",
      event: "tx_failed\r\nforged:true",
      path: "/create\n/admin",
      chainId: "mina:devnet",
      code: "ERR_502",
      message: "Line1\r\nLine2\u2028Line3\u0085Line4",
      headers: { authorization: "secret" },
      extra: "drop-me",
    });
    assert.deepEqual(cleaned, {
      level: "error",
      event: "tx_failed forged:true",
      path: "/create /admin",
      chainId: "mina:devnet",
      code: "ERR_502",
      message: "Line1 Line2 Line3 Line4",
    });
    assert.equal(sanitizeClientLogEntry({ level: "info", event: "x" }), null);
  });

  it("validates positive decimal price strings up to 3 decimals", () => {
    assert.deepEqual(parsePositivePriceString("1.25"), {
      valid: true,
      value: 1.25,
    });
    assert.deepEqual(parsePositivePriceString("0.005"), {
      valid: true,
      value: 0.005,
    });
    assert.equal(parsePositivePriceString("0").valid, false);
    assert.equal(parsePositivePriceString("-2").valid, false);
    assert.equal(parsePositivePriceString("1.2345").valid, false);
  });

  it("truncates memos to at most 32 UTF-8 bytes without splitting surrogate pairs", () => {
    const encoder = new TextEncoder();
    assert.equal(truncateUtf8Bytes("mint NFT Alpha", 32), "mint NFT Alpha");

    const multiByte = `mint NFT ${"🚀".repeat(10)}`;
    const truncated = truncateUtf8Bytes(multiByte, 32);
    assert.ok(encoder.encode(truncated).byteLength <= 32);
    // Ensure no unpaired UTF-16 surrogates remain
    assert.equal(truncated.isWellFormed(), true);

    const cjk = `mint NFT ${"漢字".repeat(10)}`;
    const truncatedCjk = truncateUtf8Bytes(cjk, 32);
    assert.ok(encoder.encode(truncatedCjk).byteLength <= 32);
    assert.equal(truncatedCjk.isWellFormed(), true);
  });

  it("serializes cmsStoreNFT as plain Flight-safe objects with nftData (no class instances)", () => {
    const validPinata =
      "https://gateway.pinata.cloud/ipfs/QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG";
    const res = cmsStoreNFT({
      data: {
        symbol: "NFT",
        mintType: "nft",
        collectionAddress: VALID_ADDR_A,
        name: "Draft #1",
        description: "Test draft",
        imageURL: validPinata,
        adminAddress: VALID_ADDR_B,
        traits: [{ key: "Rarity", value: "Gold", isPrivate: false }],
        nftPermissions: new NftPermissions({
          owner: VALID_ADDR_B,
          canChangeName: true,
        }),
        collectionPermissions: new CollectionPermissions(),
      },
    });
    assert.equal(res.success, true);
    if (res.success) {
      assert.equal(Object.getPrototypeOf(res.nft), Object.prototype);
      assert.equal("nftPermissions" in res.nft, false);
      assert.equal("collectionPermissions" in res.nft, false);
      assert.ok(res.nft.nftData);
      assert.equal(Object.getPrototypeOf(res.nft.nftData), Object.prototype);
      assert.equal(res.nft.nftData.canChangeName, true);
    }
  });

  it("enforces the 30 UTF-8 byte contract field limit for Latin, Cyrillic, and emoji names and traits (A2)", () => {
    // Latin (1 byte per character)
    assert.equal(utf8ByteLength("A".repeat(30)), 30);
    const latin30 = validateFieldByteLength(
      "A".repeat(30),
      "name",
      MAX_FIELD_STRING_BYTES
    );
    assert.equal(latin30.valid, true);

    const latin31 = validateFieldByteLength(
      "A".repeat(31),
      "name",
      MAX_FIELD_STRING_BYTES
    );
    assert.equal(latin31.valid, false);
    if (!latin31.valid) {
      assert.equal(
        latin31.error,
        "The name is too long: 31 of 30 bytes. Letters outside the Latin alphabet need 2 to 4 bytes."
      );
    }

    const latin40 = validateFieldByteLength(
      "A collection name with forty characters!",
      "collection name",
      MAX_FIELD_STRING_BYTES
    );
    assert.equal(latin40.valid, false);
    if (!latin40.valid) {
      assert.match(latin40.error, /collection name is too long: 40 of 30 bytes/);
    }

    // Cyrillic (2 bytes per character): 15 chars = 30 bytes passes, 16 chars = 32 bytes fails
    const cyrillic30 = "ПриветМирТестАБ";
    assert.equal(utf8ByteLength(cyrillic30), 30);
    assert.equal(
      validateFieldByteLength(cyrillic30, "name", MAX_FIELD_STRING_BYTES).valid,
      true
    );

    const cyrillic32 = "ПриветМирТестАБВ";
    assert.equal(utf8ByteLength(cyrillic32), 32);
    const cyrillicFail = validateFieldByteLength(
      cyrillic32,
      "trait key",
      MAX_FIELD_STRING_BYTES
    );
    assert.equal(cyrillicFail.valid, false);
    if (!cyrillicFail.valid) {
      assert.match(cyrillicFail.error, /trait key is too long: 32 of 30 bytes/);
    }

    // Emoji (4 bytes per character): 7 rockets + 2 ASCII = 30 bytes passes, 8 rockets = 32 bytes fails
    const emoji30 = `${"🚀".repeat(7)}AB`;
    assert.equal(utf8ByteLength(emoji30), 30);
    assert.equal(
      validateFieldByteLength(emoji30, "name", MAX_FIELD_STRING_BYTES).valid,
      true
    );

    const emoji32 = "🚀".repeat(8);
    assert.equal(utf8ByteLength(emoji32), 32);
    const emojiFail = validateFieldByteLength(
      emoji32,
      "trait value",
      MAX_FIELD_STRING_BYTES
    );
    assert.equal(emojiFail.valid, false);
    if (!emojiFail.valid) {
      assert.match(emojiFail.error, /trait value is too long: 32 of 30 bytes/);
    }

    // Symbol max 6 UTF-8 bytes
    assert.equal(
      validateFieldByteLength("MINANF", "symbol", MAX_SYMBOL_BYTES).valid,
      true
    );
    assert.equal(
      validateFieldByteLength("МИНА", "symbol", MAX_SYMBOL_BYTES).valid,
      false
    );

    // cmsStoreNFT refuses >30-byte Cyrillic name or trait value
    const validPinata =
      "https://gateway.pinata.cloud/ipfs/QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG";
    const badDraftName = cmsStoreNFT({
      data: {
        symbol: "NFT",
        mintType: "nft",
        collectionAddress: VALID_ADDR_A,
        name: cyrillic32,
        imageURL: validPinata,
        adminAddress: VALID_ADDR_B,
        traits: [],
      },
    });
    assert.equal(badDraftName.success, false);
    if (!badDraftName.success) {
      assert.match(badDraftName.error, /32 of 30 bytes/);
    }

    const badDraftTrait = cmsStoreNFT({
      data: {
        symbol: "NFT",
        mintType: "nft",
        collectionAddress: VALID_ADDR_A,
        name: "Valid Name",
        imageURL: validPinata,
        adminAddress: VALID_ADDR_B,
        traits: [{ key: "Color", value: emoji32, isPrivate: false }],
      },
    });
    assert.equal(badDraftTrait.success, false);
    if (!badDraftTrait.success) {
      assert.match(badDraftTrait.error, /32 of 30 bytes/);
    }

    // Reject raw leading/trailing control characters, lone UTF-16 surrogates, and outer spaces when strictRaw
    assert.equal(
      validateFieldByteLength("\nValidName\t", "name", MAX_FIELD_STRING_BYTES)
        .valid,
      false
    );
    assert.equal(
      validateFieldByteLength(
        `Valid\uD800Name`,
        "name",
        MAX_FIELD_STRING_BYTES
      ).valid,
      false
    );
    assert.equal(
      validateFieldByteLength(
        `  ${"A".repeat(30)}  `,
        "name",
        MAX_FIELD_STRING_BYTES,
        { rejectOuterWhitespace: true }
      ).valid,
      false
    );
    assert.equal(truncateUtf8Bytes(`hello\uD800world`, 32).isWellFormed(), true);

    // cmsStoreNFT trims outer spaces on name, symbol, and traits before wallet signing
    const trimmedDraft = cmsStoreNFT({
      data: {
        symbol: "  NFT  ",
        mintType: "nft",
        collectionAddress: VALID_ADDR_A,
        name: "  Trimmed NFT  ",
        imageURL: validPinata,
        adminAddress: VALID_ADDR_B,
        traits: [{ key: "  Tier  ", value: "  Rare  ", isPrivate: false }],
      },
    });
    assert.equal(trimmedDraft.success, true);
    if (trimmedDraft.success) {
      assert.equal(trimmedDraft.nft.name, "Trimmed NFT");
      assert.equal(trimmedDraft.nft.symbol, "NFT");
      assert.equal(trimmedDraft.nft.traits?.[0]?.key, "Tier");
      assert.equal(trimmedDraft.nft.traits?.[0]?.value, "Rare");
    }
  });

  it("builds, serializes, caches, and validates signed draft-read envelopes (A6)", () => {
    const now = 1_767_000_000_000;
    const expiry = now + CMS_READ_SIGNATURE_TTL_MS;
    const message = buildCmsReadMessage({
      collectionAddress: VALID_ADDR_A,
      expiry,
    });
    assert.deepEqual(JSON.parse(message), {
      collectionAddress: VALID_ADDR_A,
      expiry,
    });

    const signature = serializeCmsReadSignature({
      message,
      expiry,
      publicKey: VALID_ADDR_B,
      field: "12345",
      scalar: "67890",
    });
    const parsedEnv = JSON.parse(signature) as Record<string, unknown>;
    assert.equal(parsedEnv.data, message);
    assert.equal(parsedEnv.field, "12345");
    assert.equal(parsedEnv.scalar, "67890");
    assert.equal(parsedEnv.expiry, expiry);
    assert.equal(parsedEnv.publicKey, VALID_ADDR_B);

    // Server envelope validation accepts valid signed envelope
    assert.deepEqual(
      validateCmsReadSignatureEnvelope({
        signature,
        collectionAddress: VALID_ADDR_A,
        now,
      }),
      { valid: true }
    );

    // Rejects wrong collection, missing signature, expired signature, and >24h expiry
    assert.equal(
      validateCmsReadSignatureEnvelope({
        signature,
        collectionAddress: VALID_ADDR_B,
        now,
      }).valid,
      false
    );
    assert.equal(
      validateCmsReadSignatureEnvelope({
        signature: "",
        collectionAddress: VALID_ADDR_A,
        now,
      }).valid,
      false
    );
    const expiredCheck = validateCmsReadSignatureEnvelope({
      signature,
      collectionAddress: VALID_ADDR_A,
      now: expiry + 1,
    });
    assert.equal(expiredCheck.valid, false);
    if (!expiredCheck.valid) {
      assert.equal(expiredCheck.expired, true);
    }
    const tooLongExpiry = now + 25 * 60 * 60 * 1000;
    const tooLongSig = serializeCmsReadSignature({
      message: buildCmsReadMessage({
        collectionAddress: VALID_ADDR_A,
        expiry: tooLongExpiry,
      }),
      expiry: tooLongExpiry,
      publicKey: VALID_ADDR_B,
      field: "12345",
      scalar: "67890",
    });
    assert.equal(
      validateCmsReadSignatureEnvelope({
        signature: tooLongSig,
        collectionAddress: VALID_ADDR_A,
        now,
      }).valid,
      false
    );

    // Rejects missing or empty field/scalar in both serializer and server envelope validator (H2)
    assert.throws(() =>
      serializeCmsReadSignature({
        message,
        expiry,
        publicKey: VALID_ADDR_B,
        field: "",
        scalar: "67890",
      })
    );
    assert.equal(
      validateCmsReadSignatureEnvelope({
        signature: JSON.stringify({
          data: message,
          expiry,
          publicKey: VALID_ADDR_B,
        }),
        collectionAddress: VALID_ADDR_A,
        now,
      }).valid,
      false
    );
    assert.equal(
      validateCmsReadSignatureEnvelope({
        signature: JSON.stringify({
          data: message,
          field: "   ",
          scalar: "67890",
          expiry,
          publicKey: VALID_ADDR_B,
        }),
        collectionAddress: VALID_ADDR_A,
        now,
      }).valid,
      false
    );

    // Memory cache reuse helper enforces account, collection, and expiry buffer
    const cached = {
      account: VALID_ADDR_B,
      collectionAddress: VALID_ADDR_A,
      expiry,
      signature,
    };
    assert.equal(
      isCmsReadSignatureValidFor(cached, VALID_ADDR_B, VALID_ADDR_A, now),
      true
    );
    assert.equal(
      isCmsReadSignatureValidFor(cached, VALID_ADDR_A, VALID_ADDR_A, now),
      false
    );
    assert.equal(
      isCmsReadSignatureValidFor(cached, VALID_ADDR_B, VALID_ADDR_B, now),
      false
    );
    assert.equal(
      isCmsReadSignatureValidFor(cached, VALID_ADDR_B, VALID_ADDR_A, expiry - 10_000),
      false
    );
  });

  it("sends identical explicit permissions whether the permissions window was opened or not (D1)", () => {
    const validPinata =
      "https://gateway.pinata.cloud/ipfs/QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG";

    // Single source of truth defaults: canPause, canTransfer, canApprove are true; all others false
    assert.deepEqual(DEFAULT_NFT_PERMISSIONS, {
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
    assert.deepEqual(DEFAULT_COLLECTION_PERMISSIONS, {
      requireTransferApproval: false,
      mintingIsLimited: false,
    });

    // Simulate a permissions window opened and saved without any changes
    const savedUnchangedNft = new NftPermissions({
      ...resolveNftPermissionFlags(undefined),
    });
    const savedUnchangedCollection = new CollectionPermissions({
      requireTransferApproval:
        DEFAULT_COLLECTION_PERMISSIONS.requireTransferApproval,
    });
    assert.equal(savedUnchangedNft.isDefault(), true);
    assert.equal(savedUnchangedCollection.isDefault(), true);
    assert.equal(new NftPermissions({ canPause: false }).isDefault(), false);

    // Master NFT / individual NFT payload: unsaved form vs saved-unchanged form
    const unsavedNftPayload = buildNftDataPayload({
      nftPermissions: undefined,
      owner: VALID_ADDR_B,
    });
    const savedUnchangedNftPayload = buildNftDataPayload({
      nftPermissions: savedUnchangedNft,
      owner: VALID_ADDR_B,
    });
    assert.deepEqual(unsavedNftPayload, savedUnchangedNftPayload);
    assert.equal(unsavedNftPayload.canPause, true);
    assert.equal(unsavedNftPayload.canTransfer, true);
    assert.equal(unsavedNftPayload.canApprove, true);
    assert.equal(unsavedNftPayload.isPaused, false);
    assert.equal(unsavedNftPayload.owner, VALID_ADDR_B);

    // Collection permissions payload: unsaved form vs saved-unchanged form
    const unsavedCollectionPayload = buildCollectionDataPayload(undefined);
    const savedUnchangedCollectionPayload = buildCollectionDataPayload(
      savedUnchangedCollection
    );
    assert.deepEqual(unsavedCollectionPayload, savedUnchangedCollectionPayload);
    assert.equal(unsavedCollectionPayload.requireTransferApproval, false);
    assert.equal(unsavedCollectionPayload.mintingIsLimited, false);

    // Draft CMS payload: unsaved form vs saved-unchanged form
    const draftUnsaved = cmsStoreNFT({
      data: {
        symbol: "NFT",
        mintType: "nft",
        collectionAddress: VALID_ADDR_A,
        name: "Default Perms Draft",
        imageURL: validPinata,
        adminAddress: VALID_ADDR_B,
        traits: [],
        nftPermissions: undefined,
        collectionPermissions: undefined,
      },
    });
    const draftSavedUnchanged = cmsStoreNFT({
      data: {
        symbol: "NFT",
        mintType: "nft",
        collectionAddress: VALID_ADDR_A,
        name: "Default Perms Draft",
        imageURL: validPinata,
        adminAddress: VALID_ADDR_B,
        traits: [],
        nftPermissions: savedUnchangedNft,
        collectionPermissions: savedUnchangedCollection,
      },
    });
    assert.equal(draftUnsaved.success, true);
    assert.equal(draftSavedUnchanged.success, true);
    if (draftUnsaved.success && draftSavedUnchanged.success) {
      assert.deepEqual(draftUnsaved.nft, draftSavedUnchanged.nft);
      assert.equal(draftUnsaved.nft.nftData?.canPause, true);
    }

    // Refuse isPaused: true with canPause: false everywhere
    assert.equal(
      validateNftPermissionsCombination({ isPaused: true, canPause: false })
        .valid,
      false
    );
    assert.equal(
      validateNftPermissionsCombination({ isPaused: true, canPause: true })
        .valid,
      true
    );
    assert.equal(
      validateNftPermissionsCombination({ isPaused: false, canPause: false })
        .valid,
      true
    );
    assert.equal(
      validateNftPermissionsCombination({ isPaused: false, canPause: true })
        .valid,
      true
    );

    const invalidPausedDraft = cmsStoreNFT({
      data: {
        symbol: "NFT",
        mintType: "nft",
        collectionAddress: VALID_ADDR_A,
        name: "Stuck Paused NFT",
        imageURL: validPinata,
        adminAddress: VALID_ADDR_B,
        traits: [],
        nftPermissions: new NftPermissions({
          isPaused: true,
          canPause: false,
        }),
      },
    });
    assert.equal(invalidPausedDraft.success, false);

    // JSON null fields do not serialize into "null" / 0 or break isDefault()
    const fromNullFields = new NftPermissions({
      owner: null as unknown as undefined,
      id: null as unknown as undefined,
      metadataVerificationKeyHash: null as unknown as undefined,
    });
    assert.equal(fromNullFields.isDefault(), true);
    const payloadFromNulls = buildNftDataPayload({
      nftPermissions: {
        owner: null as unknown as undefined,
        id: null as unknown as undefined,
        metadataVerificationKeyHash: null as unknown as undefined,
      },
    });
    assert.equal("owner" in payloadFromNulls, false);
    assert.equal("id" in payloadFromNulls, false);
    assert.equal("metadataVerificationKeyHash" in payloadFromNulls, false);
    const colPayloadFromNulls = buildCollectionDataPayload({
      royaltyFee: null as unknown as undefined,
      transferFee: null as unknown as undefined,
    });
    assert.equal("royaltyFee" in colPayloadFromNulls, false);
    assert.equal("transferFee" in colPayloadFromNulls, false);

    // Reject whitespace/boolean/negative fees and empty owner/hash strings
    const payloadFromEmptyStrings = buildNftDataPayload({
      nftPermissions: {
        owner: "   ",
        metadataVerificationKeyHash: "   ",
      },
      owner: "   ",
    });
    assert.equal("owner" in payloadFromEmptyStrings, false);
    assert.equal("metadataVerificationKeyHash" in payloadFromEmptyStrings, false);
    const colPayloadFromInvalidFees = buildCollectionDataPayload({
      royaltyFee: -1,
      transferFee: "   ",
    });
    assert.equal("royaltyFee" in colPayloadFromInvalidFees, false);
    assert.equal("transferFee" in colPayloadFromInvalidFees, false);
    const colPayloadFromBoolFee = buildCollectionDataPayload({
      transferFee: true as unknown as number,
    });
    assert.equal("transferFee" in colPayloadFromBoolFee, false);

    // Reject hex / scientific transferFee strings and never crash or coerce object/boolean id values
    const colPayloadFromHexFee = buildCollectionDataPayload({
      transferFee: "0x10",
    });
    assert.equal("transferFee" in colPayloadFromHexFee, false);
    const colPayloadFromSciFee = buildCollectionDataPayload({
      transferFee: "1e5",
    });
    assert.equal("transferFee" in colPayloadFromSciFee, false);
    const colPayloadFromValidFee = buildCollectionDataPayload({
      transferFee: "1.5",
      royaltyFee: 1000,
    });
    assert.equal(colPayloadFromValidFee.transferFee, 1.5);
    assert.equal(colPayloadFromValidFee.royaltyFee, 1000);

    for (const badId of [
      { toString: null },
      {},
      [],
      true,
      "   ",
    ] as unknown as string[]) {
      const payloadFromBadId = buildNftDataPayload({
        nftPermissions: { id: badId },
      });
      assert.equal("id" in payloadFromBadId, false);
    }
    const payloadFromBigIntId = buildNftDataPayload({
      nftPermissions: { id: BigInt(42) },
    });
    assert.equal(payloadFromBigIntId.id, "42");
  });

  it("requires a positive integer draft ID for deletion, blocks cross-endpoint replay, and keeps storeNft ID on list entries (D3 & E1)", () => {
    const now = 1_767_000_000_000;
    const expiry = now + CMS_READ_SIGNATURE_TTL_MS;

    const deleteMsg = buildCmsDeleteMessage({
      collectionAddress: VALID_ADDR_A,
      id: 42,
      nftName: "Crystal Star Tree",
      expiry,
    });
    assert.deepEqual(JSON.parse(deleteMsg), {
      action: CMS_DELETE_ACTION,
      collectionAddress: VALID_ADDR_A,
      id: 42,
      nftName: "Crystal Star Tree",
      expiry,
    });

    const deleteSig = serializeCmsDeleteSignature({
      message: deleteMsg,
      expiry,
      publicKey: VALID_ADDR_B,
      field: "11111",
      scalar: "22222",
    });

    // Valid delete envelope with informational nftName passes
    assert.deepEqual(
      validateCmsDeleteSignatureEnvelope({
        signature: deleteSig,
        collectionAddress: VALID_ADDR_A,
        id: 42,
        now,
      }),
      { valid: true }
    );

    // Valid delete envelope without nftName (e.g. legacy >30-byte name) also passes
    const idOnlyMsg = buildCmsDeleteMessage({
      collectionAddress: VALID_ADDR_A,
      id: 42,
      expiry,
    });
    const idOnlySig = serializeCmsDeleteSignature({
      message: idOnlyMsg,
      expiry,
      publicKey: VALID_ADDR_B,
      field: "33333",
      scalar: "44444",
    });
    assert.deepEqual(
      validateCmsDeleteSignatureEnvelope({
        signature: idOnlySig,
        collectionAddress: VALID_ADDR_A,
        id: 42,
        now,
      }),
      { valid: true }
    );

    // E1: Refuse any delete message or signature without a positive integer draft ID (even when nftName is present)
    for (const badId of [
      undefined,
      0,
      -1,
      1.5,
      Number.NaN,
      "42",
    ] as unknown as number[]) {
      assert.throws(() =>
        buildCmsDeleteMessage({
          collectionAddress: VALID_ADDR_A,
          id: badId,
          nftName: "Crystal Star Tree",
          expiry,
        })
      );
    }

    const nameOnlyRawMsg = JSON.stringify({
      action: CMS_DELETE_ACTION,
      collectionAddress: VALID_ADDR_A,
      nftName: "Crystal Star Tree",
      expiry,
    });
    assert.throws(() =>
      serializeCmsDeleteSignature({
        message: nameOnlyRawMsg,
        expiry,
        publicKey: VALID_ADDR_B,
        field: "11111",
        scalar: "22222",
      })
    );
    const forgedNameOnlyEnvelope = JSON.stringify({
      data: nameOnlyRawMsg,
      field: "11111",
      scalar: "22222",
      expiry,
      publicKey: VALID_ADDR_B,
    });
    assert.equal(
      validateCmsDeleteSignatureEnvelope({
        signature: forgedNameOnlyEnvelope,
        collectionAddress: VALID_ADDR_A,
        id: 42,
        now,
      }).valid,
      false
    );
    assert.equal(
      validateCmsDeleteSignatureEnvelope({
        signature: deleteSig,
        collectionAddress: VALID_ADDR_A,
        id: 0,
        now,
      }).valid,
      false
    );

    // Reject mismatched draft ID, wrong collection, or expired delete signature
    assert.equal(
      validateCmsDeleteSignatureEnvelope({
        signature: deleteSig,
        collectionAddress: VALID_ADDR_A,
        id: 99,
        now,
      }).valid,
      false
    );
    assert.equal(
      validateCmsDeleteSignatureEnvelope({
        signature: deleteSig,
        collectionAddress: VALID_ADDR_B,
        id: 42,
        now,
      }).valid,
      false
    );
    const expiredDelete = validateCmsDeleteSignatureEnvelope({
      signature: deleteSig,
      collectionAddress: VALID_ADDR_A,
      id: 42,
      now: expiry + 1,
    });
    assert.equal(expiredDelete.valid, false);
    if (!expiredDelete.valid) {
      assert.equal(expiredDelete.expired, true);
    }

    // Block cross-endpoint replay in BOTH directions:
    // 1. A cms:read signature cannot be replayed on cms:delete
    const readMsg = buildCmsReadMessage({
      collectionAddress: VALID_ADDR_A,
      expiry,
    });
    const readSig = serializeCmsReadSignature({
      message: readMsg,
      expiry,
      publicKey: VALID_ADDR_B,
      field: "55555",
      scalar: "66666",
    });
    assert.equal(
      validateCmsDeleteSignatureEnvelope({
        signature: readSig,
        collectionAddress: VALID_ADDR_A,
        id: 42,
        now,
      }).valid,
      false
    );

    // 2. A cms:delete signature cannot be replayed on cms:read
    assert.equal(
      validateCmsReadSignatureEnvelope({
        signature: deleteSig,
        collectionAddress: VALID_ADDR_A,
        now,
      }).valid,
      false
    );

    // 3. cms:store signature validation blocks cms:read replay, cms:delete replay, payload tampering, and malformed envelopes
    const validPinataForStore =
      "https://gateway.pinata.cloud/ipfs/QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG";
    const storeDraftObj = {
      collectionAddress: VALID_ADDR_A,
      symbol: "NFT",
      name: "Star Tree",
      imageURL: validPinataForStore,
      traits: [],
    };
    const validStoreMessage = JSON.stringify({
      nft: storeDraftObj,
      expiry,
    });
    const validStoreSig = JSON.stringify({
      data: validStoreMessage,
      field: "77777",
      scalar: "88888",
      expiry,
      publicKey: VALID_ADDR_B,
    });
    assert.deepEqual(
      validateCmsStoreSignatureEnvelope({
        signature: validStoreSig,
        collectionAddress: VALID_ADDR_A,
        nftName: "Star Tree",
        nft: storeDraftObj,
        now,
      }),
      { valid: true }
    );
    // Tampering with signed NFT payload fields (e.g. imageURL) must fail deep-equality check
    assert.equal(
      validateCmsStoreSignatureEnvelope({
        signature: validStoreSig,
        collectionAddress: VALID_ADDR_A,
        nftName: "Star Tree",
        nft: {
          ...storeDraftObj,
          imageURL:
            "https://gateway.pinata.cloud/ipfs/bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi",
        },
        now,
      }).valid,
      false
    );
    // Block __proto__ substitution bypass, non-plain Date objects, and deeply nested recursion DoS
    const protoBypassMsg = `{"nft":{"collectionAddress":${JSON.stringify(VALID_ADDR_A)},"name":"Star Tree","__proto__":{}},"expiry":${expiry}}`;
    const protoBypassSig = JSON.stringify({
      data: protoBypassMsg,
      field: "77777",
      scalar: "88888",
      expiry,
      publicKey: VALID_ADDR_B,
    });
    assert.equal(
      validateCmsStoreSignatureEnvelope({
        signature: protoBypassSig,
        collectionAddress: VALID_ADDR_A,
        nftName: "Star Tree",
        nft: {
          collectionAddress: VALID_ADDR_A,
          name: "Star Tree",
          imageURL: validPinataForStore,
        },
        now,
      }).valid,
      false
    );
    const dateMismatchMsg = JSON.stringify({
      nft: {
        collectionAddress: VALID_ADDR_A,
        name: "Star Tree",
        imageURL: validPinataForStore,
        nftData: {},
      },
      expiry,
    });
    const dateMismatchSig = JSON.stringify({
      data: dateMismatchMsg,
      field: "77777",
      scalar: "88888",
      expiry,
      publicKey: VALID_ADDR_B,
    });
    assert.equal(
      validateCmsStoreSignatureEnvelope({
        signature: dateMismatchSig,
        collectionAddress: VALID_ADDR_A,
        nftName: "Star Tree",
        nft: {
          collectionAddress: VALID_ADDR_A,
          name: "Star Tree",
          imageURL: validPinataForStore,
          nftData: new Date("2026-01-01T00:00:00Z") as unknown as Record<
            string,
            never
          >,
        },
        now,
      }).valid,
      false
    );
    const deepBrackets = `${"[".repeat(5000)}${"]".repeat(5000)}`;
    const deepNestedNft = JSON.parse(
      `{"collectionAddress":${JSON.stringify(VALID_ADDR_A)},"name":"Star Tree","extra":${deepBrackets}}`
    );
    const deepNestedSig = JSON.stringify({
      data: JSON.stringify({ nft: deepNestedNft, expiry }),
      field: "77777",
      scalar: "88888",
      expiry,
      publicKey: VALID_ADDR_B,
    });
    assert.equal(
      validateCmsStoreSignatureEnvelope({
        signature: deepNestedSig,
        collectionAddress: VALID_ADDR_A,
        nftName: "Star Tree",
        nft: deepNestedNft,
        now,
      }).valid,
      false
    );
    // Block cms:read -> cms:store and cms:delete -> cms:store cross-endpoint replay
    assert.equal(
      validateCmsStoreSignatureEnvelope({
        signature: readSig,
        collectionAddress: VALID_ADDR_A,
        nftName: "Star Tree",
        now,
      }).valid,
      false
    );
    assert.equal(
      validateCmsStoreSignatureEnvelope({
        signature: deleteSig,
        collectionAddress: VALID_ADDR_A,
        nftName: "Crystal Star Tree",
        now,
      }).valid,
      false
    );
    // Reject malformed envelopes, invalid collectionAddress, and fractional expiry across validators
    for (const badSig of [
      "null",
      "[]",
      "123",
      "{}",
      '{"data":123}',
      '{"data":"null"}',
      '{"data":"[]"}',
    ]) {
      assert.equal(
        validateCmsStoreSignatureEnvelope({
          signature: badSig,
          collectionAddress: VALID_ADDR_A,
          nftName: "Star Tree",
          now,
        }).valid,
        false
      );
    }
    const fractionalExpirySig = JSON.stringify({
      data: JSON.stringify({
        action: CMS_DELETE_ACTION,
        collectionAddress: VALID_ADDR_A,
        id: 42,
        expiry: expiry + 0.5,
      }),
      field: "11111",
      scalar: "22222",
      expiry: expiry + 0.5,
      publicKey: VALID_ADDR_B,
    });
    assert.equal(
      validateCmsDeleteSignatureEnvelope({
        signature: fractionalExpirySig,
        collectionAddress: VALID_ADDR_A,
        id: 42,
        now,
      }).valid,
      false
    );
    assert.equal(
      validateCmsReadSignatureEnvelope({
        signature: readSig,
        collectionAddress: "not-a-mina-address",
        now,
      }).valid,
      false
    );

    // E1: The ID returned by storeNft() reaches the new entry in the saved drafts list
    const validPinata =
      "https://gateway.pinata.cloud/ipfs/QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG";
    const builtDraft = cmsStoreNFT({
      data: {
        symbol: "NFT",
        mintType: "nft",
        collectionAddress: VALID_ADDR_A,
        name: "Star Tree",
        imageURL: validPinata,
        adminAddress: VALID_ADDR_B,
        traits: [],
      },
    });
    assert.equal(builtDraft.success, true);
    if (builtDraft.success) {
      const storeReply = parseCmsStoreReply({ success: true, id: 113 });
      assert.deepEqual(storeReply, { success: true, id: 113 });
      assert.deepEqual(
        parseCmsStoreReply({ success: false, error: "Rejected" }),
        { success: false }
      );
      assert.deepEqual(parseCmsStoreReply({ success: null }), {
        success: false,
      });
      assert.deepEqual(parseCmsStoreReply({ success: "false" }), {
        success: false,
      });
      assert.deepEqual(parseCmsStoreReply({ error: "Rejected" }), {
        success: false,
      });
      assert.deepEqual(
        parseCmsStoreReply({ error: { message: "Forbidden" } }),
        { success: false }
      );
      assert.deepEqual(parseCmsStoreReply({ error: ["bad"] }), {
        success: false,
      });
      assert.deepEqual(parseCmsStoreReply({ error: true }), {
        success: false,
      });
      assert.deepEqual(parseCmsStoreReply(null), { success: false });

      const newEntry = createSavedDraftEntry({
        entryKey: "draft-1",
        nft: builtDraft.nft,
        storedId: storeReply.success ? storeReply.id : undefined,
      });
      assert.equal(newEntry.id, "draft-1");
      assert.equal(newEntry.cmsId, 113);
      assert.equal(newEntry.nft.name, "Star Tree");

      // Older server replies without a valid positive integer ID leave cmsId undefined
      for (const legacyBody of [
        { success: true },
        { success: true, id: 0 },
        { success: true, id: -5 },
        { success: true, id: "113" },
      ]) {
        const legacyReply = parseCmsStoreReply(legacyBody);
        assert.equal(legacyReply.success, true);
        if (legacyReply.success) {
          assert.equal(legacyReply.id, undefined);
          const legacyEntry = createSavedDraftEntry({
            entryKey: "draft-legacy",
            nft: builtDraft.nft,
            storedId: legacyReply.id,
          });
          assert.equal(legacyEntry.cmsId, undefined);
        }
      }

      // readNft rows with and without numeric id map cleanly via toSavedDraftEntries
      let seq = 1;
      const readEntries = toSavedDraftEntries(
        [
          { ...builtDraft.nft, id: 205 } as typeof builtDraft.nft,
          builtDraft.nft,
        ],
        () => `draft-${seq++}`
      );
      assert.equal(readEntries[0]?.cmsId, 205);
      assert.equal(readEntries[1]?.cmsId, undefined);
    }
  });
});
