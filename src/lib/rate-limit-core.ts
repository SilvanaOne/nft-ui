export type RateLimitNetwork = "mainnet" | "devnet";

export type RateLimitReason = "limit" | "global_limit" | "unavailable";

export type RateLimitMessageScope = "default" | "prove" | "ai" | "ipfs";

export interface RateLimiterStateSnapshot {
  remainingPoints: number;
  msBeforeNext: number;
}

export interface PeekableRateLimiter {
  get(key: string): Promise<RateLimiterStateSnapshot | null>;
  consume(key: string, points?: number): Promise<unknown>;
}

export type LimiterOpResult =
  | { ok: true }
  | { ok: false; kind: "limit"; retryAfterSeconds: number }
  | { ok: false; kind: "error" };

export function resolveRateLimitNetwork(
  chain: string | undefined
): RateLimitNetwork {
  if (chain === "mina:mainnet") return "mainnet";
  if (chain === "mina:devnet") return "devnet";
  throw new Error("NEXT_PUBLIC_CHAIN must be mina:mainnet or mina:devnet");
}

export function buildWindowKeyBase(
  network: RateLimitNetwork,
  bucket: string,
  suffix: string,
  ipv6Site = false
): string {
  return ipv6Site
    ? `${network}:${bucket}:v6_48:${suffix}`
    : `${network}:${bucket}:${suffix}`;
}

export function buildRedisKeyPrefix(base: string): string {
  return `rl:${base}`;
}

export function buildMemoryKeyPrefix(base: string): string {
  return `mem:${base}`;
}

export function buildGlobalKeySpec(
  network: RateLimitNetwork,
  bucket: string,
  globalKey: string
): {
  prefixBase: string;
  redisKeyPrefix: string;
  key: string;
} {
  const prefixBase = `${network}:${bucket}:global`;
  return {
    prefixBase,
    redisKeyPrefix: buildRedisKeyPrefix(prefixBase),
    key: `${network}:${globalKey}`,
  };
}

export function buildGlobalAlertKey(
  network: RateLimitNetwork,
  globalKey: string,
  utcDay: string
): string {
  return `rate-alert:${network}:${globalKey}:${utcDay}`;
}

export function formatRateLimitWait(retryAfterSeconds?: number): string {
  if (
    typeof retryAfterSeconds !== "number" ||
    !Number.isFinite(retryAfterSeconds) ||
    retryAfterSeconds <= 0
  ) {
    return "Please wait a moment before trying again.";
  }

  const totalSeconds = Math.max(1, Math.ceil(retryAfterSeconds));
  if (totalSeconds < 60) {
    return totalSeconds === 1
      ? "Try again in about 1 second."
      : `Try again in about ${totalSeconds} seconds.`;
  }

  const roundedMinutes = Math.max(1, Math.round(totalSeconds / 60));
  if (roundedMinutes < 60) {
    return roundedMinutes === 1
      ? "Try again in about 1 minute."
      : `Try again in about ${roundedMinutes} minutes.`;
  }

  const roundedHours = Math.max(1, Math.round(totalSeconds / 3600));
  return roundedHours === 1
    ? "Try again in about 1 hour."
    : `Try again in about ${roundedHours} hours.`;
}

export function formatRateLimitMessage(params: {
  scope?: RateLimitMessageScope;
  reason?: RateLimitReason;
  retryAfterSeconds?: number;
}): string {
  const { scope = "default", reason, retryAfterSeconds } = params;

  if (reason === "unavailable") {
    if (scope === "ai") {
      return "AI image generation is temporarily unavailable. Please try again later.";
    }
    if (scope === "ipfs") {
      return "Image upload service is temporarily unavailable. Please try again later.";
    }
    return "Service rate-limit check is temporarily unavailable. Please try again shortly.";
  }

  const wait = formatRateLimitWait(retryAfterSeconds);
  if (scope === "prove") {
    return reason === "global_limit"
      ? `The site's daily proof limit has been reached. ${wait}`
      : `Proof limit reached. ${wait}`;
  }
  if (scope === "ai") {
    return `AI image generation limit reached. ${wait}`;
  }
  if (scope === "ipfs") {
    return `Too many image uploads. ${wait}`;
  }
  return `Too many requests. ${wait}`;
}

export function isRateLimitRejection(
  err: unknown
): err is { msBeforeNext: number; remainingPoints: number } {
  return (
    Boolean(err) &&
    typeof err === "object" &&
    "msBeforeNext" in (err as Record<string, unknown>) &&
    typeof (err as { msBeforeNext?: unknown }).msBeforeNext === "number"
  );
}

export async function consumeLimiter(
  limiter: PeekableRateLimiter,
  key: string,
  points: number
): Promise<LimiterOpResult> {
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

export async function peekLimiter(
  limiter: PeekableRateLimiter,
  key: string,
  requiredPoints = 1
): Promise<LimiterOpResult> {
  try {
    const res = await limiter.get(key);
    if (res === null) {
      return { ok: true };
    }
    if (res.remainingPoints < requiredPoints && res.msBeforeNext > 0) {
      return {
        ok: false,
        kind: "limit",
        retryAfterSeconds: Math.max(1, Math.ceil(res.msBeforeNext / 1000)),
      };
    }
    return { ok: true };
  } catch {
    return { ok: false, kind: "error" };
  }
}
