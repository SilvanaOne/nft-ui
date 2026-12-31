import "server-only";

import { parseClassicCreators } from "@/lib/classic-migration";
import { isValidMinaAddress } from "@/lib/validation";

/**
 * Returns only the classic collection names for `address` from the server-only
 * `CLASSIC_CREATORS` setting (identical on devnet and mainnet).
 * Never exposes the full setting or logs its value.
 */
export function getClassicCreatorCollectionsForAddress(
  address: string,
  ...rawArg: [raw?: string]
): string[] {
  if (!isValidMinaAddress(address)) return [];
  const source = rawArg.length > 0 ? rawArg[0] : process.env.CLASSIC_CREATORS;
  const list = parseClassicCreators(source).get(address);
  return list ? [...list] : [];
}
