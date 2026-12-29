"use server";

import crypto from "node:crypto";
import { log as logtail } from "@logtail/next";
import { after } from "next/server";
import OpenAI from "openai";
import { getChain } from "./chain";
import { isBetterStackConfigured } from "./server/http-body";
import { checkRateLimit } from "./server/rate-limit";
import { isValidMinaAddress, sanitizeTextInput } from "./validation";

const DEFAULT_OPENAI_IMAGE_MODEL = "gpt-image-2.6-sunburst";
const aiLog = logtail.with({ service: "ai-image" });

export interface GenerateImageResult {
  b64Json?: string;
  mimeType?: "image/webp";
  error?: string;
  rateLimitedLocally?: boolean;
}

export async function generateImage(params: {
  symbol: string;
  name: string;
  description?: string;
  address?: string;
}): Promise<GenerateImageResult> {
  if (!params || typeof params !== "object" || Array.isArray(params)) {
    return { error: "Invalid image generation parameters." };
  }

  const symbol = sanitizeTextInput(params.symbol, 6);
  const name = sanitizeTextInput(params.name, 64);
  const description = sanitizeTextInput(params.description ?? "", 500);

  if (!symbol || symbol.length < 1) {
    return { error: "Symbol must be between 1 and 6 characters." };
  }
  if (!name || name.length < 1) {
    return { error: "Name must be between 1 and 64 characters." };
  }
  if (description === null) {
    return { error: "Description must be at most 500 characters." };
  }

  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
    return { error: "AI image generation is not configured." };
  }

  // Consume shared daily & per-IP AI quota only after cheap input & config validation pass
  const limit = await checkRateLimit("ai:generate");
  if (!limit.allowed) {
    return {
      error:
        limit.reason === "unavailable"
          ? "AI image generation is temporarily unavailable. Please try again later."
          : "AI image generation limit reached. Please wait before trying again.",
      rateLimitedLocally: true,
    };
  }

  const model =
    process.env.OPENAI_IMAGE_MODEL?.trim() || DEFAULT_OPENAI_IMAGE_MODEL;
  const safeAddress = isValidMinaAddress(params.address)
    ? params.address
    : "anon";
  const safetyIdentifier = crypto
    .createHash("sha256")
    .update(`minanft:${safeAddress}`)
    .digest("hex");

  const promptParts = [
    `Create vibrant, distinctive square NFT artwork for "${name}" (symbol: ${symbol}).`,
    description ? `Theme and details: ${description}.` : "",
    "Clean composition, rich lighting, centered focal subject, no text watermarks or borders.",
  ].filter(Boolean);

  const startedAt = performance.now();
  try {
    // Stay strictly under Vercel maxDuration=60 and disable automatic paid retries
    const openai = new OpenAI({ apiKey, timeout: 45_000, maxRetries: 0 });
    const response = await openai.images.generate({
      model,
      prompt: promptParts.join(" "),
      size: "1024x1024",
      output_format: "webp",
      quality: "medium",
      safety_identifier: safetyIdentifier,
    });

    const elapsedMs = Math.round(performance.now() - startedAt);
    const b64Json = response.data?.[0]?.b64_json;

    let chain: string = "unknown";
    try {
      chain = getChain();
    } catch {
      chain = "unknown";
    }

    if (isBetterStackConfigured()) {
      aiLog.info("ai_image_generated", {
        chain,
        model,
        quality: "medium",
        elapsedMs,
        inputTokens: response.usage?.input_tokens ?? 0,
        outputTokens: response.usage?.output_tokens ?? 0,
        totalTokens: response.usage?.total_tokens ?? 0,
      });
      after(async () => {
        await aiLog.flush().catch(() => {});
      });
    }

    if (!b64Json) {
      return {
        error: "Image generation completed without returning image data.",
      };
    }

    return {
      b64Json,
      mimeType: "image/webp",
    };
  } catch (error: unknown) {
    const elapsedMs = Math.round(performance.now() - startedAt);
    const status =
      error && typeof error === "object" && "status" in error
        ? Number((error as { status?: unknown }).status)
        : undefined;
    if (isBetterStackConfigured()) {
      aiLog.error("ai_image_failed", {
        model,
        elapsedMs,
        status: Number.isFinite(status) ? status : 0,
      });
      after(async () => {
        await aiLog.flush().catch(() => {});
      });
    }
    return {
      error:
        status === 400
          ? "Image prompt was rejected. Adjust the name or description and try again."
          : "Could not generate an AI image right now. Please try again later.",
    };
  }
}
