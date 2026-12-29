import { log as logtail } from "@logtail/next";
import { after } from "next/server";
import {
  isBetterStackConfigured,
  readBoundedRequestText,
} from "@/lib/server/http-body";
import { checkRateLimit } from "@/lib/server/rate-limit";
import {
  MAX_CLIENT_LOG_BODY_BYTES,
  sanitizeClientLogEntry,
} from "@/lib/validation";

const clientEventLogger = logtail.with({ service: "web-client" });

export async function POST(request: Request): Promise<Response> {
  // Always return 204 when logging is disabled, payloads are invalid, or rate-limited so pages are never disturbed.
  if (!isBetterStackConfigured()) {
    return new Response(null, { status: 204 });
  }

  const body = await readBoundedRequestText(request, MAX_CLIENT_LOG_BODY_BYTES);
  if (!body.ok) {
    return new Response(null, { status: 204 });
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(body.text);
  } catch {
    return new Response(null, { status: 204 });
  }

  const entry = sanitizeClientLogEntry(parsed);
  if (!entry) {
    return new Response(null, { status: 204 });
  }

  const limit = await checkRateLimit("log:write");
  if (!limit.allowed) {
    return new Response(null, { status: 204 });
  }

  // Never log request headers; write only validated allowlisted fields.
  const fields: Record<string, string> = {};
  if (entry.path) fields.path = entry.path;
  if (entry.chainId) fields.chainId = entry.chainId;
  if (entry.code) fields.code = entry.code;
  if (entry.message) fields.message = entry.message;

  if (entry.level === "error") {
    clientEventLogger.error(entry.event, fields);
  } else {
    clientEventLogger.warn(entry.event, fields);
  }

  after(async () => {
    await clientEventLogger.flush().catch(() => {});
  });

  return new Response(null, { status: 204 });
}
