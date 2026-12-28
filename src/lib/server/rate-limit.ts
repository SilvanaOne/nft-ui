import "server-only";

import { log as logtail } from "@logtail/next";
import Redis from "ioredis";
import { headers } from "next/headers";
import { RateLimiterMemory, RateLimiterRedis } from "rate-limiter-flexible";
import { extractIpLimitKeys } from "@/lib/validation";
import { isBetterStackConfigured } from "./http-body";

export type RateLimitBucket =
  | "ai:generate"
  | "ipfs:upload"
  | "api:prove"
  | "api:build"
  | "api:send"
  | "log:write"
  | "api:status"
  | "api:read";

export interface RateLimitResult {
  allowed: boolean;
  rateLimitedLocally: boolean;
  retryAfterSeconds?: number;
  reason?: "limit" | "global_limit" | "unavailable";
}

interface WindowSpec {
  suffix: string;
  points: number;
  duration: number;
}

interface BucketConfig {
  windows: readonly WindowSpec[];
  global?: { key: string; points: number; duration: number };
  failClosed: boolean;
}

const BUCKET_CONFIGS: Record<RateLimitBucket, BucketConfig> = {
  "ai:generate": {
    windows: [
      { suffix: "min", points: 2, duration: 60 },
      { suffix: "day", points: 5, duration: 86_400 },
    ],
    global: { key: "ai:global", points: 100, duration: 86_400 },
    failClosed: true,
  },
  "ipfs:upload": {
    windows: [
      { suffix: "hr", points: 15, duration: 3600 },
      { suffix: "day", points: 50, duration: 86_400 },
    ],
    global: { key: "ipfs:global", points: 500, duration: 86_400 },
    failClosed: true,
  },
  "api:prove": {
    windows: [
      { suffix: "min", points: 5, duration: 60 },
      { suffix: "hr", points: 20, duration: 3600 },
      { suffix: "day", points: 30, duration: 86_400 },
    ],
    global: { key: "prove:global", points: 500, duration: 86_400 },
    failClosed: true,
  },
  "api:build": {
    windows: [
      { suffix: "min", points: 10, duration: 60 },
      { suffix: "hr", points: 60, duration: 3600 },
    ],
    failClosed: true,
  },
  "api:send": {
    windows: [
      { suffix: "min", points: 10, duration: 60 },
      { suffix: "hr", points: 60, duration: 3600 },
    ],
    failClosed: true,
  },
  "log:write": {
    windows: [
      { suffix: "min", points: 10, duration: 60 },
      { suffix: "day", points: 100, duration: 86_400 },
    ],
    global: { key: "log:global", points: 5000, duration: 86_400 },
    failClosed: true,
  },
  "api:status": {
    windows: [{ suffix: "min", points: 120, duration: 60 }],
    failClosed: false,
  },
  "api:read": {
    windows: [{ suffix: "min", points: 120, duration: 60 }],
    failClosed: false,
  },
};

const REDIS_CONNECT_TIMEOUT_MS = 2000;
const serverLog = logtail.with({ service: "rate-limit" });

let redisClient: Redis | null | undefined;
let redisConnectPromise: Promise<boolean> | null = null;
const redisLimiters = new Map<string, RateLimiterRedis>();
const memoryFallbacks = new Map<string, RateLimiterMemory>();

function getRedisClient(): Redis | null {
  if (redisClient !== undefined) return redisClient;
  const kvUrl = process.env.RATE_LIMIT_KV_URL?.trim();
  if (!kvUrl) {
    redisClient = null;
    return null;
  }
  const client = new Redis(kvUrl, {
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    connectTimeout: REDIS_CONNECT_TIMEOUT_MS,
    commandTimeout: REDIS_CONNECT_TIMEOUT_MS,
    lazyConnect: true,
    retryStrategy: (times) => Math.min(times * 200, 2000),
  });
  client.on("error", () => {
    // Handled per-call via fail-closed or memory fallback
  });
  redisClient = client;
  return client;
}

