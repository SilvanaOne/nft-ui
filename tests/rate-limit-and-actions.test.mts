import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  getNftActionLabels,
  resolveNftActionKind,
} from "../src/lib/nft-action-labels.ts";
import {
  type PeekableRateLimiter,
  buildGlobalAlertKey,
  buildGlobalKeySpec,
  buildMemoryKeyPrefix,
  buildRedisKeyPrefix,
  buildWindowKeyBase,
  consumeLimiter,
  formatRateLimitMessage,
  formatRateLimitWait,
  peekLimiter,
  resolveRateLimitNetwork,
} from "../src/lib/rate-limit-core.ts";

class InMemoryTestLimiter implements PeekableRateLimiter {
  private readonly points: number;
  private readonly durationMs: number;
  private readonly counts = new Map<string, number>();

  constructor(points: number, durationSeconds: number) {
    this.points = points;
    this.durationMs = durationSeconds * 1000;
  }

  getConsumed(key: string): number {
    return this.counts.get(key) ?? 0;
  }

  async get(key: string) {
    const consumed = this.counts.get(key);
    if (consumed === undefined) return null;
    return {
      remainingPoints: Math.max(this.points - consumed, 0),
      msBeforeNext: this.durationMs,
    };
  }

  async consume(key: string, points = 1) {
    const next = (this.counts.get(key) ?? 0) + points;
    this.counts.set(key, next);
    if (next > this.points) {
      throw {
        remainingPoints: 0,
        msBeforeNext: this.durationMs,
      };
    }
    return {
      remainingPoints: Math.max(this.points - next, 0),
      msBeforeNext: this.durationMs,
    };
  }
}

