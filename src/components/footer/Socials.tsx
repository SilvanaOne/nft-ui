import { socials } from "@/data/socials";

export default function Socials() {
  return (
    <>
      {socials.map((elm) => (
        <a
          key={elm.id}
          href={elm.href}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={elm.label}
          className="group rounded-md p-1 text-jacarta-500 transition-colors hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:text-jacarta-200 dark:hover:text-white"
        >
          <span className="sr-only">{elm.label}</span>
          <svg
            aria-hidden="true"
            focusable="false"
            className="h-5 w-5 fill-current"
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 512 512"
          >
            <path d={elm.svgPath} />
          </svg>
        </a>
      ))}
    </>
  );
}