async function ensureRedisReady(client: Redis): Promise<boolean> {
  if (client.status === "ready") return true;
  if (redisConnectPromise) return redisConnectPromise;

  const waitPromise = new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (ready: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      client.off("ready", onReady);
      client.off("error", onError);
      client.off("close", onError);
      resolve(ready);
    };
    const onReady = () => finish(true);
    const onError = () => finish(false);
    const timer = setTimeout(() => finish(client.status === "ready"), REDIS_CONNECT_TIMEOUT_MS);

    client.once("ready", onReady);
    client.once("error", onError);
    client.once("close", onError);

    if (client.status === "wait") {
      client.connect().catch(() => finish(false));
    }
  });

  redisConnectPromise = waitPromise;
  const ready = await waitPromise;
  redisConnectPromise = null;
  return ready;
}

function getMemoryFallback(
  prefix: string,
  points: number,
  duration: number
): RateLimiterMemory {
  const cacheKey = `${prefix}:${points}:${duration}`;
  const existing = memoryFallbacks.get(cacheKey);
  if (existing) return existing;
  const created = new RateLimiterMemory({
    keyPrefix: `mem:${prefix}`,
    points,
    duration,
  });
  memoryFallbacks.set(cacheKey, created);
  return created;
}

function getRedisLimiter(params: {
  client: Redis;
  prefix: string;
  points: number;
  duration: number;
  failClosed: boolean;
}): RateLimiterRedis {
  const { client, prefix, points, duration, failClosed } = params;
  const cacheKey = `${prefix}:${points}:${duration}:${failClosed ? "fc" : "mem"}`;
  const existing = redisLimiters.get(cacheKey);
  if (existing) return existing;
  const created = new RateLimiterRedis({
    storeClient: client,
    keyPrefix: `rl:${prefix}`,
    points,
    duration,
    ...(failClosed
      ? {}
      : { insuranceLimiter: getMemoryFallback(prefix, points, duration) }),
  });
  redisLimiters.set(cacheKey, created);
  return created;
}

function isRateLimitRejection(
  err: unknown
): err is { msBeforeNext: number; remainingPoints: number } {
  return (
    Boolean(err) &&
    typeof err === "object" &&
    "msBeforeNext" in (err as Record<string, unknown>) &&
    typeof (err as { msBeforeNext?: unknown }).msBeforeNext === "number"
  );
}

async function alertGlobalLimitOnce(
  client: Redis,
  globalKey: string
): Promise<void> {
  if (!isBetterStackConfigured()) return;
  try {
    const utcDay = new Date().toISOString().slice(0, 10);
    const alertKey = `rate-alert:${globalKey}:${utcDay}`;
    const setResult = await client.set(alertKey, "1", "EX", 86_400, "NX");
    if (setResult === "OK") {
      serverLog.error("Global site-wide rate limit reached", {
        globalKey,
        utcDay,
      });
      await serverLog.flush();
    }
  } catch {
    // Do not mask the rate-limit decision
  }
}

async function consumeLimiter(
  limiter: RateLimiterRedis | RateLimiterMemory,
  key: string,
  points: number
): Promise<
  | { ok: true }
  | { ok: false; kind: "limit"; retryAfterSeconds: number }
  | { ok: false; kind: "error" }
> {
  try {
    await limiter.consume(key, points);
    return { ok: true };
  } catch (err: unknown) {
    if (isRateLimitRejection(err)) {
      return {
        ok: false,
        kind: "limit",
        retryAfterSeconds: Math.max(1, Math.ceil(err.msBeforeNext / 1000)),
      };
    }
    return { ok: false, kind: "error" };
  }
}

export async function getTrustedClientIpKeys(): Promise<{
  primaryKey: string;
  ipv6SiteKey: string | null;
}> {
  try {
    const reqHeaders = await headers();
    // Only trust x-real-ip set by the edge proxy from the TCP peer address; never read x-forwarded-for.
    const realIp = reqHeaders.get("x-real-ip");
    return extractIpLimitKeys(realIp);
  } catch {
    return { primaryKey: "ip:unknown", ipv6SiteKey: null };
  }
}

