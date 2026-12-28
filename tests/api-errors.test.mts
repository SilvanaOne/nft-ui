import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  LOST_OUTCOME_WARNING,
  SERVER_UNREACHABLE_MESSAGE,
  canStartNewTransaction,
  classifyApiFailure,
  extractBackendErrorMessage,
  extractUpdatedOfferPrice,
  formatAuroError,
  inspectProverJobItem,
} from "../src/lib/api-errors.ts";

describe("api error classification and D1 double-pay prevention", () => {
  it("extracts exact unrounded offer prices including >3 decimal places", () => {
    const parsed = extractUpdatedOfferPrice(
      "The price of the offer has changed to 12.3456789 MINA"
    );
    assert.deepEqual(parsed, {
      raw: "12.3456789",
      value: 12.3456789,
    });
    assert.equal(extractUpdatedOfferPrice("Insufficient balance"), null);
  });

  it("classifies read/build transient failures as retry_call", () => {
    assert.equal(
      classifyApiFailure({
        callKind: "build",
        hasResponse: false,
      }).action,
      "retry_call"
    );
    assert.equal(
      classifyApiFailure({
        callKind: "read",
        hasResponse: true,
        responseStatus: 503,
      }).action,
      "retry_call"
    );
    assert.equal(
      classifyApiFailure({
        callKind: "build",
        hasResponse: true,
        responseStatus: 400,
        message: "The price of the offer has changed to 5.12345 MINA",
      }).action,
      "reconfirm_price"
    );
  });

  it("never builds a new tx after signing on prove/send lost responses (D1)", () => {
    // First lost response on prove -> retry ONLY with the exact same signed transaction
    assert.equal(
      classifyApiFailure({
        callKind: "prove",
        hasResponse: false,
      }).action,
      "retry_same_signed_tx"
    );
    assert.equal(
      classifyApiFailure({
        callKind: "prove",
        hasResponse: true,
        responseStatus: 504,
      }).action,
      "retry_same_signed_tx"
    );
    // Repeated lost response with no jobId and no txHash -> warn unknown outcome
    const unknown = classifyApiFailure({
      callKind: "prove",
      hasResponse: false,
      hasJobOrTxId: false,
      alreadyRetriedSamePayload: true,
    });
    assert.equal(unknown.action, "warn_unknown_outcome");
    assert.equal(unknown.message, LOST_OUTCOME_WARNING);

    // sendTransaction repeats ONLY with the same proved tx
    assert.equal(
      classifyApiFailure({
        callKind: "send",
        hasResponse: true,
        responseStatus: 502,
      }).action,
      "retry_same_proved_tx"
    );

    // status calls repeat status check for the same jobId/hash
    assert.equal(
      classifyApiFailure({
        callKind: "status",
        hasResponse: false,
      }).action,
      "retry_same_status"
    );
  });

  it("treats site-local 429 rejections as safe to repeat for all call types", () => {
    assert.equal(
      classifyApiFailure({
        callKind: "prove",
        hasResponse: false,
        rateLimitedLocally: true,
      }).action,
      "retry_same_signed_tx"
    );
    assert.equal(
      classifyApiFailure({
        callKind: "build",
        hasResponse: false,
        rateLimitedLocally: true,
      }).action,
      "retry_call"
    );
  });

  it("treats domain refusals as final and gates new transactions on pre-sign or failed status", () => {
    assert.equal(
      classifyApiFailure({
        callKind: "build",
        hasResponse: true,
        responseStatus: 400,
        message: "NFT is not listed for sale",
      }).action,
      "final_refusal"
    );
    assert.equal(canStartNewTransaction({ signedByUser: false }), true);
    assert.equal(
      canStartNewTransaction({ signedByUser: true, status: "pending" }),
      false
    );
    assert.equal(
      canStartNewTransaction({ signedByUser: true, status: "unknown" }),
      false
    );
    assert.equal(
      canStartNewTransaction({ signedByUser: true, status: "failed" }),
      true
    );
  });

  it("formats Auro Wallet error codes 1001, 1002, 20003, and 21001", () => {
    assert.match(formatAuroError({ code: 1002 }), /cancelled/i);
    assert.match(formatAuroError({ code: 1001 }), /unlock/i);
    assert.equal(
      formatAuroError({ code: 20003 }),
      "Auro could not read this transaction. If your version is older than 2.5.2 (extension) or 2.3.2 (mobile), update it."
    );
    assert.equal(
      formatAuroError({ code: 21001 }),
      "Auro could not read this transaction. If your version is older than 2.5.2 (extension) or 2.3.2 (mobile), update it."
    );
  });

  it("never classifies 5xx, 408, 429, or 520-524 on prove/send as final_refusal", () => {
    for (const status of [408, 429, 500, 502, 503, 504, 520, 524]) {
      const proveFirst = classifyApiFailure({
        callKind: "prove",
        hasResponse: true,
        responseStatus: status,
      });
      assert.equal(proveFirst.action, "retry_same_signed_tx");

      const proveSecond = classifyApiFailure({
        callKind: "prove",
        hasResponse: true,
        responseStatus: status,
        alreadyRetriedSamePayload: true,
      });
      assert.equal(proveSecond.action, "warn_unknown_outcome");

      const sendFirst = classifyApiFailure({
        callKind: "send",
        hasResponse: true,
        responseStatus: status,
      });
      assert.equal(sendFirst.action, "retry_same_proved_tx");
    }
  });

  it("sanitizes HTML gateway responses, raw network errors (B7), and extracts nested backend error messages", () => {
    assert.equal(
      extractBackendErrorMessage("<!DOCTYPE html><html><body>502 Bad Gateway</body></html>"),
      "The server returned an unexpected error response. Please try again shortly."
    );
    assert.equal(
      extractBackendErrorMessage({ error: { message: "Offer already sold" } }),
      "Offer already sold"
    );
    assert.equal(
      extractBackendErrorMessage("fetch failed"),
      SERVER_UNREACHABLE_MESSAGE
    );
    assert.equal(
      extractBackendErrorMessage(new TypeError("Failed to fetch")),
      SERVER_UNREACHABLE_MESSAGE
    );
    assert.equal(
      extractBackendErrorMessage("Load failed"),
      SERVER_UNREACHABLE_MESSAGE
    );
    assert.equal(
      extractBackendErrorMessage("NetworkError when attempting to fetch resource."),
      SERVER_UNREACHABLE_MESSAGE
    );
    assert.equal(
      extractBackendErrorMessage("Error: fetch failed"),
      SERVER_UNREACHABLE_MESSAGE
    );
    assert.equal(
      extractBackendErrorMessage("TimeoutError: The operation timed out."),
      SERVER_UNREACHABLE_MESSAGE
    );
    assert.equal(
      extractBackendErrorMessage("connect ECONNREFUSED 127.0.0.1:4002"),
      SERVER_UNREACHABLE_MESSAGE
    );
    assert.equal(
      formatAuroError({ message: "Failed to fetch" }),
      SERVER_UNREACHABLE_MESSAGE
    );
  });

  it("identifies network-refused prover job items instead of treating them as sent (A3)", () => {
    const refused = inspectProverJobItem({
      success: false,
      tx: "{}",
      hash: "5JuRefused",
      status: "rejected",
      error: "Invalid_nonce",
    });
    assert.deepEqual(refused, {
      kind: "broadcast_rejected",
      reason: "Invalid_nonce",
      hash: "5JuRefused",
    });

    // Empty item.error string falls back cleanly to jobError
    const emptyItemError = inspectProverJobItem(
      {
        success: false,
        hash: "  5JuRefusedTrim  ",
        error: "   ",
      },
      "Fee_payer_balance_insufficient"
    );
    assert.deepEqual(emptyItemError, {
      kind: "broadcast_rejected",
      reason: "Fee_payer_balance_insufficient",
      hash: "5JuRefusedTrim",
    });

    // Rejected status even without explicit success=false is also treated as refused
    const rejectedByStatus = inspectProverJobItem(
      {
        hash: "5JuRefused2",
        status: "rejected",
      },
      "Fee_payer_account_not_found"
    );
    assert.deepEqual(rejectedByStatus, {
      kind: "broadcast_rejected",
      reason: "Fee_payer_account_not_found",
      hash: "5JuRefused2",
    });

    // Normal broadcast item with success=true and hash is treated as already_broadcast
    const sent = inspectProverJobItem({
      success: true,
      hash: "5JuSentHash",
      status: "pending",
    });
    assert.deepEqual(sent, {
      kind: "already_broadcast",
      hash: "5JuSentHash",
    });

    // D1 double-pay rule still blocks starting a fresh tx on unknown outcome after signing
    assert.equal(
      canStartNewTransaction({ signedByUser: true, status: "unknown" }),
      false
    );
  });
});