describe("T2: rate-limit peek, waiting-time formatting, and network key isolation", () => {
  it("peekLimiter uses no point and blocks only once points are exhausted", async () => {
    const limiter = new InMemoryTestLimiter(2, 10_800);
    const key = "ip:203.0.113.10";

    // Repeated peeks before any consume must not consume points
    for (let i = 0; i < 10; i += 1) {
      const res = await peekLimiter(limiter, key, 1);
      assert.deepEqual(res, { ok: true });
    }
    assert.equal(limiter.getConsumed(key), 0);

    // Consume first point: still 1 point left -> repeated peeks stay allowed and consume 0
    assert.deepEqual(await consumeLimiter(limiter, key, 1), { ok: true });
    assert.equal(limiter.getConsumed(key), 1);
    for (let i = 0; i < 5; i += 1) {
      assert.deepEqual(await peekLimiter(limiter, key, 1), { ok: true });
    }
    assert.equal(limiter.getConsumed(key), 1);

    // Consume second (last) point: now 0 remaining -> peek blocks with retryAfterSeconds without consuming
    assert.deepEqual(await consumeLimiter(limiter, key, 1), { ok: true });
    assert.equal(limiter.getConsumed(key), 2);

    const blockedPeek = await peekLimiter(limiter, key, 1);
    assert.deepEqual(blockedPeek, {
      ok: false,
      kind: "limit",
      retryAfterSeconds: 10_800,
    });
    assert.equal(limiter.getConsumed(key), 2);
  });

  it("peekLimiter uses no point on real rate-limiter-flexible RateLimiterMemory when installed", async () => {
    let RateLimiterMemoryCtor:
      | (new (opts: {
          keyPrefix: string;
          points: number;
          duration: number;
        }) => PeekableRateLimiter)
      | undefined;
    try {
      const mod = await import("rate-limiter-flexible");
      RateLimiterMemoryCtor = mod.RateLimiterMemory;
    } catch {
      // Allow running tests directly in checkouts without local node_modules
      return;
    }

    const limiter = new RateLimiterMemoryCtor({
      keyPrefix: "mem:devnet:api:prove:test",
      points: 2,
      duration: 3600,
    });
    const key = "ip:198.51.100.7";

    for (let i = 0; i < 5; i += 1) {
      assert.deepEqual(await peekLimiter(limiter, key, 1), { ok: true });
    }
    assert.equal(await limiter.get(key), null);

    assert.deepEqual(await consumeLimiter(limiter, key, 1), { ok: true });
    const afterOne = await limiter.get(key);
    assert.equal(afterOne?.remainingPoints, 1);
    assert.deepEqual(await peekLimiter(limiter, key, 1), { ok: true });
    assert.equal((await limiter.get(key))?.remainingPoints, 1);

    assert.deepEqual(await consumeLimiter(limiter, key, 1), { ok: true });
    const blocked = await peekLimiter(limiter, key, 1);
    assert.equal(blocked.ok, false);
    if (!blocked.ok && blocked.kind === "limit") {
      assert.ok(blocked.retryAfterSeconds > 3500 && blocked.retryAfterSeconds <= 3600);
    } else {
      assert.fail("Expected peekLimiter to report kind: 'limit'");
    }
  });

  it("formats human-readable waiting times in rate-limit error messages", () => {
    assert.equal(
      formatRateLimitWait(undefined),
      "Please wait a moment before trying again."
    );
    assert.equal(formatRateLimitWait(0), "Please wait a moment before trying again.");
    assert.equal(formatRateLimitWait(1), "Try again in about 1 second.");
    assert.equal(formatRateLimitWait(45), "Try again in about 45 seconds.");
    assert.equal(formatRateLimitWait(60), "Try again in about 1 minute.");
    assert.equal(formatRateLimitWait(900), "Try again in about 15 minutes.");
    assert.equal(formatRateLimitWait(3580), "Try again in about 1 hour.");
    assert.equal(formatRateLimitWait(10_800), "Try again in about 3 hours.");
    assert.equal(formatRateLimitWait(86_400), "Try again in about 24 hours.");

    assert.equal(
      formatRateLimitMessage({
        scope: "prove",
        reason: "limit",
        retryAfterSeconds: 10_800,
      }),
      "Proof limit reached. Try again in about 3 hours."
    );
    assert.equal(
      formatRateLimitMessage({
        scope: "prove",
        reason: "global_limit",
        retryAfterSeconds: 86_400,
      }),
      "The site's daily proof limit has been reached. Try again in about 24 hours."
    );
    assert.equal(
      formatRateLimitMessage({
        scope: "default",
        reason: "limit",
        retryAfterSeconds: 900,
      }),
      "Too many requests. Try again in about 15 minutes."
    );
    assert.equal(
      formatRateLimitMessage({
        scope: "prove",
        reason: "unavailable",
        retryAfterSeconds: 60,
      }),
      "Service rate-limit check is temporarily unavailable. Please try again shortly."
    );
  });

  it("uses distinct devnet and mainnet names for every window, memory, global, and alert key", () => {
    const devnet = resolveRateLimitNetwork("mina:devnet");
    const mainnet = resolveRateLimitNetwork("mina:mainnet");
    assert.equal(devnet, "devnet");
    assert.equal(mainnet, "mainnet");
    assert.throws(() => resolveRateLimitNetwork(undefined));
    assert.throws(() => resolveRateLimitNetwork("mina:testnet"));

    const devDayPrefix = buildRedisKeyPrefix(
      buildWindowKeyBase(devnet, "api:prove", "day")
    );
    const mainDayPrefix = buildRedisKeyPrefix(
      buildWindowKeyBase(mainnet, "api:prove", "day")
    );
    assert.equal(devDayPrefix, "rl:devnet:api:prove:day");
    assert.equal(mainDayPrefix, "rl:mainnet:api:prove:day");
    assert.notEqual(devDayPrefix, mainDayPrefix);

    const devV6Prefix = buildRedisKeyPrefix(
      buildWindowKeyBase(devnet, "api:prove", "day", true)
    );
    const mainV6Prefix = buildRedisKeyPrefix(
      buildWindowKeyBase(mainnet, "api:prove", "day", true)
    );
    assert.notEqual(devV6Prefix, mainV6Prefix);

    const devMemPrefix = buildMemoryKeyPrefix(
      buildWindowKeyBase(devnet, "api:read", "min")
    );
    const mainMemPrefix = buildMemoryKeyPrefix(
      buildWindowKeyBase(mainnet, "api:read", "min")
    );
    assert.notEqual(devMemPrefix, mainMemPrefix);

    const devGlobal = buildGlobalKeySpec(devnet, "api:prove", "prove:global");
    const mainGlobal = buildGlobalKeySpec(mainnet, "api:prove", "prove:global");
    assert.equal(devGlobal.redisKeyPrefix, "rl:devnet:api:prove:global");
    assert.equal(mainGlobal.redisKeyPrefix, "rl:mainnet:api:prove:global");
    assert.notEqual(devGlobal.redisKeyPrefix, mainGlobal.redisKeyPrefix);
    assert.notEqual(devGlobal.key, mainGlobal.key);

    const devAlert = buildGlobalAlertKey(devnet, "prove:global", "2026-12-30");
    const mainAlert = buildGlobalAlertKey(mainnet, "prove:global", "2026-12-30");
    assert.notEqual(devAlert, mainAlert);
  });
});

