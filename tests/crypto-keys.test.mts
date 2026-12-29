import assert from "node:assert/strict";
import crypto from "node:crypto";
import { describe, it } from "node:test";
import {
  decryptKeysFile,
  encryptKeysPayload,
  validateEncryptedKeyFileText,
} from "../src/lib/crypto-keys.ts";

const BASE58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

function makeRuntimeMinaAddress(): string {
  const bytes = crypto.randomBytes(51);
  let suffix = "";
  for (const b of bytes) {
    suffix += BASE58[b % BASE58.length];
  }
  return `B62q${suffix}`;
}

describe("encrypted private-key backup", () => {
  const metadata = {
    chain: "mina:devnet" as const,
    mintType: "collection" as const,
    collectionAddress: makeRuntimeMinaAddress(),
    createdAt: "2026-12-28T00:00:00.000Z",
  };

  it("round-trips encrypted random test material with AAD binding", async () => {
    const runtimeSecret = crypto.randomBytes(24).toString("hex");
    const password = `Pass-${crypto.randomBytes(12).toString("hex")}`;

    const { jsonText } = await encryptKeysPayload({
      payload: { runtimeSecret },
      password,
      metadata,
      iterations: 100_000,
    });

    const decrypted = await decryptKeysFile({ fileText: jsonText, password });
    assert.deepEqual(decrypted.payload, { runtimeSecret });
    assert.deepEqual(decrypted.metadata, metadata);
  });

  it("rejects passwords shorter than 12 characters", async () => {
    await assert.rejects(
      encryptKeysPayload({
        payload: { k: "v" },
        password: "short",
        metadata,
        iterations: 100_000,
      }),
      /at least 12 characters/
    );
  });

  it("rejects wrong passwords and tampered AAD metadata", async () => {
    const password = `Correct-${crypto.randomBytes(8).toString("hex")}`;
    const { file, jsonText } = await encryptKeysPayload({
      payload: { test: true },
      password,
      metadata,
      iterations: 100_000,
    });

    await assert.rejects(
      decryptKeysFile({ fileText: jsonText, password: `${password}-wrong` }),
      /Could not decrypt/
    );

    const tampered = JSON.stringify({
      ...file,
      metadata: { ...file.metadata, chain: "mina:mainnet" },
    });
    await assert.rejects(
      decryptKeysFile({ fileText: tampered, password }),
      /Could not decrypt/
    );
  });

  it("rejects out-of-range KDF iterations (including > 1M) and tampered iterations AAD", async () => {
    const password = `ValidPass-${crypto.randomBytes(8).toString("hex")}`;
    const { file } = await encryptKeysPayload({
      payload: { test: true },
      password,
      metadata,
      iterations: 100_000,
    });

    assert.throws(
      () =>
        validateEncryptedKeyFileText(JSON.stringify({ ...file, iterations: 10 })),
      /Unsupported KDF iterations/
    );
    assert.throws(
      () =>
        validateEncryptedKeyFileText(
          JSON.stringify({ ...file, iterations: 1_500_000 })
        ),
      /Unsupported KDF iterations/
    );
    assert.throws(
      () => validateEncryptedKeyFileText("x".repeat(70_000)),
      /at most 64 KB/
    );

    // Changing iterations inside valid range must fail GCM AAD authentication
    const tamperedIter = JSON.stringify({ ...file, iterations: 100_001 });
    await assert.rejects(
      decryptKeysFile({ fileText: tamperedIter, password }),
      /Could not decrypt/
    );
  });
});
