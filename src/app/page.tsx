import type { Metadata } from "next";
import HomeToken from "@/components/home/HomeToken";
import { getSiteName } from "@/lib/chain";

export const metadata: Metadata = {
  title: {
    absolute: `${getSiteName()} — NFT Marketplace on Mina`,
  },
};

export default function Home() {
  return <HomeToken />;
}
