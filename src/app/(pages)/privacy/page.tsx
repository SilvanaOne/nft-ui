import type { Metadata } from "next";
import TokenFooter from "@/components/footer/TokenFooter";
import Privacy from "@/components/pages/privacy/Privacy";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: "MinaNFT Privacy Policy and third-party service disclosures.",
};

export default function PrivacyPage() {
  return (
    <>
      <main id="main-content" className="pt-[5.5rem] lg:pt-24">
        <Privacy />
      </main>
      <TokenFooter />
    </>
  );
}
