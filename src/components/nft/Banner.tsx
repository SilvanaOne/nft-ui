import { NftImage } from "@/components/ui/nft-image";

export default function Banner({ image }: { image: string }) {
  return (
    <div className="relative h-[14rem] w-full overflow-hidden sm:h-[18.75rem]">
      <NftImage
        src={image}
        alt="Collection banner"
        label="Collection banner"
        fill
        sizes="100vw"
        priority
        className="h-full w-full object-cover"
      />
    </div>
  );
}
