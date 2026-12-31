import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import {
  buildClassicMigrationMessage,
  CLASSIC_MIGRATION_ACTION,
  CLASSIC_MIGRATION_DISMISS_TTL_MS,
  CLASSIC_MIGRATION_SUBTITLE,
  CLASSIC_MIGRATION_SUCCESS_TITLE,
  CLASSIC_MIGRATION_SUPPORT_EMAIL,
  CLASSIC_MIGRATION_TITLE,
  classicMigrationSupportMailto,
  formatClassicCollectionsLabel,
  formatClassicCollectionsSummary,
  handleClassicCreatorRouteRequest,
  isDismissalActive,
  parseClassicCreators,
  serializeClassicMigrationSignature,
  validateClassicMigrationContacts,
} from "../src/lib/classic-migration.ts";

// Valid Mina base58check addresses invented solely for unit tests (never real or test creator wallets)
const INVENTED_ONE =
  "B62qjYPVrLrDoYaDtPnpCJzLE4v3Wzb76Mz9YbTD4Xtc3Zm9gxoWf9t";
const INVENTED_TWO =
  "B62qqhvKVk2KEia7awrhNM1nPLUEXDM8WiPut7xXKrNDYDae1JU5GzN";
const INVENTED_OTHER =
  "B62qq7ecvBQZQK68dwstL27888NEKZJwNXNFjTyu3xpQcfX5UBivCU6";

