import type { Metadata } from "next";
import TokenFooter from "@/components/footer/TokenFooter";
import Terms from "@/components/pages/terms/Terms";

export const metadata: Metadata = {
  title: "Terms of Service",
  description: "MinaNFT Terms of Service.",
};

export default function TermsPage() {
  return (
    <>
      <main id="main-content" className="pt-[5.5rem] lg:pt-24">
        <Terms />
      </main>
      <TokenFooter />
    </>
  );
}