describe("T1: cancel sale and revoke approval timeline copy", () => {
  const baseTx = {
    collectionAddress: "B62qcol",
    nftAddress: "B62qnft",
    sender: "B62qsender",
  };

  it("distinguishes cancel sale from sell and revoke approval from approve", () => {
    const cancelSaleTx = {
      ...baseTx,
      txType: "nft:approve" as const,
      nftApproveParams: {},
    };
    const approveTx = {
      ...baseTx,
      txType: "nft:approve" as const,
      nftApproveParams: { to: "B62qapproved" },
    };
    const sellTx = {
      ...baseTx,
      txType: "nft:sell" as const,
      nftSellParams: { price: 5 },
    };

    assert.equal(resolveNftActionKind("sell", cancelSaleTx), "cancel_sale");
    assert.equal(resolveNftActionKind("sell", sellTx), "sell");
    assert.equal(resolveNftActionKind("approve", cancelSaleTx), "revoke_approval");
    assert.equal(resolveNftActionKind("approve", approveTx), "approve");

    const cancelLabels = getNftActionLabels("sell", cancelSaleTx);
    assert.equal(cancelLabels.summaryWaitingTitle, "Cancelling sale");
    assert.equal(cancelLabels.summarySuccessTitle, "Sale cancelled");
    assert.equal(cancelLabels.summaryErrorTitle, "Could not cancel sale");
    assert.equal(cancelLabels.stepWaitingTitle, "Cancel NFT sale");
    assert.equal(cancelLabels.stepSuccessTitle, "NFT sale cancelled");
    assert.equal(cancelLabels.stepErrorTitle, "Failed to cancel NFT sale");
    assert.equal(cancelLabels.txBuiltLine, "Cancel sale transaction built");
    assert.equal(cancelLabels.completedPrefix, "Successfully cancelled sale for");

    const allCancelCopy = Object.values(cancelLabels).join(" ");
    assert.doesNotMatch(allCancelCopy, /sell transaction|approve/i);

    const revokeLabels = getNftActionLabels("approve", cancelSaleTx);
    assert.equal(revokeLabels.summaryWaitingTitle, "Revoking approval");
    assert.equal(revokeLabels.summarySuccessTitle, "Approval revoked");
    assert.equal(revokeLabels.summaryErrorTitle, "Could not revoke approval");
    assert.equal(revokeLabels.stepWaitingTitle, "Revoke NFT approval");
    assert.equal(revokeLabels.stepSuccessTitle, "NFT approval revoked");
    assert.equal(revokeLabels.stepErrorTitle, "Failed to revoke NFT approval");
    assert.equal(revokeLabels.txBuiltLine, "Revoke approval transaction built");
    assert.equal(
      revokeLabels.completedPrefix,
      "Successfully revoked approval for"
    );

    const allRevokeCopy = Object.values(revokeLabels).join(" ");
    assert.doesNotMatch(allRevokeCopy, /approve completed|approve transaction/i);

    // Keep standard buy/sell/approve/transfer wording intact
    const buyLabels = getNftActionLabels("buy");
    assert.equal(buyLabels.completedPrefix, "Successfully completed buy transaction for");
    assert.equal(buyLabels.stepSuccessTitle, "NFT buy completed");
    assert.equal(buyLabels.txBuiltLine, "NFT buy transaction built");
  });
});
