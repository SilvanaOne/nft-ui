import type { Metadata } from "next";
import TokenFooter from "@/components/footer/TokenFooter";
import LaunchToken from "@/components/launch/Create";

export const maxDuration = 60;

export const metadata: Metadata = {
  title: "Create NFT or Collection",
  description:
    "Launch a new Mina NFT collection or mint an NFT with optional AI artwork generation.",
};

export default function CreatePage() {
  return (
    <>
      <main id="main-content">
        <LaunchToken />
      </main>
      <TokenFooter />
    </>
  );
}
