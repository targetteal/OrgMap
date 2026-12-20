import { useEffect, useRef, useSyncExternalStore } from "react";
// The chat client chooses its own mobile UI below 768 CSS pixels. Reserve
// that much space before docking either the icon rail or the full sidebar.
// Opening a drawer must not change the width used for that decision.
export function navigationLayout(width: number, channels: boolean) {
  if (width < 768) return "phone";
  if (channels && width < 768 + 72) return "drawer";
  if (channels && width < 768 + 256) return "rail";
  return "desktop";
}

function subscribeLayout(update: () => void) {
  window.addEventListener("resize", update);
  return () => window.removeEventListener("resize", update);
}

/** Closed off-canvas navigation is inert; the open mobile menu is a focus boundary. */
export function useMobileNavigation(
  open: boolean,
  onClose: () => void,
  channels = false,
) {
  const layout = useSyncExternalStore(
    subscribeLayout,
    () => navigationLayout(window.innerWidth, channels),
    () => "desktop" as const,
  );
  const narrow = layout === "phone" || layout === "drawer";
  const overlay = narrow || layout === "rail";
  const sidebarRef = useRef<HTMLElement>(null),
    openerRef = useRef<HTMLElement | null>(null),
    closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!overlay || !open) return;
    const panel = sidebarRef.current;
    if (!panel) return;
    const prior =
      openerRef.current ?? (document.activeElement as HTMLElement | null);
    const controls = () =>
      [
        ...panel.querySelectorAll<HTMLElement>(
          'button:not([disabled]),a[href],summary,[tabindex="0"]',
        ),
      ].filter(
        (element) =>
          element.getClientRects().length > 0 && !element.closest("[inert]"),
      );
    controls()[0]?.focus();
    const keydown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (event.key === "Escape") {
        event.preventDefault();
        closeRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const items = controls(),
        first = items[0],
        last = items.at(-1);
      if (!first || !last) return;
      if (
        event.shiftKey &&
        (document.activeElement === first || document.activeElement === panel)
      ) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    panel.addEventListener("keydown", keydown);
    return () => {
      panel.removeEventListener("keydown", keydown);
      queueMicrotask(() => {
        if (prior?.isConnected && !prior.closest("[inert]"))
          prior.focus({ preventScroll: true });
      });
    };
  }, [overlay, open]);
  return {
    layout,
    narrow,
    overlay,
    modalOpen: overlay && open,
    sidebarRef,
    openerRef,
  };
}
