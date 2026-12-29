import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import TokenFooter from "@/components/footer/TokenFooter";
import CollectionDetails from "@/components/nft/CollectionDetails";
import { serverGetCollection } from "@/lib/server/algolia";
import { checkRateLimit } from "@/lib/server/rate-limit";
import { shortenString } from "@/lib/short";
import { isValidMinaAddress, resolveNftImageSource } from "@/lib/validation";

export const dynamic = "force-dynamic";

const loadCollection = cache(async (collectionAddress: string) => {
  if (!isValidMinaAddress(collectionAddress)) return undefined;
  const limit = await checkRateLimit("api:read");
  if (!limit.allowed) return undefined;
  const res = await serverGetCollection({ collectionAddress });
  return res.ok ? res.collection : undefined;
});

export async function generateMetadata({
  params,
}: {
  params: Promise<{ collectionAddress: string }>;
}): Promise<Metadata> {
  const { collectionAddress } = await params;
  if (!isValidMinaAddress(collectionAddress)) {
    return { title: "Collection Not Found" };
  }
  const collection = await loadCollection(collectionAddress);

  const name =
    collection?.collectionName ||
    collection?.masterNFT?.name ||
    `Collection ${shortenString(collectionAddress, 14)}`;
  const description =
    collection?.masterNFT?.description ||
    `Explore NFTs in ${name} on MinaNFT.`;

  const img = resolveNftImageSource(
    collection?.masterNFT?.image || collection?.banner
  );
  const ogImages = img.mode === "next" ? [{ url: img.url }] : undefined;

  return {
    title: name,
    description,
    openGraph: {
      title: name,
      description,
      ...(ogImages ? { images: ogImages } : {}),
    },
  };
}

export default async function CollectionDetailsPage({
  params,
}: {
  params: Promise<{ collectionAddress: string }>;
}) {
  const { collectionAddress } = await params;
  if (!isValidMinaAddress(collectionAddress)) {
    notFound();
  }
  const initialCollection = await loadCollection(collectionAddress);

  return (
    <>
      <main id="main-content" className="pt-20 sm:pt-24">
        <CollectionDetails
          collectionAddress={collectionAddress}
          initialCollection={initialCollection}
        />
      </main>
      <TokenFooter />
    </>
  );
}
