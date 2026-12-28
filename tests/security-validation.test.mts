import assert from "node:assert/strict";
import crypto from "node:crypto";
import { describe, it } from "node:test";
import { cmsStoreNFT } from "../src/lib/cms.ts";
import { CollectionPermissions, NftPermissions } from "../src/lib/token.ts";
import {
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
});
