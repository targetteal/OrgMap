type Page = EventTarget & { readonly hidden: boolean };

// A request that never settles must not end polling for good.
const STALLED_MS = 15_000;

/**
 * Load now, then every `every` ms while the page is visible. A tick is skipped
 * while the previous load is pending. Returning to the page loads at once.
 */
export function pollVisible(page: Page, load: () => Promise<unknown>, every: number) {
  let startedAt: number | undefined;
  const run = () => {
    const mine = (startedAt = Date.now());
    const settle = () => {
      if (startedAt === mine) startedAt = undefined;
    };
    void load().then(settle, settle);
  };
  const poll = () => {
    if (page.hidden) return;
    if (startedAt !== undefined && Date.now() - startedAt < STALLED_MS) return;
    run();
  };
  run();
  const timer = setInterval(poll, every);
  page.addEventListener("visibilitychange", poll);
  return () => {
    clearInterval(timer);
    page.removeEventListener("visibilitychange", poll);
  };
}
