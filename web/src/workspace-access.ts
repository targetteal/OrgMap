// Keep the editor mounted, but cover it until a fresh membership check succeeds.
// A tab can stay visible throughout an outage, so focus alone is insufficient.
export function watchWorkspaceReturn(
  network: EventTarget,
  page: EventTarget & { readonly hidden: boolean },
  conceal: () => void,
  verify: () => void,
) {
  const visibility = () => {
    if (page.hidden) conceal();
    else verify();
  };
  const reconnect = () => {
    conceal();
    if (!page.hidden) verify();
  };
  if (page.hidden) conceal();
  network.addEventListener("online", reconnect);
  page.addEventListener("visibilitychange", visibility);
  return () => {
    network.removeEventListener("online", reconnect);
    page.removeEventListener("visibilitychange", visibility);
  };
}
