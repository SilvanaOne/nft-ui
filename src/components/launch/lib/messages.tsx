"use client";

import type { TimeLineItem } from "@/components/timeline/TimeLine";

export type GroupId =
  | "verify"
  | "image"
  | "metadata"
  | "deploy"
  | "mint"
  | "transaction";

export type LineId =
  | "verifyData"
  | "mintDataError"
  | "tokenAddress"
  | "adminRequired"
  | "adminAddressDoNotMatch"
  | "noAuroWallet"
  | "image"
  | "banner"
  | "privateKeysSaved"
  | "txPrepared"
  | "txMint"
  | "txSigned"
  | "txProved"
  | "txSent"
  | "txIncluded"
  | "contractStateVerified"
  | "mintBalance"
  | "error"
  | "accountNotFound"
  | "insufficientBalance"
  | "noUserSignature"
  | "deployTransactionProveJobFailed"
  | "deployTransactionError"
  | "contractVerification"
  | "mintingTokens";

export type UpdateTimelineItemFunction = (params: {
  groupId: string;
  update: TimeLineItem;
  replaceWaitingLines?: boolean;
}) => void;

export const messages: { [key in LineId]: TimeLineItem } = {
  verifyData: {
    lineId: "verifyData",
    content: "Verifying data...",
    status: "waiting",
  },
  mintDataError: {
    lineId: "mintDataError",
    content: "Mint data error",
    status: "error",
  },
  tokenAddress: {
    lineId: "tokenAddress",
    content: "Contract address is generated",
    status: "success",
  },
  adminRequired: {
    lineId: "adminRequired",
    content: "Wallet address is required",
    status: "error",
  },
  adminAddressDoNotMatch: {
    lineId: "adminAddressDoNotMatch",
    content: "Wallet address does not match the connected wallet",
    status: "error",
  },
  noAuroWallet: {
    lineId: "noAuroWallet",
    content: "Auro Wallet was not found in this browser",
    status: "error",
  },
  image: {
    lineId: "image",
    content: "Uploading NFT image to IPFS...",
    status: "waiting",
  },
  banner: {
    lineId: "banner",
    content: "Uploading collection banner to IPFS...",
    status: "waiting",
  },
  privateKeysSaved: {
    lineId: "privateKeysSaved",
    content: "Waiting for encrypted private-key backup confirmation...",
    status: "waiting",
  },
  txPrepared: {
    lineId: "txPrepared",
    content: "Building transaction...",
    status: "waiting",
  },
  txMint: {
    lineId: "txMint",
    content: "Building transaction...",
    status: "waiting",
  },
  txSigned: {
    lineId: "txSigned",
    content: "Please sign the transaction in Auro Wallet...",
    status: "waiting",
  },
  txProved: {
    lineId: "txProved",
    content:
      "Proving the transaction (this usually takes a few minutes)...",
    status: "waiting",
  },
  txSent: {
    lineId: "txSent",
    content: "Sending the transaction to Mina...",
    status: "waiting",
  },
  txIncluded: {
    lineId: "txIncluded",
    content: "Waiting for transaction to be included in a Mina block...",
    status: "waiting",
  },
  mintBalance: {
    lineId: "mintBalance",
    content: "Checking balance...",
    status: "waiting",
  },
  contractStateVerified: {
    lineId: "contractStateVerified",
    content: "Verifying the contract state on-chain...",
    status: "waiting",
  },
  error: {
    lineId: "error",
    content: "Error processing transaction",
    status: "error",
  },
  accountNotFound: {
    lineId: "accountNotFound",
    content: "Account not found",
    status: "error",
  },
  insufficientBalance: {
    lineId: "insufficientBalance",
    content: "Insufficient balance",
    status: "error",
  },
  noUserSignature: {
    lineId: "noUserSignature",
    content: "No wallet signature received",
    status: "error",
  },
  deployTransactionProveJobFailed: {
    lineId: "deployTransactionProveJobFailed",
    content: "Transaction proof job failed",
    status: "error",
  },
  deployTransactionError: {
    lineId: "deployTransactionError",
    content: "Transaction could not be completed",
    status: "error",
  },
  contractVerification: {
    lineId: "contractVerification",
    content: "Verifying contract state...",
    status: "waiting",
  },
  mintingTokens: {
    lineId: "mintingTokens",
    content: "Minting...",
    status: "waiting",
  },
};
