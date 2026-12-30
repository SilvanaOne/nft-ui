import type { TokenAction, TokenActionTransactionParams } from "./token.ts";

export type NftActionKind =
  | "buy"
  | "sell"
  | "cancel_sale"
  | "approve"
  | "revoke_approval"
  | "transfer"
  | "mint";

export interface NftActionLabels {
  kind: NftActionKind;
  shortName: string;
  memoVerb: string;
  summaryWaitingTitle: string;
  summarySuccessTitle: string;
  summaryErrorTitle: string;
  stepWaitingTitle: string;
  stepSuccessTitle: string;
  stepErrorTitle: string;
  txBuiltLine: string;
  resubmittingLine: string;
  submittedPrefix: string;
  completedPrefix: string;
}

export function resolveNftActionKind(
  tab: TokenAction,
  tx?: TokenActionTransactionParams
): NftActionKind {
  if (tx?.txType === "nft:approve") {
    const approvedTo = tx.nftApproveParams?.to?.trim();
    if (approvedTo) {
      return "approve";
    }
    return tab === "sell" ? "cancel_sale" : "revoke_approval";
  }
  if (tx?.txType === "nft:sell") return "sell";
  if (tx?.txType === "nft:buy") return "buy";
  if (tx?.txType === "nft:transfer") return "transfer";
  return tab;
}

export function getNftActionLabels(
  tab: TokenAction,
  tx?: TokenActionTransactionParams
): NftActionLabels {
  const kind = resolveNftActionKind(tab, tx);

  if (kind === "cancel_sale") {
    return {
      kind,
      shortName: "cancel sale",
      memoVerb: "cancel sale",
      summaryWaitingTitle: "Cancelling sale",
      summarySuccessTitle: "Sale cancelled",
      summaryErrorTitle: "Could not cancel sale",
      stepWaitingTitle: "Cancel NFT sale",
      stepSuccessTitle: "NFT sale cancelled",
      stepErrorTitle: "Failed to cancel NFT sale",
      txBuiltLine: "Cancel sale transaction built",
      resubmittingLine: "Resubmitting cancel sale transaction...",
      submittedPrefix: "Submitted cancel sale transaction for",
      completedPrefix: "Successfully cancelled sale for",
    };
  }

  if (kind === "revoke_approval") {
    return {
      kind,
      shortName: "revoke approval",
      memoVerb: "revoke approval",
      summaryWaitingTitle: "Revoking approval",
      summarySuccessTitle: "Approval revoked",
      summaryErrorTitle: "Could not revoke approval",
      stepWaitingTitle: "Revoke NFT approval",
      stepSuccessTitle: "NFT approval revoked",
      stepErrorTitle: "Failed to revoke NFT approval",
      txBuiltLine: "Revoke approval transaction built",
      resubmittingLine: "Resubmitting revoke approval transaction...",
      submittedPrefix: "Submitted revoke approval transaction for",
      completedPrefix: "Successfully revoked approval for",
    };
  }

  const label = kind;
  const capitalized = `${label.charAt(0).toUpperCase()}${label.slice(1)}`;
  return {
    kind,
    shortName: label,
    memoVerb: label,
    summaryWaitingTitle: `Processing ${label} transaction`,
    summarySuccessTitle: `Completed ${label} transaction`,
    summaryErrorTitle: `Could not complete ${label} transaction`,
    stepWaitingTitle: `${capitalized} NFT`,
    stepSuccessTitle: `NFT ${label} completed`,
    stepErrorTitle: `Failed to ${label} NFT`,
    txBuiltLine: `NFT ${label} transaction built`,
    resubmittingLine: `Resubmitting ${label} transaction...`,
    submittedPrefix: `Submitted ${label} transaction for`,
    completedPrefix: `Successfully completed ${label} transaction for`,
  };
}