export async function checkRateLimit(
  bucket: RateLimitBucket,
  cost = 1
): Promise<RateLimitResult> {
  const pointsToConsume = Math.max(1, Math.min(50, Math.floor(cost)));
  const config = BUCKET_CONFIGS[bucket];
  const { primaryKey, ipv6SiteKey } = await getTrustedClientIpKeys();
  const client = getRedisClient();

  const runMemoryFallbackOnly = async (): Promise<RateLimitResult> => {
    for (const win of config.windows) {
      const memPrimary = getMemoryFallback(
        `${bucket}:${win.suffix}`,
        win.points,
        win.duration
      );
      const resPrimary = await consumeLimiter(
        memPrimary,
        primaryKey,
        pointsToConsume
      );
      if (!resPrimary.ok) {
        return {
          allowed: false,
          rateLimitedLocally: true,
          retryAfterSeconds:
            resPrimary.kind === "limit" ? resPrimary.retryAfterSeconds : 60,
          reason: "limit",
        };
      }
      if (ipv6SiteKey) {
        const memSite = getMemoryFallback(
          `${bucket}:v6_48:${win.suffix}`,
          win.points * 3,
          win.duration
        );
        const resSite = await consumeLimiter(
          memSite,
          ipv6SiteKey,
          pointsToConsume
        );
        if (!resSite.ok) {
          return {
            allowed: false,
            rateLimitedLocally: true,
            retryAfterSeconds:
              resSite.kind === "limit" ? resSite.retryAfterSeconds : 60,
            reason: "limit",
          };
        }
      }
    }
    return { allowed: true, rateLimitedLocally: false };
  };

  if (!client) {
    if (config.failClosed) {
      return {
        allowed: false,
        rateLimitedLocally: true,
        reason: "unavailable",
      };
    }
    return runMemoryFallbackOnly();
  }

  const ready = await ensureRedisReady(client);
  if (!ready) {
    if (config.failClosed) {
      return {
        allowed: false,
        rateLimitedLocally: true,
        reason: "unavailable",
      };
    }
    return runMemoryFallbackOnly();
  }

  for (const win of config.windows) {
    const primaryLimiter = getRedisLimiter({
      client,
      prefix: `${bucket}:${win.suffix}`,
      points: win.points,
      duration: win.duration,
      failClosed: config.failClosed,
    });
    const resPrimary = await consumeLimiter(
      primaryLimiter,
      primaryKey,
      pointsToConsume
    );
    if (!resPrimary.ok) {
      if (resPrimary.kind === "limit") {
        return {
          allowed: false,
          rateLimitedLocally: true,
          retryAfterSeconds: resPrimary.retryAfterSeconds,
          reason: "limit",
        };
      }
      return {
        allowed: false,
        rateLimitedLocally: true,
        reason: "unavailable",
      };
    }

    if (ipv6SiteKey) {
      const siteLimiter = getRedisLimiter({
        client,
        prefix: `${bucket}:v6_48:${win.suffix}`,
        points: win.points * 3,
        duration: win.duration,
        failClosed: config.failClosed,
      });
      const resSite = await consumeLimiter(
        siteLimiter,
        ipv6SiteKey,
        pointsToConsume
      );
      if (!resSite.ok) {
        if (resSite.kind === "limit") {
          return {
            allowed: false,
            rateLimitedLocally: true,
            retryAfterSeconds: resSite.retryAfterSeconds,
            reason: "limit",
          };
        }
        return {
          allowed: false,
          rateLimitedLocally: true,
          reason: "unavailable",
        };
      }
    }
  }

  if (config.global) {
    const globalLimiter = getRedisLimiter({
      client,
      prefix: `${bucket}:global`,
      points: config.global.points,
      duration: config.global.duration,
      failClosed: true,
    });
    const resGlobal = await consumeLimiter(
      globalLimiter,
      config.global.key,
      pointsToConsume
    );
    if (!resGlobal.ok) {
      if (resGlobal.kind === "limit") {
        await alertGlobalLimitOnce(client, config.global.key);
        return {
          allowed: false,
          rateLimitedLocally: true,
          retryAfterSeconds: resGlobal.retryAfterSeconds,
          reason: "global_limit",
        };
      }
      return {
        allowed: false,
        rateLimitedLocally: true,
        reason: "unavailable",
      };
    }
  }

  return { allowed: true, rateLimitedLocally: false };
}
