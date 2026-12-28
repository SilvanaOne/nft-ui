import type { FC } from "react";
import TokenFooter from "@/components/footer/TokenFooter";
import TokenList from "@/components/home/TokenList";

const HomeToken: FC = () => {
  return (
    <>
      <main id="main-content">
        <h1 className="sr-only">MinaNFT Marketplace</h1>
        <TokenList
          title={undefined}
          initialNumberOfItems={50}
          key="home-list"
          hideFilters={false}
        />
      </main>
      <TokenFooter />
    </>
  );
};

export default HomeToken;
