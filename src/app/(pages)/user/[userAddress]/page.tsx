import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import TokenFooter from "@/components/footer/TokenFooter";
import UserDetails from "@/components/nft/UserDetails";
import { serverGetUserNFTs } from "@/lib/server/algolia";
import { checkRateLimit } from "@/lib/server/rate-limit";
import { shortenString } from "@/lib/short";
import { isValidMinaAddress } from "@/lib/validation";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const loadUserNfts = cache(async (userAddress: string) => {
  if (!isValidMinaAddress(userAddress)) return undefined;
  const limit = await checkRateLimit("api:read");
  if (!limit.allowed) {
    return {
      items: undefined,
      truncated: false,
      error: "Too many requests. Please wait a moment and try again.",
    };
  }
  const res = await serverGetUserNFTs({ userAddress });
  if (!res.ok) {
    return {
      items: undefined,
      truncated: false,
      error: res.error || "Could not load user NFTs.",
    };
  }
  return {
    items: res.items,
    truncated: Boolean(res.truncated),
    error: undefined,
  };
});

export async function generateMetadata({
  params,
}: {
  params: Promise<{ userAddress: string }>;
}): Promise<Metadata> {
  const { userAddress } = await params;
  if (!isValidMinaAddress(userAddress)) {
    return { title: "Collector Not Found" };
  }
  const shortAddr = shortenString(userAddress, 16);
  return {
    title: `Collector ${shortAddr}`,
    description: `NFTs and on-chain activity for Mina address ${userAddress}.`,
  };
}

export default async function UserDetailsPage({
  params,
}: {
  params: Promise<{ userAddress: string }>;
}) {
  const { userAddress } = await params;
  if (!isValidMinaAddress(userAddress)) {
    notFound();
  }
  const initialData = await loadUserNfts(userAddress);

  return (
    <>
      <main id="main-content" className="pt-20 sm:pt-24">
        <UserDetails
          key={userAddress}
          userAddress={userAddress}
          initialNfts={initialData?.items}
          initialTruncated={initialData?.truncated}
          initialError={initialData?.error}
        />
      </main>
      <TokenFooter />
    </>
  );
}
