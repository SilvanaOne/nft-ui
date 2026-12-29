import { balance } from "@/lib/api";
import { readBoundedRequestText } from "@/lib/server/http-body";
import { isValidMinaAddress } from "@/lib/validation";

const MAX_REQUEST_BYTES = 512;

export async function POST(request: Request): Promise<Response> {
  const read = await readBoundedRequestText(request, MAX_REQUEST_BYTES);
  if (!read.ok) {
    return Response.json(
      {
        success: false,
        error:
          read.reason === "too_large"
            ? "Request body is too large."
            : "Invalid request body.",
      },
      {
        status: read.reason === "too_large" ? 413 : 400,
        headers: { "Cache-Control": "no-store" },
      }
    );
  }

  let body: unknown;
  try {
    body = JSON.parse(read.text);
  } catch {
    return Response.json(
      { success: false, error: "Invalid JSON payload." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return Response.json(
      { success: false, error: "Invalid payload." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const address = (body as Record<string, unknown>).address;
  if (!isValidMinaAddress(address)) {
    return Response.json(
      { success: false, error: "Invalid Mina address." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const result = await balance(address);
  const status = result.success
    ? 200
    : result.rateLimitedLocally
      ? 429
      : result.error === "Backend API is not configured."
        ? 503
        : 502;

  return Response.json(result, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}
