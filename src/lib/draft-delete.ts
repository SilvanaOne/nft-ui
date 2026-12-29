"use client";

import { deleteNft } from "@/lib/api";
import {
  extractBackendErrorMessage,
  formatAuroError,
} from "@/lib/api-errors";
import { getChainId } from "@/lib/chain";
import {
  CMS_READ_SIGNATURE_TTL_MS,
  buildCmsDeleteMessage,
  extractPositiveDraftId,
  serializeCmsDeleteSignature,
} from "@/lib/cms";
import {
  MAX_FIELD_STRING_BYTES,
  isValidMinaAddress,
  validateFieldByteLength,
} from "@/lib/validation";
import { connectWallet, getAuroProvider, getWalletInfo } from "@/lib/wallet";

export type SignAndDeleteDraftResult =
  | {
      status: "deleted";
      account: string;
      deleted?: number;
    }
  | {
      status: "cancelled";
    }
  | {
      status: "account_changed";
      actualAccount: string;
    }
  | {
      status: "error";
      error: string;
    };

export async function signAndDeleteDraft(params: {
  collectionAddress: string;
  id: number;
  nftName?: string;
  expectedAccount?: string;
  isCancelled?: () => boolean;
}): Promise<SignAndDeleteDraftResult> {
  const {
    collectionAddress,
    id,
    nftName,
    expectedAccount,
    isCancelled,
  } = params;

  if (!isValidMinaAddress(collectionAddress)) {
    return { status: "error", error: "Invalid collection address." };
  }
  const validId = extractPositiveDraftId(id);
  if (validId === undefined) {
    return {
      status: "error",
      error: "This draft cannot be deleted because it has no valid ID.",
    };
  }

  try {
    const expectedChain = getChainId();
    let walletInfo = await getWalletInfo();
    if (isCancelled?.()) return { status: "cancelled" };

    if (!walletInfo.address || walletInfo.network !== expectedChain) {
      const connectRes = await connectWallet();
      if (isCancelled?.()) return { status: "cancelled" };
      if (!connectRes.success) {
        return {
          status: "error",
          error:
            connectRes.error ??
            `Switch Auro Wallet to ${expectedChain} to delete the saved draft.`,
        };
      }
      walletInfo = await getWalletInfo();
      if (isCancelled?.()) return { status: "cancelled" };
    }

    if (!walletInfo.address || walletInfo.network !== expectedChain) {
      return {
        status: "error",
        error: `Switch Auro Wallet to ${expectedChain} to delete the saved draft.`,
      };
    }

    const activeAccount = walletInfo.address;
    if (expectedAccount && activeAccount !== expectedAccount) {
      return { status: "account_changed", actualAccount: activeAccount };
    }

    const mina = getAuroProvider();
    if (!mina?.signMessage) {
      return {
        status: "error",
        error: "Auro Wallet is required to sign and delete a saved draft.",
      };
    }

    const expiry = Date.now() + CMS_READ_SIGNATURE_TTL_MS;
    const rawDraftName = nftName?.trim() || undefined;
    const informationalName =
      rawDraftName &&
      validateFieldByteLength(rawDraftName, "name", MAX_FIELD_STRING_BYTES)
        .valid
        ? rawDraftName
        : undefined;

    const message = buildCmsDeleteMessage({
      collectionAddress,
      id: validId,
      ...(informationalName ? { nftName: informationalName } : {}),
      expiry,
    });

    let signed:
      | {
          publicKey?: string;
          signature?: { field?: string; scalar?: string };
          code?: unknown;
          message?: unknown;
        }
      | undefined;
    try {
      signed = await mina.signMessage({ message });
    } catch (err: unknown) {
      if (isCancelled?.()) return { status: "cancelled" };
      const code =
        err && typeof err === "object" && "code" in err
          ? Number((err as { code?: unknown }).code)
          : undefined;
      const rawMsg =
        err && typeof err === "object" && "message" in err
          ? String((err as { message?: unknown }).message ?? "")
          : "";
      return {
        status: "error",
        error:
          code === 1002 || /user\s+reject|cancel/i.test(rawMsg)
            ? "You cancelled signing the draft delete request in Auro Wallet."
            : formatAuroError(err),
      };
    }

    if (isCancelled?.()) return { status: "cancelled" };

    const sigField =
      signed && typeof signed === "object"
        ? signed.signature?.field
        : undefined;
    const sigScalar =
      signed && typeof signed === "object"
        ? signed.signature?.scalar
        : undefined;
    if (
      typeof sigField !== "string" ||
      sigField.trim().length === 0 ||
      typeof sigScalar !== "string" ||
      sigScalar.trim().length === 0
    ) {
      const code =
        signed && typeof signed === "object" && "code" in signed
          ? Number(signed.code)
          : undefined;
      const rawMsg =
        signed && typeof signed === "object" && "message" in signed
          ? String(signed.message ?? "")
          : "";
      return {
        status: "error",
        error:
          code === 1002 || /user\s+reject|cancel/i.test(rawMsg)
            ? "You cancelled signing the draft delete request in Auro Wallet."
            : formatAuroError(
                signed ?? "Incomplete signature returned by Auro Wallet."
              ),
      };
    }

    if (
      signed?.publicKey !== undefined &&
      signed.publicKey !== activeAccount
    ) {
      return {
        status: "error",
        error:
          "Auro Wallet signed with a different account than the connected address. Please try again.",
      };
    }

    const signature = serializeCmsDeleteSignature({
      message,
      expiry,
      publicKey: activeAccount,
      field: sigField,
      scalar: sigScalar,
    });

    const res = await deleteNft({
      collectionAddress,
      id: validId,
      signature,
    });

    if (isCancelled?.()) return { status: "cancelled" };

    if (!res.success) {
      return { status: "error", error: res.error };
    }

    return {
      status: "deleted",
      account: activeAccount,
      ...(res.deleted !== undefined ? { deleted: res.deleted } : {}),
    };
  } catch (error: unknown) {
    if (isCancelled?.()) return { status: "cancelled" };
    return {
      status: "error",
      error: extractBackendErrorMessage(
        error,
        "Could not delete the saved draft right now."
      ),
    };
  }
}
