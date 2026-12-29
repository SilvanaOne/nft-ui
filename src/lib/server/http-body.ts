import "server-only";

/**
 * Stream-reads a UTF-8 request body up to `maxBytes`, aborting early if the
 * declared `Content-Length` or cumulative received bytes exceed the limit.
 */
export async function readBoundedRequestText(
  request: Request,
  maxBytes: number
): Promise<{ ok: true; text: string } | { ok: false; reason: "too_large" | "empty" | "read_error" }> {
  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader);
    if (!Number.isFinite(declared) || declared < 0 || declared > maxBytes) {
      return { ok: false, reason: "too_large" };
    }
  }

  if (!request.body) {
    try {
      const text = await request.text();
      const bytes = new TextEncoder().encode(text).byteLength;
      if (bytes === 0) return { ok: false, reason: "empty" };
      if (bytes > maxBytes) return { ok: false, reason: "too_large" };
      return { ok: true, text };
    } catch {
      return { ok: false, reason: "read_error" };
    }
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return { ok: false, reason: "too_large" };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, reason: "read_error" };
  }

  if (total === 0) {
    return { ok: false, reason: "empty" };
  }

  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }

  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(combined);
    return { ok: true, text };
  } catch {
    return { ok: false, reason: "read_error" };
  }
}

export function isBetterStackConfigured(): boolean {
  const token =
    process.env.LOGTAIL_SOURCE_TOKEN?.trim() ||
    process.env.BETTER_STACK_SOURCE_TOKEN?.trim();
  const url =
    process.env.BETTER_STACK_INGESTING_URL?.trim() ||
    process.env.LOGTAIL_URL?.trim();
  return Boolean(token && url);
}
