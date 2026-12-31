"use client";

import type React from "react";
import { createContext, useEffect, useState } from "react";
import { onAuroProvider } from "@/lib/auro-provider";
import { getChainId } from "@/lib/chain";
import { type AuroProvider, getWalletInfo } from "@/lib/wallet";

interface AddressProviderProps {
  children: React.ReactNode;
}

interface AddressContextType {
  address: string | undefined;
  setAddress: React.Dispatch<React.SetStateAction<string | undefined>>;
}

export const AddressContext = createContext<AddressContextType>({
  address: undefined,
  setAddress: () => {},
});

export const AddressProvider: React.FC<AddressProviderProps> = ({
  children,
}) => {
  const [address, setAddress] = useState<string | undefined>(undefined);

  useEffect(() => {
    const chainId = getChainId();
    let active = true;
    let seq = 0;

    const handleAccountsChanged = (rawAccounts: unknown) => {
      if (!active) return;
      const mySeq = ++seq;
      if (Array.isArray(rawAccounts) && typeof rawAccounts[0] === "string") {
        const nextAddr = rawAccounts[0];
        void getWalletInfo().then((info) => {
          if (!active || seq !== mySeq) return;
          setAddress(info.network === chainId ? nextAddr : undefined);
        });
      } else {
        setAddress(undefined);
      }
    };

    const handleChainChanged = (rawNetwork: unknown) => {
      if (!active) return;
      const mySeq = ++seq;
      const networkID =
        rawNetwork &&
        typeof rawNetwork === "object" &&
        "networkID" in rawNetwork
          ? String((rawNetwork as { networkID?: unknown }).networkID ?? "")
          : "";
      if (networkID !== chainId) {
        setAddress(undefined);
      } else {
        void getWalletInfo().then((info) => {
          if (active && seq === mySeq) {
            setAddress(info.network === chainId ? info.address : undefined);
          }
        });
      }
    };

    let mina: AuroProvider | undefined;
    const stopWaiting = onAuroProvider((provider) => {
      mina = provider;
      mina.on?.("accountsChanged", handleAccountsChanged);
      mina.on?.("chainChanged", handleChainChanged);
    });

    return () => {
      active = false;
      stopWaiting();
      mina?.off?.("accountsChanged", handleAccountsChanged);
      mina?.off?.("chainChanged", handleChainChanged);
      mina?.removeListener?.("accountsChanged", handleAccountsChanged);
      mina?.removeListener?.("chainChanged", handleChainChanged);
    };
  }, []);

  return (
    <AddressContext.Provider value={{ address, setAddress }}>
      {children}
    </AddressContext.Provider>
  );
};
