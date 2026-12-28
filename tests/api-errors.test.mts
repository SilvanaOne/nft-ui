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
  formatRejectedTxMessage,
  inspectProverJobItem,
  isActiveNftActionTab,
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

  it("keeps signed NFT actions guarded across both lost proveTransaction answers until dismissed", () => {
    const baseRecovery = {
      isCompleted: false,
      canRetryFresh: false,
      hasSigned: false,
      isInFlight: false,
      retrySignedPayload: null as unknown | null,
      waitingJob: null as unknown | null,
    };

    // Idle / reset tab after "I checked Minascan — start over" is not active
    assert.equal(isActiveNftActionTab(undefined), false);
    assert.equal(
      isActiveNftActionTab({ isProcessing: false, recovery: baseRecovery }),
      false
    );
    assert.equal(
      isActiveNftActionTab(
        {
          isProcessing: false,
          recovery: { ...baseRecovery, hasSigned: true },
        },
        { includePreSignInFlight: true }
      ),
      false
    );

    // Pre-sign in-flight blocks sibling tabs on the same NFT, but does not trigger beforeunload
    const preSignInFlight = {
      isProcessing: true,
      recovery: { ...baseRecovery, isInFlight: true },
    };
    assert.equal(isActiveNftActionTab(preSignInFlight), false);
    assert.equal(
      isActiveNftActionTab(preSignInFlight, { includePreSignInFlight: true }),
      true
    );

    // Signed and in flight
    const signedInFlight = {
      isProcessing: true,
      recovery: { ...baseRecovery, hasSigned: true, isInFlight: true },
    };
    assert.equal(isActiveNftActionTab(signedInFlight), true);
    assert.equal(
      isActiveNftActionTab(signedInFlight, { includePreSignInFlight: true }),
      true
    );

    // First lost proveTransaction answer (retrySignedPayload present)
    const firstLost = {
      isProcessing: true,
      recovery: {
        ...baseRecovery,
        hasSigned: true,
        isInFlight: false,
        retrySignedPayload: { tx: {}, signedData: "{}", groupId: "tx-0" },
      },
    };
    assert.equal(isActiveNftActionTab(firstLost), true);
    assert.equal(
      isActiveNftActionTab(firstLost, { includePreSignInFlight: true }),
      true
    );

    // Second lost proveTransaction answer: isInFlight=false, retrySignedPayload=null, waitingJob=null, hasSigned=true
    const secondLost = {
      isProcessing: true,
      recovery: {
        ...baseRecovery,
        hasSigned: true,
        isInFlight: false,
        retrySignedPayload: null,
        waitingJob: null,
      },
    };
    assert.equal(isActiveNftActionTab(secondLost), true);
    assert.equal(
      isActiveNftActionTab(secondLost, { includePreSignInFlight: true }),
      true
    );

    // Pre-sign non-in-flight processing state is not active under either option mode
    const preSignIdle = {
      isProcessing: true,
      recovery: baseRecovery,
    };
    assert.equal(isActiveNftActionTab(preSignIdle), false);
    assert.equal(
      isActiveNftActionTab(preSignIdle, { includePreSignInFlight: true }),
      false
    );

    // Waiting job remains active under both option modes
    const waitingJob = {
      isProcessing: true,
      recovery: {
        ...baseRecovery,
        hasSigned: true,
        waitingJob: { jobId: "job1", groupId: "tx-0" },
      },
    };
    assert.equal(isActiveNftActionTab(waitingJob), true);
    assert.equal(
      isActiveNftActionTab(waitingJob, { includePreSignInFlight: true }),
      true
    );

    // Completed and fresh-retryable actions are excluded under both option modes
    const completed = {
      isProcessing: true,
      recovery: { ...baseRecovery, hasSigned: true, isCompleted: true },
    };
    assert.equal(isActiveNftActionTab(completed), false);
    assert.equal(
      isActiveNftActionTab(completed, { includePreSignInFlight: true }),
      false
    );

    const retryFresh = {
      isProcessing: true,
      recovery: { ...baseRecovery, hasSigned: true, canRetryFresh: true },
    };
    assert.equal(isActiveNftActionTab(retryFresh), false);
    assert.equal(
      isActiveNftActionTab(retryFresh, { includePreSignInFlight: true }),
      false
    );
  });

  it("formats network-refused transaction messages without double trailing periods", () => {
    assert.equal(
      formatRejectedTxMessage("Invalid_nonce"),
      "The network refused the transaction: Invalid_nonce."
    );
    assert.equal(
      formatRejectedTxMessage("Invalid_nonce."),
      "The network refused the transaction: Invalid_nonce."
    );
    assert.equal(
      formatRejectedTxMessage("Invalid_nonce..."),
      "The network refused the transaction: Invalid_nonce."
    );
    assert.equal(
      formatRejectedTxMessage("The network refused the transaction."),
      "The network refused the transaction."
    );
    assert.equal(
      formatRejectedTxMessage("The network refused the transaction.", " 2"),
      "The network refused the transaction 2."
    );
    assert.equal(
      formatRejectedTxMessage(SERVER_UNREACHABLE_MESSAGE),
      "The network refused the transaction: The server could not be reached. Please try again."
    );
    assert.equal(
      formatRejectedTxMessage("Transaction rejected!"),
      "The network refused the transaction: Transaction rejected!"
    );
    assert.equal(
      formatRejectedTxMessage("Account missing?"),
      "The network refused the transaction: Account missing?"
    );
    assert.equal(
      formatRejectedTxMessage("Transaction rejected!."),
      "The network refused the transaction: Transaction rejected!"
    );
    assert.equal(
      formatRejectedTxMessage("Error ."),
      "The network refused the transaction: Error."
    );
    assert.equal(
      formatRejectedTxMessage("Error. ."),
      "The network refused the transaction: Error."
    );
    assert.equal(
      formatRejectedTxMessage("Error..  ", " 2"),
      "The network refused the transaction 2: Error."
    );
    assert.equal(
      formatRejectedTxMessage(""),
      "The network refused the transaction."
    );
    assert.equal(
      formatRejectedTxMessage("   ...  "),
      "The network refused the transaction."
    );

    // End-to-end: rejected prover item with no error falls back cleanly without duplicating the prefix
    const fallbackDecision = inspectProverJobItem({
      success: false,
      status: "rejected",
      hash: "5JuNoReason",
    });
    assert.equal(fallbackDecision.kind, "broadcast_rejected");
    if (fallbackDecision.kind === "broadcast_rejected") {
      assert.equal(
        formatRejectedTxMessage(fallbackDecision.reason),
        "The network refused the transaction."
      );
    }
  });
});
