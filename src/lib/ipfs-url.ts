import { isValidIpfsCid } from "./validation.ts";

export function publicIpfsURL(params: { hash: string }): string {
  const hash = params.hash.trim();
  if (!isValidIpfsCid(hash)) {
    throw new Error("Invalid IPFS CID");
  }
  return `https://gateway.pinata.cloud/ipfs/${hash}`;
}
