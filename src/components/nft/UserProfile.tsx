"use client";

import type { NftInfo } from "@silvana-one/api";
import { NftImage } from "@/components/ui/nft-image";
import { explorerAccountUrl } from "@/lib/chain";

export default function UserProfile({
  item,
  userAddress,
}: {
  item?: NftInfo;
  userAddress: string;
}) {
  return (
    <section className="relative bg-light-base pb-12 pt-24 dark:bg-jacarta-800 sm:pt-28">
      <div className="absolute left-1/2 top-0 z-10 flex -translate-x-1/2 -translate-y-1/2 items-center justify-center">
        <figure className="relative">
          <NftImage
            width={138}
            height={138}
            src={item?.image || "/img/minanft.png"}
            alt={item?.name ? `${item.name} avatar` : "User profile avatar"}
            label="User avatar"
            className="h-[138px] w-[138px] rounded-xl border-[5px] border-white object-cover dark:border-jacarta-600"
          />
        </figure>
      </div>

      <div className="container">
        <div className="text-center">
          <h1 className="mb-2 break-all font-mono text-base font-medium text-jacarta-700 dark:text-white sm:text-xl">
            {userAddress}
          </h1>
          <a
            href={`${explorerAccountUrl()}${encodeURIComponent(userAddress)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="text-sm font-semibold text-accent hover:underline dark:text-accent-light"
          >
            View on Minascan
          </a>
        </div>
      </div>
    </section>
  );
}
