import assert from "node:assert/strict";
import crypto from "node:crypto";
import { describe, it } from "node:test";
import {
  CMS_READ_SIGNATURE_TTL_MS,
  buildCmsReadMessage,
  cmsStoreNFT,
  isCmsReadSignatureValidFor,
  serializeCmsReadSignature,
  validateCmsReadSignatureEnvelope,
} from "../src/lib/cms.ts";
import { CollectionPermissions, NftPermissions } from "../src/lib/token.ts";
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
});
