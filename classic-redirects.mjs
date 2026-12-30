// Old links of minanft.io belong to the classic app. Fixed targets only: never build the host from the request.
const CLASSIC = "https://classic.minanft.io";

const samePath = [
  "/@:id",
  "/nft/:id",
  "/rollup/tx/:id",
  "/prove",
  "/verify",
  "/faucet",
  "/transfer",
  "/update",
  "/tools",
  "/proofs",
  "/posts",
  "/corporate",
  "/agreement/terms.pdf",
];

/** @param {string | undefined} chain value of NEXT_PUBLIC_CHAIN */
export function classicRedirects(chain) {
  if (chain !== "mina:mainnet") return [];
  return [
    ...samePath.map((path) => ({
      source: path,
      destination: `${CLASSIC}${path}`,
      permanent: false,
    })),
    // some apps write "@" as "%40" when a link is shared
    { source: "/%40:id", destination: `${CLASSIC}/@:id`, permanent: false },
    { source: "/create/nft", destination: "/create", permanent: false },
  ];
}
