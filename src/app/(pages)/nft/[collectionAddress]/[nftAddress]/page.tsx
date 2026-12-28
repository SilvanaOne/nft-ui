import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense, cache } from "react";
import TokenFooter from "@/components/footer/TokenFooter";
import NFTDetails from "@/components/nft/NFTDetails";
import { TableRowsSkeleton } from "@/components/ui/skeleton";
import { serverGetCollection, serverGetNFT } from "@/lib/server/algolia";
import { checkRateLimit } from "@/lib/server/rate-limit";
import { shortenString } from "@/lib/short";
import { isValidMinaAddress, resolveNftImageSource } from "@/lib/validation";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const loadNftAndCollection = cache(
  async (collectionAddress: string, nftAddress: string) => {
    if (
      !isValidMinaAddress(collectionAddress) ||
      !isValidMinaAddress(nftAddress)
    ) {
      return { nft: undefined, collection: undefined };
    }
    const limit = await checkRateLimit("api:read", 2);
    if (!limit.allowed) {
      return { nft: undefined, collection: undefined };
    }
    const [nftRes, colRes] = await Promise.all([
      serverGetNFT({ collectionAddress, tokenAddress: nftAddress }),
      serverGetCollection({ collectionAddress }),
    ]);
    return {
      nft: nftRes.ok ? nftRes.nft : undefined,
      collection: colRes.ok ? colRes.collection : undefined,
    };
  }
);

export async function generateMetadata({
  params,
}: {
  params: Promise<{ collectionAddress: string; nftAddress: string }>;
}): Promise<Metadata> {
  const { collectionAddress, nftAddress } = await params;
  if (
    !isValidMinaAddress(collectionAddress) ||
    !isValidMinaAddress(nftAddress)
  ) {
    return { title: "NFT Not Found" };
  }
  const { nft, collection } = await loadNftAndCollection(
    collectionAddress,
    nftAddress
  );

  const name = nft?.name || `NFT ${shortenString(nftAddress, 14)}`;
  const colName = nft?.collectionName || collection?.collectionName;
  const title = colName ? `${name} — ${colName}` : name;
  const description =
    nft?.description || `View and trade ${name} on MinaNFT.`;

  const img = resolveNftImageSource(nft?.image);
  const ogImages = img.mode === "next" ? [{ url: img.url }] : undefined;

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      ...(ogImages ? { images: ogImages } : {}),
    },
  };
}

export default async function TokenDetailsPage({
  params,
}: {
  params: Promise<{ collectionAddress: string; nftAddress: string }>;
}) {
  const { collectionAddress, nftAddress } = await params;
  if (
    !isValidMinaAddress(collectionAddress) ||
    !isValidMinaAddress(nftAddress)
  ) {
    notFound();
  }
  const { nft, collection } = await loadNftAndCollection(
    collectionAddress,
    nftAddress
  );

  return (
    <>
      <main id="main-content" className="pt-20 sm:pt-24">
        <Suspense
          fallback={
            <div className="container py-16">
              <TableRowsSkeleton rows={4} />
            </div>
          }
        >
          <NFTDetails
            key={`${collectionAddress}:${nftAddress}`}
            collectionAddress={collectionAddress}
            nftAddress={nftAddress}
            initialNft={nft}
            initialCollection={collection}
          />
        </Suspense>
      </main>
      <TokenFooter />
    </>
  );
}
