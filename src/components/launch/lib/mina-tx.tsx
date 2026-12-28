"use client";

import type { ReactNode } from "react";
import {
  getNFTInfo,
  getResult,
  getTransactionStatus,
  sendTransaction,
} from "@/lib/api";
import {
  LOST_OUTCOME_WARNING,
  extractBackendErrorMessage,
} from "@/lib/api-errors";
import { explorerAccountUrl, explorerTransactionUrl } from "@/lib/chain";
import { log } from "@/lib/log";
import { sleep } from "@/lib/sleep";
import type { TokenAction } from "@/lib/token";
import {
  type GroupId,
  type UpdateTimelineItemFunction,
  messages,
} from "./messages";

const PROVE_WAIT_MS = 15 * 60 * 1000;
const SEND_RETRY_WINDOW_MS = 30 * 60 * 1000;
const TX_INCLUSION_TIMEOUT_MS = 60 * 60 * 1000;

export type ProveWaitOutcome =
  | { status: "applied" }
  | { status: "failed"; error: string }
  | { status: "still_waiting"; jobId: string }
  | { status: "unknown_outcome"; error: string };

export function renderUnknownOutcomeNotice(params: {
  message: string;
  senderAddress?: string;
  txHash?: string;
}): ReactNode {
  const { message, senderAddress, txHash } = params;
  return (
    <span>
      {message}
      {txHash ? (
        <>
          {" "}
          <a
            href={`${explorerTransactionUrl()}${encodeURIComponent(txHash)}`}
            className="text-accent underline hover:opacity-80 dark:text-accent-light"
            target="_blank"
            rel="noopener noreferrer"
          >
            View transaction on Minascan
          </a>
        </>
      ) : null}
      {senderAddress ? (
        <>
          {" "}
          <a
            href={`${explorerAccountUrl()}${encodeURIComponent(senderAddress)}`}
            className="text-accent underline hover:opacity-80 dark:text-accent-light"
            target="_blank"
            rel="noopener noreferrer"
          >
            Check your account on Minascan
          </a>
        </>
      ) : null}
    </span>
  );
}

async function safeGetResult(jobId: string) {
  try {
    return await getResult(jobId);
  } catch {
    return {
      success: false as const,
      error: "Could not reach the server to check proof status.",
      recoveryAction: "retry_same_status" as const,
    };
  }
}

async function safeSendTransaction(transaction: string) {
  try {
    return await sendTransaction(transaction);
  } catch {
    return {
      success: false as const,
      error: "Network error while broadcasting transaction.",
      recoveryAction: "retry_same_proved_tx" as const,
    };
  }
}

async function safeGetTransactionStatus(hash: string) {
  try {
    return await getTransactionStatus(hash);
  } catch {
    return {
      success: false as const,
      error: "Could not reach the server to check transaction status.",
      recoveryAction: "retry_same_status" as const,
    };
  }
}

