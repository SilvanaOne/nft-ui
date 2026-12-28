import type { Metadata } from "next";
import TokenFooter from "@/components/footer/TokenFooter";
import TokenList from "@/components/home/TokenList";

export const metadata: Metadata = {
  title: "Explore NFTs",
  description: "Browse, search, and filter NFTs and collections on Mina.",
};

export default function ExplorePage() {
  return (
    <>
      <main id="main-content" className="mt-4">
        <TokenList
          title="Explore"
          hideFilters={false}
          key="explore-list"
        />
      </main>
      <TokenFooter />
    </>
  );
}
