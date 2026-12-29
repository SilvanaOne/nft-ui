import {
  adjectives,
  animals,
  colors,
  countries,
  languages,
  names,
  uniqueNamesGenerator,
} from "unique-names-generator";
import { MAX_FIELD_STRING_BYTES, utf8ByteLength } from "./validation.ts";

const SAMPLE_IMAGES = [
  "/img/samples/sample-1.webp",
  "/img/samples/sample-2.webp",
  "/img/samples/sample-3.webp",
  "/img/samples/sample-4.webp",
] as const;

const SAMPLE_BANNERS = [
  "/img/samples/banner-1.webp",
  "/img/samples/banner-2.webp",
] as const;

export function randomName(): string {
  for (let counter = 0; counter < 1000; counter += 1) {
    const name = uniqueNamesGenerator({
      dictionaries: [names],
      length: 1,
    });
    if (utf8ByteLength(name) <= MAX_FIELD_STRING_BYTES) return name;
  }
  return "MinaNFT";
}

export function randomText(): string {
  const length = Math.floor(Math.random() * 12) + 2;
  const words = Array.from({ length }, () =>
    uniqueNamesGenerator({
      dictionaries: [
        ...[adjectives, names, colors, animals, countries, languages].sort(
          () => Math.random() - 0.5
        ),
      ],
      length: 6,
      separator: " ",
    })
  );
  const text = words
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(". ");
  return text.length > 480 ? `${text.slice(0, 477).trimEnd()}...` : text;
}

export function randomImage(): string {
  const idx = Math.floor(Math.random() * SAMPLE_IMAGES.length);
  return SAMPLE_IMAGES[idx] ?? SAMPLE_IMAGES[0];
}

export function randomBanner(): string {
  const idx = Math.floor(Math.random() * SAMPLE_BANNERS.length);
  return SAMPLE_BANNERS[idx] ?? SAMPLE_BANNERS[0];
}
