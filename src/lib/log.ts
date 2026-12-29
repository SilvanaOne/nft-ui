"use client";

import { getChainId } from "./chain";

interface ClientLogContext {
  code?: string;
  message?: string;
  [key: string]: unknown;
}

function sendClientLog(
  level: "warn" | "error",
  event: string,
  context?: ClientLogContext
): void {
  if (typeof window === "undefined") return;
  let chainId: "mina:mainnet" | "mina:devnet" | undefined;
  try {
    chainId = getChainId();
  } catch {
    chainId = undefined;
  }

  const messageCandidate =
    typeof context?.message === "string"
      ? context.message
      : typeof context?.error === "string"
        ? context.error
        : context?.error instanceof Error
          ? context.error.message
          : undefined;

  const payload = {
    level,
    event: event.slice(0, 80),
    path: window.location.pathname.slice(0, 200),
    ...(chainId ? { chainId } : {}),
    ...(typeof context?.code === "string"
      ? { code: context.code.slice(0, 64) }
      : {}),
    ...(messageCandidate ? { message: messageCandidate.slice(0, 500) } : {}),
  };

  void fetch("/api/log", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
    keepalive: true,
  }).catch(() => {
    // Best-effort client telemetry must never break the UI
  });
}

export const log = {
  info(_event: string, _context?: ClientLogContext): void {
    // Client info telemetry is intentionally a no-op
  },
  debug(_event: string, _context?: ClientLogContext): void {
    // Client debug telemetry is intentionally a no-op
  },
  warn(event: string, context?: ClientLogContext): void {
    sendClientLog("warn", event, context);
  },
  error(event: string, context?: ClientLogContext): void {
    sendClientLog("error", event, context);
  },
  async flush(): Promise<void> {
    // No buffered client queue
  },
};
