"use client";

import type { CollectionInfo, NftInfo } from "@silvana-one/api";
import Link from "next/link";
import { type ReactNode, useState } from "react";
import {
  explorerAccountUrl,
  explorerTokenUrl,
  getChainId,
} from "@/lib/chain";
import { publicIpfsURL } from "@/lib/ipfs-url";
import { isValidIpfsCid, toSafeHttpsUrl } from "@/lib/validation";

const STATE_TABS = [
  { tab: "nft", label: "NFT" },
  { tab: "traits", label: "Traits" },
  { tab: "nft_permissions", label: "NFT Permissions" },
  { tab: "collection", label: "Collection" },
  { tab: "master", label: "Master NFT" },
  { tab: "master_traits", label: "Master NFT Traits" },
  { tab: "master_permissions", label: "Master NFT Permissions" },
] as const;

type StateTabKey = (typeof STATE_TABS)[number]["tab"];

function formatTransferFeeMina(raw: unknown): string {
  if (raw === undefined || raw === null || raw === "") return "0 MINA";
  const text = String(raw).trim();
  if (/^\d+$/.test(text)) {
    const mina = Number(BigInt(text) / 1_000_000n) / 1000;
    return `${mina.toLocaleString(undefined, {
      minimumFractionDigits: 0,
      maximumFractionDigits: 4,
    })} MINA`;
  }
  const num = Number(text);
  if (Number.isFinite(num) && num >= 0) {
    return `${num.toLocaleString(undefined, {
      minimumFractionDigits: 0,
      maximumFractionDigits: 4,
    })} MINA`;
  }
  return "0 MINA";
}

function StateRow({
  label,
  value,
  mono = false,
  tabular = false,
}: {
  label: string;
  value: ReactNode;
  mono?: boolean;
  tabular?: boolean;
}) {
  return (
    <div className="grid grid-cols-1 gap-1 border-b border-jacarta-100/70 py-2.5 last:border-b-0 dark:border-jacarta-600/60 sm:grid-cols-[14rem_1fr] sm:gap-4">
      <dt className="text-sm font-medium text-jacarta-500 dark:text-jacarta-300">
        {label}
      </dt>
      <dd
        className={`min-w-0 break-all text-sm text-jacarta-700 dark:text-white ${
          mono ? "font-mono text-xs" : ""
        } ${tabular ? "tabular-nums" : ""}`}
      >
        {value}
      </dd>
    </div>
  );
}

