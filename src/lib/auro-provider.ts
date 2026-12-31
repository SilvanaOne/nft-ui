import type { AuroProvider } from "@/lib/wallet";

const ANNOUNCE_EVENT = "mina:announceProvider";

/**
 * Auro adds itself to the page with a script of its own, often after the page
 * has started. Calls back once: now, or as soon as Auro announces itself.
 * Returns a function that stops waiting.
 */
export function onAuroProvider(
  callback: (mina: AuroProvider) => void
): () => void {
  const getProvider = () => (window as Window & { mina?: AuroProvider }).mina;

  const present = getProvider();
  if (present) {
    callback(present);
    return () => {};
  }

  const handleAnnounce = () => {
    const mina = getProvider();
    // Another wallet can announce itself first
    if (!mina) return;
    window.removeEventListener(ANNOUNCE_EVENT, handleAnnounce);
    callback(mina);
  };
  window.addEventListener(ANNOUNCE_EVENT, handleAnnounce);
  return () => window.removeEventListener(ANNOUNCE_EVENT, handleAnnounce);
}
