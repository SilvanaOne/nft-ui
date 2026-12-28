export type ApiCallKind = "read" | "build" | "prove" | "send" | "status";

export type ApiRecoveryAction =
  | "retry_call"
  | "retry_same_signed_tx"
  | "retry_same_proved_tx"
  | "retry_same_status"
  | "warn_unknown_outcome"
  | "reconfirm_price"
  | "final_refusal";

export type TxLifecycleStatus =
  | "pending"
  | "applied"
  | "failed"
  | "unknown"
  | "replaced";

export interface UpdatedOfferPrice {
  raw: string;
  value: number;
}

export interface ApiFailureClassification {
  action: ApiRecoveryAction;
  message: string;
  updatedPrice?: UpdatedOfferPrice;
}

export const LOST_OUTCOME_WARNING =
  "The response was lost, and the transaction may still go through. Please check your account before starting a new transaction.";

const PRICE_CHANGED_RE =
  /The price of the offer has changed to ([0-9]+(?:\.[0-9]+)?) MINA/i;

export function extractUpdatedOfferPrice(
  message: string | undefined
): UpdatedOfferPrice | null {
  if (!message) return null;
  const match = PRICE_CHANGED_RE.exec(message);
  if (!match?.[1]) return null;
  const raw = match[1];
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) return null;
  return { raw, value };
}

function cleanErrorString(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^<!doctype\s+html|^<html[\s>]/i.test(trimmed)) {
    return "The server returned an unexpected error response. Please try again shortly.";
  }
  return trimmed;
}

export function extractBackendErrorMessage(
  error: unknown,
  fallback = "Request failed. Please try again later."
): string {
  if (typeof error === "string") {
    return cleanErrorString(error) ?? fallback;
  }
  if (error instanceof Error) {
    return cleanErrorString(error.message) ?? fallback;
  }
  if (error && typeof error === "object") {
    const obj = error as Record<string, unknown>;
    if (typeof obj.error === "string") {
      const cleaned = cleanErrorString(obj.error);
      if (cleaned) return cleaned;
    }
    if (typeof obj.message === "string") {
      const cleaned = cleanErrorString(obj.message);
      if (cleaned) return cleaned;
    }
    if (obj.error && typeof obj.error === "object") {
      return extractBackendErrorMessage(obj.error, fallback);
    }
  }
  return fallback;
}

export function classifyApiFailure(params: {
  callKind: ApiCallKind;
  hasResponse: boolean;
  responseStatus?: number;
  rateLimitedLocally?: boolean;
  message?: string;
  hasJobOrTxId?: boolean;
  alreadyRetriedSamePayload?: boolean;
}): ApiFailureClassification {
  const {
    callKind,
    hasResponse,
    responseStatus,
    rateLimitedLocally = false,
    hasJobOrTxId = false,
    alreadyRetriedSamePayload = false,
  } = params;
  const message =
    params.message?.trim() || "The server did not complete the request.";

  // Site-own rate limit rejected before any call left the site -> safe to repeat
  if (rateLimitedLocally) {
    switch (callKind) {
      case "read":
      case "build":
        return { action: "retry_call", message };
      case "prove":
        return { action: "retry_same_signed_tx", message };
      case "send":
        return { action: "retry_same_proved_tx", message };
      case "status":
        return { action: "retry_same_status", message };
    }
  }

  // Price changed refusal on nft:buy build -> ask user to confirm exact unrounded price
  if (callKind === "build") {
    const updatedPrice = extractUpdatedOfferPrice(message);
    if (updatedPrice) {
      return {
        action: "reconfirm_price",
        message,
        updatedPrice,
      };
    }
  }

  const isTransientGateway =
    !hasResponse ||
    responseStatus === 408 ||
    responseStatus === 502 ||
    responseStatus === 503 ||
    responseStatus === 504 ||
    (typeof responseStatus === "number" &&
      responseStatus >= 520 &&
      responseStatus <= 524);

  // For signed/proved submission calls, any 5xx or backend 429 can mean the upstream
  // accepted or timed out mid-flight, so never classify as a clean refusal that unlocks a new nonce.
  const isAmbiguousSubmissionError =
    (callKind === "prove" || callKind === "send") &&
    (isTransientGateway ||
      responseStatus === 429 ||
      (typeof responseStatus === "number" &&
        responseStatus >= 500 &&
        responseStatus < 600));

  if (isAmbiguousSubmissionError) {
    if (alreadyRetriedSamePayload && !hasJobOrTxId) {
      return {
        action: "warn_unknown_outcome",
        message: LOST_OUTCOME_WARNING,
      };
    }
    return {
      action:
        callKind === "prove" ? "retry_same_signed_tx" : "retry_same_proved_tx",
      message,
    };
  }

  if (isTransientGateway) {
    switch (callKind) {
      case "read":
      case "build":
        return { action: "retry_call", message };
      case "status":
        return { action: "retry_same_status", message };
    }
  }

  // Backend 429 is safe to retry automatically on read/build/status
  if (responseStatus === 429) {
    if (callKind === "read" || callKind === "build") {
      return { action: "retry_call", message };
    }
    if (callKind === "status") {
      return { action: "retry_same_status", message };
    }
  }

  // Every other refusal from the backend is final by default
  return { action: "final_refusal", message };
}

export function canStartNewTransaction(params: {
  signedByUser: boolean;
  status?: TxLifecycleStatus;
}): boolean {
  if (!params.signedByUser) return true;
  return params.status === "failed";
}

export function formatAuroError(error: unknown): string {
  const code =
    error && typeof error === "object" && "code" in error
      ? Number((error as { code?: unknown }).code)
      : undefined;
  const rawMessage =
    error && typeof error === "object" && "message" in error
      ? String((error as { message?: unknown }).message ?? "")
      : typeof error === "string"
        ? error
        : "";

  if (code === 1002 || /user\s+reject|cancel/i.test(rawMessage)) {
    return "You cancelled signing the transaction in Auro Wallet.";
  }
  if (code === 1001) {
    return "Please unlock and connect Auro Wallet, then try again.";
  }
  if (code === 20003 || code === 21001) {
    return "Auro could not read this transaction. If your version is older than 2.5.2 (extension) or 2.3.2 (mobile), update it.";
  }
  if (rawMessage.trim().length > 0) {
    return rawMessage.trim();
  }
  return "Auro Wallet could not sign the transaction.";
}