describe("classic creator migration helpers", () => {
  it("parses CLASSIC_CREATORS safely and ignores missing/invalid values", () => {
    for (const bad of [
      undefined,
      "",
      "   ",
      "{invalid json",
      '["not-an-object"]',
      '{"invalid-address":["Sample"]}',
      JSON.stringify({ [INVENTED_ONE]: [] }),
    ]) {
      assert.equal(parseClassicCreators(bad).size, 0);
    }

    const valid = parseClassicCreators(
      JSON.stringify({
        [INVENTED_ONE]: ["Sample Alpha"],
        [INVENTED_TWO]: ["Sample Beta", "Sample Gamma", "Sample Beta"],
      })
    );
    assert.deepEqual(valid.get(INVENTED_ONE), ["Sample Alpha"]);
    assert.deepEqual(valid.get(INVENTED_TWO), ["Sample Beta", "Sample Gamma"]);
    assert.equal(valid.get(INVENTED_OTHER), undefined);
  });

  it("validates contacts (at least one required, strict email, rejects control chars)", () => {
    assert.equal(
      validateClassicMigrationContacts({ email: "", discord: "", telegram: "" })
        .ok,
      false
    );
    assert.equal(
      validateClassicMigrationContacts({
        email: "not-an-email",
        discord: "valid_user",
        telegram: "",
      }).ok,
      false
    );
    assert.equal(
      validateClassicMigrationContacts({
        email: "creator@example.com\r\nBcc: bad@example.com",
        discord: "",
        telegram: "",
      }).ok,
      false
    );
    assert.equal(
      validateClassicMigrationContacts({
        email: "",
        discord: "user\nnewline",
        telegram: "",
      }).ok,
      false
    );

    assert.deepEqual(
      validateClassicMigrationContacts({
        email: " creator@example.com ",
        discord: "",
        telegram: "",
      }),
      { ok: true, contacts: { email: "creator@example.com" } }
    );
    assert.deepEqual(
      validateClassicMigrationContacts({
        email: "",
        discord: " creator_handle ",
        telegram: "",
      }),
      { ok: true, contacts: { discord: "creator_handle" } }
    );
    assert.deepEqual(
      validateClassicMigrationContacts({
        email: "",
        discord: "",
        telegram: " @creator_tg ",
      }),
      { ok: true, contacts: { telegram: "@creator_tg" } }
    );
  });

  it("formats singular vs plural wording and 30-day dismissal TTL accurately", () => {
    assert.equal(
      CLASSIC_MIGRATION_TITLE,
      "Migrate your Classic MinaNFT collection to Mesa"
    );
    assert.equal(
      CLASSIC_MIGRATION_SUBTITLE,
      "Tell us how to reach you, and we will contact you to discuss the migration. Nothing is migrated without your agreement."
    );
    assert.equal(
      CLASSIC_MIGRATION_SUCCESS_TITLE,
      "Request sent. We will contact you."
    );
    assert.equal(CLASSIC_MIGRATION_SUPPORT_EMAIL, "support@minanft.io");
    assert.ok(
      classicMigrationSupportMailto(["Sample Alpha"]).startsWith(
        "mailto:support@minanft.io?subject="
      )
    );

    assert.equal(formatClassicCollectionsLabel(["Sample Alpha"]), "Your collection");
    assert.equal(
      formatClassicCollectionsSummary(["Sample Alpha"]),
      "Collection: Sample Alpha"
    );
    assert.equal(
      formatClassicCollectionsLabel(["Sample Beta", "Sample Gamma"]),
      "Your collections"
    );
    assert.equal(
      formatClassicCollectionsSummary(["Sample Beta", "Sample Gamma"]),
      "Collections (2): Sample Beta, Sample Gamma"
    );

    const now = 1_800_000_000_000;
    assert.equal(isDismissalActive(null, now), false);
    assert.equal(isDismissalActive("bad", now), false);
    assert.equal(isDismissalActive(String(now - 1000), now), true);
    assert.equal(
      isDismissalActive(String(now - CLASSIC_MIGRATION_DISMISS_TTL_MS + 1000), now),
      true
    );
    assert.equal(
      isDismissalActive(String(now - CLASSIC_MIGRATION_DISMISS_TTL_MS - 1), now),
      false
    );
  });

  it("builds and serializes action-scoped migration signatures", () => {
    const expiry = 1_800_003_600_000;
    const msg = buildClassicMigrationMessage({
      chain: "mina:devnet",
      creatorAddress: INVENTED_ONE,
      contacts: { email: "creator@example.com", telegram: "@creator" },
      expiry,
    });
    const parsedMsg = JSON.parse(msg);
    assert.equal(parsedMsg.action, CLASSIC_MIGRATION_ACTION);
    assert.equal(parsedMsg.chain, "mina:devnet");
    assert.equal(parsedMsg.creatorAddress, INVENTED_ONE);
    assert.equal(parsedMsg.email, "creator@example.com");
    assert.equal(parsedMsg.telegram, "@creator");

    const envelope = JSON.parse(
      serializeClassicMigrationSignature({
        message: msg,
        expiry,
        publicKey: INVENTED_ONE,
        field: "12345",
        scalar: "67890",
      })
    );
    assert.equal(envelope.publicKey, INVENTED_ONE);
    assert.equal(envelope.expiry, expiry);
    assert.equal(envelope.field, "12345");
    assert.equal(envelope.scalar, "67890");
    assert.equal(envelope.data, msg);

    assert.throws(() =>
      serializeClassicMigrationSignature({
        message: msg,
        expiry,
        publicKey: INVENTED_OTHER,
        field: "1",
        scalar: "2",
      })
    );
  });

  it("route handler returns only the requested address's collections, validates input, enforces limits, and makes no upstream fetch", async () => {
    const rawSetting = JSON.stringify({
      [INVENTED_ONE]: ["Sample Alpha"],
      [INVENTED_TWO]: ["Sample Beta", "Sample Gamma"],
    });
    const lookup = (addr: string) => [
      ...(parseClassicCreators(rawSetting).get(addr) ?? []),
    ];
    const readBody = async (req: Request, maxBytes: number) => {
      const txt = await req.text();
      if (new TextEncoder().encode(txt).byteLength > maxBytes) {
        return { ok: false as const, reason: "too_large" as const };
      }
      return { ok: true as const, text: txt };
    };

    const call = (body: string, allowed = true) =>
      handleClassicCreatorRouteRequest({
        request: new Request("http://localhost/api/classic-creator", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body,
        }),
        checkLimit: async () => ({ allowed }),
        readBody,
        lookupCollections: lookup,
      });

    // Returns only INVENTED_ONE's collection (never INVENTED_TWO's)
    const r1 = await call(JSON.stringify({ address: INVENTED_ONE }));
    assert.equal(r1.status, 200);
    assert.equal(r1.headers.get("cache-control"), "no-store");
    const j1 = await r1.json();
    assert.deepEqual(j1, { success: true, collections: ["Sample Alpha"] });
    assert.ok(!JSON.stringify(j1).includes("Sample Beta"));

    // Returns 2 collections for INVENTED_TWO
    const r2 = await call(JSON.stringify({ address: INVENTED_TWO }));
    assert.equal(r2.status, 200);
    assert.deepEqual(await r2.json(), {
      success: true,
      collections: ["Sample Beta", "Sample Gamma"],
    });

    // Returns empty list for unlisted address
    const r3 = await call(JSON.stringify({ address: INVENTED_OTHER }));
    assert.equal(r3.status, 200);
    assert.deepEqual(await r3.json(), { success: true, collections: [] });

    // Invalid address -> 400
    const r4 = await call(JSON.stringify({ address: "not-a-mina-address" }));
    assert.equal(r4.status, 400);

    // Oversized body -> 413
    const r5 = await call("x".repeat(600));
    assert.equal(r5.status, 413);

    // Rate limited -> 429
    const r6 = await call(JSON.stringify({ address: INVENTED_ONE }), false);
    assert.equal(r6.status, 429);
  });

  it("contains zero silvana.one references in src/", () => {
    const srcDir = path.join(process.cwd(), "src");
    const stack = [srcDir];
    const matches: string[] = [];
    while (stack.length > 0) {
      const dir = stack.pop();
      if (!dir) continue;
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          stack.push(full);
        } else if (/\.(ts|tsx|js|jsx|mjs|cjs)$/.test(entry.name)) {
          const content = readFileSync(full, "utf8");
          if (/silvana\.one/i.test(content)) {
            matches.push(path.relative(process.cwd(), full));
          }
        }
      }
    }
    assert.deepEqual(matches, []);
  });
});