export async function waitForProveJob(params: {
  jobId: string;
  groupId: string;
  updateTimelineItem: UpdateTimelineItemFunction;
  type: TokenAction | "launch";
  senderAddress?: string;
}): Promise<ProveWaitOutcome> {
  const { jobId, groupId, updateTimelineItem, type, senderAddress } = params;

  const startedAt = Date.now();
  let result = await safeGetResult(jobId);
  let jobStatus =
    result.success && result.results?.jobStatus
      ? result.results.jobStatus
      : "unknown";

  while (
    jobStatus !== "finished" &&
    jobStatus !== "used" &&
    jobStatus !== "failed"
  ) {
    if (Date.now() - startedAt >= PROVE_WAIT_MS) {
      // C6: Do NOT mark failed after 15 minutes; let user check the same jobId again.
      updateTimelineItem({
        groupId,
        update: {
          lineId: "txProved",
          content: (
            <span>
              This takes longer than usual. The transaction may still be sent.
              Job ID: <span className="font-mono">{jobId}</span>.
              {senderAddress ? (
                <>
                  {" "}
                  <a
                    href={`${explorerAccountUrl()}${encodeURIComponent(senderAddress)}`}
                    className="text-accent underline hover:opacity-80 dark:text-accent-light"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Check your account on Minascan
                  </a>
                </>
              ) : null}
            </span>
          ),
          status: "warning",
        },
      });
      return { status: "still_waiting", jobId };
    }
    await sleep(10_000);
    result = await safeGetResult(jobId);
    jobStatus =
      result.success && result.results?.jobStatus
        ? result.results.jobStatus
        : "unknown";
  }

  if (!result.success || !result.results) {
    updateTimelineItem({
      groupId,
      update: {
        lineId: "txProved",
        content: renderUnknownOutcomeNotice({
          message: LOST_OUTCOME_WARNING,
          senderAddress,
        }),
        status: "warning",
      },
    });
    log.error("prove_job_result_missing", { message: LOST_OUTCOME_WARNING });
    return { status: "unknown_outcome", error: LOST_OUTCOME_WARNING };
  }

  const jobItems = result.results.results ?? [];

  if (jobStatus === "failed") {
    const itemsWithHash = jobItems.filter((item) => Boolean(item?.hash));
    if (itemsWithHash.length === 0) {
      const errorMsg = extractBackendErrorMessage(
        result.results.error ?? jobItems[0]?.error,
        "Transaction proof job failed on the prover."
      );
      updateTimelineItem({
        groupId,
        update: {
          lineId: "txProved",
          content: errorMsg,
          status: "error",
        },
      });
      log.error("prove_job_failed", { message: errorMsg });
      return { status: "failed", error: errorMsg };
    }

    // D1: A hash already exists on a "failed" job -> it may have been broadcast; check on-chain
    if (itemsWithHash.length === 1 && itemsWithHash[0]?.hash) {
      return waitForMinaTx({
        hash: itemsWithHash[0].hash,
        groupId,
        lineId: "",
        updateTimelineItem,
        type,
        senderAddress,
      });
    }

    updateTimelineItem({
      groupId,
      update: {
        lineId: "txProved",
        content: renderUnknownOutcomeNotice({
          message: LOST_OUTCOME_WARNING,
          senderAddress,
          txHash: itemsWithHash[0]?.hash,
        }),
        status: "warning",
      },
    });
    log.error("prove_job_failed_after_broadcast", {
      message: LOST_OUTCOME_WARNING,
    });
    return { status: "unknown_outcome", error: LOST_OUTCOME_WARNING };
  }

  // jobStatus is "finished" or "used": missing payload/hash is ambiguous, never a safe fresh retry
  const hasAnyValidItem = jobItems.some(
    (item) => item?.tx !== undefined || item?.hash !== undefined
  );
  if (!hasAnyValidItem) {
    const notice =
      "The proof job finished without returning a transaction hash. The transaction may still go through. Please check your account before starting a new transaction.";
    updateTimelineItem({
      groupId,
      update: {
        lineId: "txProved",
        content: renderUnknownOutcomeNotice({
          message: notice,
          senderAddress,
        }),
        status: "warning",
      },
    });
    log.error("prove_job_missing_payload", { message: notice });
    return { status: "unknown_outcome", error: notice };
  }

  // Plain text job ID without retired third-party explorer link
  updateTimelineItem({
    groupId,
    update: {
      lineId: "txProved",
      content: "Transaction is proved",
      status: "success",
    },
  });

  const includedPromises: Promise<ProveWaitOutcome>[] = [];

  for (let i = 0; i < jobItems.length; i += 1) {
    const txResult = jobItems[i];
    if (!txResult) continue;
    const transaction = txResult.tx;
    const hash = txResult.hash;
    const lineSuffix = jobItems.length > 1 ? ` ${i + 1}` : "";

    if (hash) {
      includedPromises.push(
        waitForMinaTx({
          hash,
          groupId,
          lineId: lineSuffix,
          updateTimelineItem,
          type,
          senderAddress,
        })
      );
    } else {
      updateTimelineItem({
        groupId,
        update: {
          ...messages.txSent,
          lineId: `txSent${lineSuffix}`,
        },
      });

      if (!transaction) {
        const notice =
          "Prover finished without returning a transaction payload or hash. Please check your account before starting a new transaction.";
        updateTimelineItem({
          groupId,
          update: {
            lineId: `txSent${lineSuffix}`,
            content: renderUnknownOutcomeNotice({
              message: notice,
              senderAddress,
            }),
            status: "warning",
          },
        });
        return { status: "unknown_outcome", error: notice };
      }

      const sendStart = Date.now();
      let sendResult = await safeSendTransaction(transaction);
      let attempt = 1;

      // D1: Only repeat sendTransaction with the exact same proved transaction on transient errors
      while (
        !sendResult.success &&
        sendResult.recoveryAction === "retry_same_proved_tx" &&
        Date.now() - sendStart < SEND_RETRY_WINDOW_MS &&
        attempt < 10
      ) {
        attempt += 1;
        updateTimelineItem({
          groupId,
          update: {
            lineId: `txSent${lineSuffix}`,
            content: `${sendResult.error} Retrying the same proved transaction (attempt ${attempt})...`,
            status: "waiting",
          },
        });
        await sleep(5000 * Math.min(attempt, 6));
        sendResult = await safeSendTransaction(transaction);
      }

      if (!sendResult.success) {
        // D1: After user signing and proving (with sendTransaction: true), NEVER return
        // status: "failed" on sendTransaction errors (e.g. HTTP 400 Invalid_nonce on retry
        // after an earlier attempt already reached Mina), because that would unlock a fresh
        // transaction with a new nonce. Always treat as unknown_outcome with Minascan link.
        const isLostOutcome =
          sendResult.recoveryAction === "retry_same_proved_tx" ||
          sendResult.recoveryAction === "warn_unknown_outcome";
        const contentText = isLostOutcome
          ? LOST_OUTCOME_WARNING
          : `${sendResult.error} ${LOST_OUTCOME_WARNING}`;
        updateTimelineItem({
          groupId,
          update: {
            lineId: `txSent${lineSuffix}`,
            content: renderUnknownOutcomeNotice({
              message: contentText,
              senderAddress,
            }),
            status: "warning",
          },
        });
        log.error("send_tx_unknown_outcome", { message: contentText });
        return { status: "unknown_outcome", error: contentText };
      }

      const sentHash = sendResult.reply.hash;
      if (!sentHash) {
        const backendMsg = extractBackendErrorMessage(
          sendResult.reply.error,
          "Transaction broadcast did not return a hash."
        );
        const combined = `${backendMsg} ${LOST_OUTCOME_WARNING}`;
        updateTimelineItem({
          groupId,
          update: {
            lineId: `txSent${lineSuffix}`,
            content: renderUnknownOutcomeNotice({
              message: combined,
              senderAddress,
            }),
            status: "warning",
          },
        });
        log.error("send_tx_missing_hash", { message: backendMsg });
        return { status: "unknown_outcome", error: combined };
      }

      includedPromises.push(
        waitForMinaTx({
          hash: sentHash,
          groupId,
          lineId: lineSuffix,
          updateTimelineItem,
          type,
          senderAddress,
        })
      );
    }
  }

  for (const promise of includedPromises) {
    const outcome = await promise;
    if (outcome.status !== "applied") {
      return outcome;
    }
  }

  return { status: "applied" };
}

