import type { Metadata } from "next";
import TokenFooter from "@/components/footer/TokenFooter";
import NotFound from "@/components/pages/404";

export const metadata: Metadata = {
  title: "Page Not Found",
};

export default function NotFoundPage() {
  return (
    <>
      <main id="main-content" className="pt-[5.5rem] lg:pt-24">
        <NotFound />
      </main>
      <TokenFooter />
    </>
  );
}
