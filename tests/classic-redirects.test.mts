import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { classicRedirects } from "../classic-redirects.mjs";

const EXPECTED_SAME_PATH_SOURCES = [
  "/@:id",
  "/nft/:id",
  "/rollup/tx/:id",
  "/prove",
  "/verify",
  "/faucet",
  "/transfer",
  "/update",
  "/tools",
  "/proofs",
  "/posts",
  "/corporate",
  "/agreement/terms.pdf",
];

describe("classicRedirects", () => {
  it("returns an empty list on devnet and when chain is undefined", () => {
    assert.deepEqual(classicRedirects("mina:devnet"), []);
    assert.deepEqual(classicRedirects(undefined), []);
    assert.deepEqual(classicRedirects(""), []);
  });

  it("maps every old mainnet address to its fixed target with permanent: false", () => {
    const rules = classicRedirects("mina:mainnet");
    const bySource = new Map(rules.map((r) => [r.source, r]));

    for (const source of EXPECTED_SAME_PATH_SOURCES) {
      assert.deepEqual(bySource.get(source), {
        source,
        destination: `https://classic.minanft.io${source}`,
        permanent: false,
      });
    }

    assert.deepEqual(bySource.get("/%40:id"), {
      source: "/%40:id",
      destination: "https://classic.minanft.io/@:id",
      permanent: false,
    });

    assert.deepEqual(bySource.get("/create/nft"), {
      source: "/create/nft",
      destination: "/create",
      permanent: false,
    });

    assert.equal(rules.length, EXPECTED_SAME_PATH_SOURCES.length + 2);

    for (const rule of rules) {
      assert.equal(rule.permanent, false);
      assert.ok(
        rule.destination.startsWith("https://classic.minanft.io/") ||
          rule.destination === "/create",
        `Unexpected redirect destination: ${rule.destination}`
      );
    }
  });

  it("never redirects current site routes such as /, /explore, /create, or /nft/:a/:b", () => {
    const rules = classicRedirects("mina:mainnet");
    const sources = new Set(rules.map((r) => r.source));

    assert.equal(sources.has("/"), false);
    assert.equal(sources.has("/explore"), false);
    assert.equal(sources.has("/create"), false);
    assert.equal(sources.has("/nft/:a/:b"), false);

    for (const rule of rules) {
      assert.equal(
        /^\/nft\/[^/]+\/[^/]+/.test(rule.source),
        false,
        `Rule should not match two-segment NFT routes: ${rule.source}`
      );
    }
  });
});
