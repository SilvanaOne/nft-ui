import type { Metadata } from "next";
import TokenFooter from "@/components/footer/TokenFooter";
import { Leaderboard } from "@/components/nft/Leaderboard";

export const metadata: Metadata = {
  title: "Leaderboard",
  description: "Top Mina NFT collections and collectors.",
};

export default function LeaderboardPage() {
  return (
    <>
      <main id="main-content" className="pt-20 sm:pt-24">
        <Leaderboard />
      </main>
      <TokenFooter />
    </>
  );
}
