import { Devnet, Mainnet, type MinaNetwork } from "@silvana-one/api";

export type SupportedChain = "mina:mainnet" | "mina:devnet";

export function getChain(): SupportedChain {
  const chain = process.env.NEXT_PUBLIC_CHAIN;
  if (chain === undefined) {
    throw new Error("NEXT_PUBLIC_CHAIN is undefined");
  }
  if (chain !== "mina:devnet" && chain !== "mina:mainnet") {
    throw new Error("NEXT_PUBLIC_CHAIN must be mina:mainnet or mina:devnet");
  }
  return chain;
}

export function getChainId(): SupportedChain {
  return getChain();
}

export function getAlgoliaChain(): "mainnet" | "devnet" {
  const chain = getChain();
  return chain === "mina:mainnet" ? "mainnet" : "devnet";
}

export function getUrl(): string {
  const chain = getChain();
  return chain === "mina:mainnet"
    ? "https://minanft.io"
    : "https://devnet.minanft.io";
}

export function getNetwork(): MinaNetwork {
  const chain = getChain();
  return chain === "mina:mainnet" ? Mainnet : Devnet;
}

export function explorerAccountUrl(): string {
  const network = getNetwork();
  if (!network?.explorerAccountUrl) {
    throw new Error("Network explorer account url is undefined");
  }
  return network.explorerAccountUrl;
}

export function explorerTransactionUrl(): string {
  const network = getNetwork();
  if (!network?.explorerTransactionUrl) {
    throw new Error("Network explorer transaction url is undefined");
  }
  return network.explorerTransactionUrl;
}

export function explorerTokenUrl(): string {
  const network = getNetwork();
  if (!network?.explorerTokenUrl) {
    throw new Error("Network explorer token url is undefined");
  }
  return network.explorerTokenUrl;
}

export function getSiteName(): string {
  getChain();
  return "MinaNFT";
}
