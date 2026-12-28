"use client";

import { formatAuroError } from "./api-errors";
import { getChainId } from "./chain";
import { log } from "./log";
import { getSystemInfo } from "./system-info";

export interface AuroNetworkInfo {
  networkID?: string;
}

export interface AuroProvider {
  isAuro?: boolean;
  chainInfo?: AuroNetworkInfo;
  on?: (event: string, listener: (...args: unknown[]) => void) => void;
  removeListener?: (
    event: string,
    listener: (...args: unknown[]) => void
  ) => void;
  requestAccounts?: () => Promise<string[]>;
  getAccounts?: () => Promise<string[]>;
  requestNetwork?: () => Promise<AuroNetworkInfo>;
  switchChain?: (params: { networkID: string }) => Promise<unknown>;
  sendTransaction?: (params: {
    onlySign?: boolean;
    transaction: string;
    feePayer?: { fee?: number; memo?: string };
  }) => Promise<{ signedData?: string; hash?: string } | undefined>;
  signMessage?: (params: { message: string }) => Promise<{
    publicKey?: string;
    signature?: { field?: string; scalar?: string };
  }>;
}

export function getAuroProvider(): AuroProvider | undefined {
  if (typeof window === "undefined") return undefined;
  return (window as Window & { mina?: AuroProvider }).mina;
}

export async function connectWallet(
  params: {
    openLink?: boolean;
  } = { openLink: true }
): Promise<{
  address: string | undefined;
  network: string | undefined;
  error: string | undefined;
  success: boolean;
}> {
  const { openLink = true } = params;
  const chainId = getChainId();
  const mina = getAuroProvider();

  try {
    if (mina?.requestNetwork && mina.requestAccounts) {
      let accounts: string[];
      try {
        accounts = await mina.requestAccounts();
      } catch (error: unknown) {
        const message = formatAuroError(error);
        log.error("connect_wallet_request_accounts", { message });
        return {
          address: undefined,
          network: undefined,
          error: message,
          success: false,
        };
      }

      let network: AuroNetworkInfo | undefined;
      try {
        network = await mina.requestNetwork();
      } catch (error: unknown) {
        const message = formatAuroError(error);
        log.error("connect_wallet_request_network", { message });
        return {
          address: undefined,
          network: undefined,
          error: message,
          success: false,
        };
      }

      if (network?.networkID !== chainId) {
        if (!mina.switchChain) {
          return {
            address: undefined,
            network: network?.networkID,
            error: `Please switch Auro Wallet to ${chainId} and try again.`,
            success: false,
          };
        }
        try {
          await mina.switchChain({ networkID: chainId });
          network = await mina.requestNetwork();
        } catch (error: unknown) {
          const message = formatAuroError(error);
          log.error("connect_wallet_switch_chain", { message });
          return {
            address: undefined,
            network: undefined,
            error: message,
            success: false,
          };
        }
      }

      const address = Array.isArray(accounts) ? accounts[0] : undefined;
      if (address && network?.networkID === chainId) {
        return {
          address,
          network: network.networkID,
          error: undefined,
          success: true,
        };
      }

      return {
        address: undefined,
        network: network?.networkID,
        error: `Please connect Auro Wallet and switch to ${chainId}.`,
        success: false,
      };
    }

    if (openLink && typeof window !== "undefined") {
      const { isAndroid, isIOS } = getSystemInfo();
      const auroIOS = "https://apps.apple.com/app/auro-wallet/id6444288288";
      const auroAndroid =
        "https://play.google.com/store/apps/details?id=com.aurowallet.www.aurowallet";
      const auroExtension =
        "https://chrome.google.com/webstore/detail/auro-wallet/cnmamaachppnkjgnildpdmkaakejnhae";
      const targetUrl = isAndroid
        ? auroAndroid
        : isIOS
          ? auroIOS
          : auroExtension;
      window.open(targetUrl, "_blank", "noopener,noreferrer");
    }

    return {
      address: undefined,
      network: undefined,
      error: "Auro Wallet was not found in this browser.",
      success: false,
    };
  } catch (error: unknown) {
    const message = formatAuroError(error);
    log.error("connect_wallet_error", { message });
    return {
      address: undefined,
      network: undefined,
      error: message,
      success: false,
    };
  }
}

export async function getWalletInfo(): Promise<{
  address: string | undefined;
  network: string | undefined;
  isAuro: boolean | undefined;
}> {
  const mina = getAuroProvider();
  if (!mina) {
    return { address: undefined, network: undefined, isAuro: undefined };
  }

  let address: string | undefined;
  let network: string | undefined;

  try {
    if (mina.getAccounts) {
      const accounts = await mina.getAccounts();
      if (Array.isArray(accounts) && accounts.length > 0) {
        address = accounts[0];
      }
    }
  } catch {
    // Wallet locked or unavailable
  }

  try {
    if (mina.requestNetwork) {
      network = (await mina.requestNetwork())?.networkID;
    }
  } catch {
    // Wallet network unavailable
  }

  return {
    address,
    network,
    isAuro: mina.isAuro === true,
  };
}