export async function waitForMinaTx(params: {
  hash: string;
  groupId: string;
  lineId: string;
  updateTimelineItem: UpdateTimelineItemFunction;
  type: TokenAction | "launch";
  senderAddress?: string;
}): Promise<ProveWaitOutcome> {
  const { hash, groupId, lineId, updateTimelineItem, senderAddress } = params;
  const encodedHash = encodeURIComponent(hash);

  const txSentMsg = (
    <>
      Transaction{lineId} is{" "}
      <a
        href={`${explorerTransactionUrl()}${encodedHash}`}
        className="text-accent hover:underline dark:text-accent-light"
        target="_blank"
        rel="noopener noreferrer"
      >
        sent
      </a>{" "}
      (<span className="font-mono text-xs">{hash.slice(0, 14)}…</span>)
    </>
  );

  updateTimelineItem({
    groupId,
    update: {
      lineId: `txSent${lineId}`,
      content: txSentMsg,
      status: "success",
    },
  });

  updateTimelineItem({
    groupId,
    update: {
      ...messages.txIncluded,
      lineId: `txIncluded${lineId}`,
    },
  });

  let delay = 10_000;
  const start = Date.now();

  while (Date.now() - start < TX_INCLUSION_TIMEOUT_MS) {
    const statusRes = await safeGetTransactionStatus(hash);
    if (statusRes.success) {
      const txState = statusRes.status.status;
      if (txState === "applied") {
        const successSentMsg = (
          <>
            Transaction{lineId} is{" "}
            <a
              href={`${explorerTransactionUrl()}${encodedHash}`}
              className="text-accent hover:underline dark:text-accent-light"
              target="_blank"
              rel="noopener noreferrer"
            >
              included
            </a>{" "}
            in the block
          </>
        );
        updateTimelineItem({
          groupId,
          update: {
            lineId: `txIncluded${lineId}`,
            content: successSentMsg,
            status: "success",
          },
        });
        updateTimelineItem({
          groupId,
          update: {
            lineId: "minted",
            content: "Transaction confirmed on Mina.",
            status: "success",
          },
        });
        return { status: "applied" };
      }

      // C6: Stop immediately when transaction fails on-chain
      if (txState === "failed") {
        const failReason = statusRes.status.error
          ? `Transaction${lineId} failed: ${statusRes.status.error}`
          : `Transaction${lineId} failed on Mina.`;
        updateTimelineItem({
          groupId,
          update: {
            lineId: `txIncluded${lineId}`,
            content: failReason,
            status: "error",
          },
        });
        log.error("mina_tx_failed", { message: failReason });
        return { status: "failed", error: failReason };
      }

      // "pending" or "unknown": treat both as waiting within the 60-minute window
      if (statusRes.status.error) {
        delay = Math.min(30_000, delay + 5000);
      }
    }
    await sleep(delay);
  }

  // Timed out after 60 minutes without "applied" or "failed"
  const timeoutMsg = `Transaction${lineId} is still pending after 60 minutes. Check your account on the Mina explorer before trying again.`;
  updateTimelineItem({
    groupId,
    update: {
      lineId: `txIncluded${lineId}`,
      content: renderUnknownOutcomeNotice({
        message: timeoutMsg,
        senderAddress,
        txHash: hash,
      }),
      status: "warning",
    },
  });
  return { status: "unknown_outcome", error: timeoutMsg };
}