export function NftStateTab({
  nftInfo,
  collectionInfo,
}: {
  nftInfo: NftInfo;
  collectionInfo: CollectionInfo | undefined;
  tokenAddress: string;
  collectionAddress: string;
}) {
  const [tab, setTab] = useState<StateTabKey>("nft");
  const chainId = getChainId();

  const contract =
    tab === "nft"
      ? nftInfo
      : tab === "collection"
        ? collectionInfo
        : tab === "master"
          ? collectionInfo?.masterNFT
          : undefined;

  const nft =
    tab === "nft"
      ? nftInfo
      : tab === "master"
        ? collectionInfo?.masterNFT
        : undefined;

  const contractAddress =
    tab === "nft"
      ? nftInfo.tokenAddress
      : tab === "collection"
        ? collectionInfo?.collectionAddress
        : tab === "master"
          ? collectionInfo?.masterNFT?.tokenAddress
          : undefined;

  const permissionsTarget =
    tab === "nft_permissions"
      ? nftInfo
      : tab === "master_permissions"
        ? collectionInfo?.masterNFT
        : undefined;

  const permissionsData = permissionsTarget
    ? Object.entries(permissionsTarget)
        .filter(([, value]) => typeof value === "boolean")
        .map(([key, value]) => ({
          key,
          value: value ? "Yes" : "No",
        }))
    : undefined;

  const metadataTarget =
    tab === "nft" || tab === "traits"
      ? nftInfo
      : tab === "master" || tab === "master_traits"
        ? collectionInfo?.masterNFT
        : undefined;

  const rawTraits = (
    metadataTarget?.metadata as
      | { traits?: { key?: string; value?: unknown; type?: string }[] }
      | undefined
  )?.traits;

  const traits = Array.isArray(rawTraits)
    ? rawTraits
        .filter(
          (item) =>
            (item.type === "string" || item.type === "number") &&
            (typeof item.value === "string" || typeof item.value === "number")
        )
        .map((item) => ({
          key: item.key ?? "",
          value: String(item.value),
        }))
    : [];

  const storageHref =
    metadataTarget?.storage && isValidIpfsCid(metadataTarget.storage)
      ? publicIpfsURL({ hash: metadataTarget.storage })
      : null;

  // S9 / C15: Only render contract.uri as a clickable link when it is a valid https: URL
  const safeContractUri = toSafeHttpsUrl(contract?.uri);

  return (
    <div className="rounded-xl border border-jacarta-100 bg-white p-4 dark:border-jacarta-600 dark:bg-jacarta-800 sm:p-6">
      <div className="mb-6 flex flex-wrap gap-2">
        {STATE_TABS.map((elm) => {
          const isSelected = tab === elm.tab;
          return (
            <button
              key={elm.tab}
              type="button"
              aria-pressed={isSelected}
              onClick={() => setTab(elm.tab)}
              className={
                isSelected
                  ? "inline-flex items-center rounded-xl border border-transparent bg-accent px-3.5 py-2 text-xs font-medium text-white hover:bg-accent-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 dark:focus-visible:ring-offset-jacarta-800 sm:text-sm"
                  : "inline-flex items-center rounded-xl border border-jacarta-100 bg-white px-3.5 py-2 text-xs font-medium text-jacarta-700 hover:border-accent hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:border-jacarta-600 dark:bg-jacarta-700 dark:text-white dark:hover:border-accent-light dark:hover:text-accent-light sm:text-sm"
              }
            >
              {elm.label}
            </button>
          );
        })}
      </div>

      {!collectionInfo &&
      (tab === "collection" ||
        tab === "master" ||
        tab === "master_traits" ||
        tab === "master_permissions") ? (
        <p className="py-4 text-sm text-jacarta-500 dark:text-jacarta-300">
          Collection details are not available yet.
        </p>
      ) : (tab === "traits" || tab === "master_traits") &&
        traits.length === 0 ? (
        <p className="py-4 text-sm text-jacarta-500 dark:text-jacarta-300">
          No public traits recorded.
        </p>
      ) : (
        <dl>
        {contractAddress && (
          <StateRow
            label="Contract Address"
            mono
            value={
              <Link
                href={`${explorerAccountUrl()}${encodeURIComponent(contractAddress)}`}
                className="text-accent hover:underline dark:text-accent-light"
                target="_blank"
                rel="noopener noreferrer"
              >
                {contractAddress}
              </Link>
            }
          />
        )}

        {metadataTarget && (tab === "nft" || tab === "master") && (
          <>
            {metadataTarget.storage && (
              <StateRow
                label="Metadata IPFS Hash"
                mono
                value={
                  storageHref ? (
                    <Link
                      href={storageHref}
                      className="text-accent hover:underline dark:text-accent-light"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {metadataTarget.storage}
                    </Link>
                  ) : (
                    metadataTarget.storage
                  )
                }
              />
            )}
            {metadataTarget.metadataRoot && (
              <StateRow
                label="Metadata Root"
                mono
                value={metadataTarget.metadataRoot}
              />
            )}
            {metadataTarget.metadataVerificationKeyHash && (
              <StateRow
                label="Metadata Verification Key"
                mono
                value={metadataTarget.metadataVerificationKeyHash}
              />
            )}
          </>
        )}

        {permissionsData &&
          (tab === "nft_permissions" || tab === "master_permissions") &&
          permissionsData.map((permission) => (
            <StateRow
              key={permission.key}
              label={permission.key}
              value={permission.value}
            />
          ))}

        {contract && (
          <>
            {contract.tokenId && (
              <StateRow
                label="Token ID"
                mono
                value={
                  <Link
                    href={`${explorerTokenUrl()}${encodeURIComponent(contract.tokenId)}`}
                    className="text-accent hover:underline dark:text-accent-light"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {contract.tokenId}
                  </Link>
                }
              />
            )}
            {contract.symbol && (
              <StateRow label="Symbol" value={contract.symbol} />
            )}
            <StateRow
              label="Paused"
              value={contract.isPaused ? "Yes" : "No"}
            />
            {contract.uri && (
              <StateRow
                label="URI"
                value={
                  safeContractUri ? (
                    <Link
                      href={safeContractUri}
                      className="text-accent hover:underline dark:text-accent-light"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {safeContractUri}
                    </Link>
                  ) : (
                    <span>{contract.uri}</span>
                  )
                }
              />
            )}
            <StateRow
              label="Verification Key Hash"
              mono
              value={contract.contractVerificationKeyHash}
            />
            <StateRow
              label="Contract Version"
              tabular
              value={contract.contractVersion}
            />
            <StateRow label="Contract Type" value={contract.contractType} />
            <StateRow label="Chain" value={contract.chain} />
            <StateRow label="Chain ID" value={chainId} />
          </>
        )}

        {(tab === "nft" || tab === "master") && nft && (
          <>
            {nft.owner && (
              <StateRow
                label="Owner Address"
                mono
                value={
                  <Link
                    href={`${explorerAccountUrl()}${encodeURIComponent(nft.owner)}`}
                    className="text-accent hover:underline dark:text-accent-light"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {nft.owner}
                  </Link>
                }
              />
            )}
            <StateRow
              label="Approved Address"
              mono={Boolean(nft.approved)}
              value={
                nft.approved ? (
                  <Link
                    href={`${explorerAccountUrl()}${encodeURIComponent(nft.approved)}`}
                    className="text-accent hover:underline dark:text-accent-light"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {nft.approved}
                  </Link>
                ) : (
                  "None"
                )
              }
            />
            <StateRow
              label="Approved Type"
              value={nft.approvedType ?? "N/A"}
            />
            <StateRow
              label="Price"
              tabular
              value={
                typeof nft.price === "number" && nft.price > 0
                  ? `${nft.price} MINA`
                  : "Not listed"
              }
            />
          </>
        )}

        {tab === "collection" && collectionInfo && (
          <>
            {collectionInfo.creator && (
              <StateRow
                label="Creator Address"
                mono
                value={
                  <Link
                    href={`${explorerAccountUrl()}${encodeURIComponent(collectionInfo.creator)}`}
                    className="text-accent hover:underline dark:text-accent-light"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {collectionInfo.creator}
                  </Link>
                }
              />
            )}
            {collectionInfo.baseURL && (
              <StateRow label="Base URL" value={collectionInfo.baseURL} />
            )}
            <StateRow
              label="Require Transfer Approval"
              value={collectionInfo.requireTransferApproval ? "Yes" : "No"}
            />
            <StateRow
              label="Minting Is Limited"
              value={collectionInfo.mintingIsLimited ? "Yes" : "No"}
            />
            <StateRow
              label="Royalty Fee"
              tabular
              value={`${((collectionInfo.royaltyFee ?? 0) / 1000).toLocaleString(
                undefined,
                { minimumFractionDigits: 0, maximumFractionDigits: 4 }
              )} %`}
            />
            <StateRow
              label="Transfer Fee"
              tabular
              value={formatTransferFeeMina(collectionInfo.transferFee)}
            />
          </>
        )}

        {(tab === "traits" || tab === "master_traits") &&
          traits.length > 0 &&
          (() => {
            const seen = new Map<string, number>();
            return traits.map((trait) => {
              const sig = `${trait.key}\u0000${trait.value}`;
              const count = (seen.get(sig) ?? 0) + 1;
              seen.set(sig, count);
              return (
                <StateRow
                  key={`${sig}\u0000${count}`}
                  label={trait.key}
                  value={trait.value}
                />
              );
            });
          })()}
        </dl>
      )}
    </div>
  );
}
