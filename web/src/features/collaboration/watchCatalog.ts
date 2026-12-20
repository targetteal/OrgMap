// There must be exactly one owner for return validation. A periodic refresh
// cannot cancel a pending foreground check or delay it past the next tick.
export function watchCatalog(
  network: EventTarget,
  page: EventTarget & { readonly hidden: boolean },
  load: () => void,
  channelOwnsReturn: () => boolean,
  pending: () => boolean,
) {
  const poll = () => {
    if (!page.hidden && !pending()) load();
  };
  let timer = page.hidden ? undefined : setInterval(poll, 4500);
  const onReturn = () => {
    clearInterval(timer);
    if (page.hidden) return;
    if (!channelOwnsReturn()) load();
    timer = setInterval(poll, 4500);
  };
  page.addEventListener("visibilitychange", onReturn);
  network.addEventListener("online", onReturn);
  return () => {
    page.removeEventListener("visibilitychange", onReturn);
    network.removeEventListener("online", onReturn);
    clearInterval(timer);
  };
}