export async function waitForContractVerification(params: {
  collectionAddress: string;
  nftAddress?: string;
  groupId: GroupId;
  updateTimelineItem: UpdateTimelineItemFunction;
}): Promise<boolean> {
  const { groupId, updateTimelineItem, collectionAddress, nftAddress } = params;

  let verified = false;
  for (let count = 0; count < 60; count += 1) {
    try {
      const info = await getNFTInfo({
        collectionAddress,
        nftAddress,
      });
      if (info.success) {
        verified = true;
        break;
      }
    } catch {
      // Transient transport error; keep polling
    }
    await sleep(10_000);
  }

  if (!verified) {
    updateTimelineItem({
      groupId,
      update: {
        lineId: messages.contractStateVerified.lineId,
        content:
          "Transaction succeeded, but contract indexing is still catching up.",
        status: "warning",
      },
    });
    return true;
  }

  const targetAddr = nftAddress ?? collectionAddress;
  const tokenStateVerifiedMsg = (
    <>
      <a
        href={`${explorerAccountUrl()}${encodeURIComponent(targetAddr)}`}
        className="text-accent hover:underline dark:text-accent-light"
        target="_blank"
        rel="noopener noreferrer"
      >
        Contract
      </a>{" "}
      state is verified
    </>
  );
  updateTimelineItem({
    groupId,
    update: {
      lineId: messages.contractStateVerified.lineId,
      content: tokenStateVerifiedMsg,
      status: "success",
    },
  });

  return true;
}
