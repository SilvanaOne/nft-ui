import Image from "next/image";
import Link from "next/link";

export default function NotFound() {
  return (
    <section className="relative py-16 dark:bg-jacarta-900 md:py-24">
      <picture className="pointer-events-none absolute inset-0 -z-10 dark:hidden">
        <Image
          width={1920}
          height={789}
          src="/img/gradient_light.jpg"
          priority
          alt=""
          className="h-full w-full object-cover"
        />
      </picture>
      <div className="container">
        <div className="mx-auto max-w-lg text-center">
          <Image
            width={336}
            height={165}
            src="/img/404.png"
            alt="404 illustration"
            className="mb-12 inline-block"
          />
          <h1 className="mb-6 font-display text-4xl text-jacarta-700 dark:text-white md:text-6xl">
            Page Not Found
          </h1>
          <p className="mb-10 text-lg leading-normal text-jacarta-500 dark:text-jacarta-200">
            The page you are looking for does not exist. It may have been moved
            or removed.
          </p>
          <Link
            href="/"
            className="inline-block rounded-full bg-accent px-8 py-3 text-center font-semibold text-white transition-colors hover:bg-accent-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 dark:focus-visible:ring-offset-jacarta-900"
          >
            Back to Home
          </Link>
        </div>
      </div>
    </section>
  );
}
