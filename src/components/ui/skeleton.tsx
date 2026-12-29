const NFT_SKELETON_IDS = [
  "nft-sk-1",
  "nft-sk-2",
  "nft-sk-3",
  "nft-sk-4",
  "nft-sk-5",
  "nft-sk-6",
  "nft-sk-7",
  "nft-sk-8",
  "nft-sk-9",
  "nft-sk-10",
  "nft-sk-11",
  "nft-sk-12",
] as const;

const ROW_SKELETON_IDS = [
  "row-sk-1",
  "row-sk-2",
  "row-sk-3",
  "row-sk-4",
  "row-sk-5",
  "row-sk-6",
  "row-sk-7",
  "row-sk-8",
] as const;

export function NftCardSkeletonGrid({ count = 8 }: { count?: number }) {
  const ids = NFT_SKELETON_IDS.slice(0, Math.min(count, NFT_SKELETON_IDS.length));
  return (
    <output
      aria-busy="true"
      className="grid grid-cols-1 gap-6 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4"
    >
      <span className="sr-only">Loading NFTs</span>
      {ids.map((id) => (
        <div
          key={id}
          className="rounded-2.5xl border border-jacarta-100 bg-white p-4 dark:border-jacarta-600 dark:bg-jacarta-800"
        >
          <div className="aspect-square w-full animate-pulse rounded-xl bg-jacarta-100 motion-reduce:animate-none dark:bg-jacarta-700" />
          <div className="mt-4 flex items-center justify-between gap-2">
            <div className="h-4 w-2/3 animate-pulse rounded bg-jacarta-100 motion-reduce:animate-none dark:bg-jacarta-700" />
            <div className="h-4 w-16 animate-pulse rounded bg-jacarta-100 motion-reduce:animate-none dark:bg-jacarta-700" />
          </div>
          <div className="mt-2 h-3.5 w-1/2 animate-pulse rounded bg-jacarta-100 motion-reduce:animate-none dark:bg-jacarta-700" />
        </div>
      ))}
    </output>
  );
}

export function TableRowsSkeleton({ rows = 6 }: { rows?: number }) {
  const ids = ROW_SKELETON_IDS.slice(0, Math.min(rows, ROW_SKELETON_IDS.length));
  return (
    <output aria-busy="true" className="block space-y-3">
      <span className="sr-only">Loading rows</span>
      {ids.map((id) => (
        <div
          key={id}
          className="flex items-center justify-between gap-4 rounded-xl border border-jacarta-100 bg-white p-4 dark:border-jacarta-600 dark:bg-jacarta-800"
        >
          <div className="flex w-1/2 items-center gap-3">
            <div className="h-10 w-10 shrink-0 animate-pulse rounded-lg bg-jacarta-100 motion-reduce:animate-none dark:bg-jacarta-700" />
            <div className="h-4 w-full max-w-[12rem] animate-pulse rounded bg-jacarta-100 motion-reduce:animate-none dark:bg-jacarta-700" />
          </div>
          <div className="h-4 w-20 animate-pulse rounded bg-jacarta-100 motion-reduce:animate-none dark:bg-jacarta-700" />
        </div>
      ))}
    </output>
  );
}
