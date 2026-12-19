import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import "./LibraryPopover.css";

export function useLibraryPopover() {
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const surface = panel.current;
    function dismiss(event: Event) {
      if (event.target instanceof Node && surface?.contains(event.target))
        return;
      surface?.hidePopover();
    }
    window.addEventListener("resize", dismiss);
    window.addEventListener("scroll", dismiss, true);
    return () => {
      window.removeEventListener("resize", dismiss);
      window.removeEventListener("scroll", dismiss, true);
    };
  }, [open]);

  function close() {
    panel.current?.hidePopover();
    trigger.current?.focus({ preventScroll: true });
  }

  function toggle(initial = "[data-popover-option]:not(:disabled)") {
    const anchor = trigger.current;
    const surface = panel.current;
    if (!anchor || !surface) return;
    if (surface.matches(":popover-open")) return close();
    const { right, top, bottom } = anchor.getBoundingClientRect();
    const below = window.innerHeight - bottom - 12;
    const above = top - 12;
    surface.style.setProperty(
      "--library-popover-left",
      right - Math.min(256, window.innerWidth - 16) + "px",
    );
    surface.style.maxHeight =
      Math.max(80, below < 260 && above > below ? above : below) + "px";
    surface.style.top =
      below < 260 && above > below ? "auto" : bottom + 6 + "px";
    surface.style.bottom =
      below < 260 && above > below
        ? window.innerHeight - top + 6 + "px"
        : "auto";
    surface.showPopover();
    surface.querySelector<HTMLElement>(initial)?.focus({ preventScroll: true });
  }

  function navigate(e: KeyboardEvent<HTMLDivElement>) {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
      return;
    }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
    if (e.target instanceof HTMLInputElement && ["Home", "End"].includes(e.key))
      return;
    const options = [
      ...e.currentTarget.querySelectorAll<HTMLButtonElement>(
        "[data-popover-option]:not(:disabled)",
      ),
    ];
    if (!options.length) return;
    e.preventDefault();
    const index = options.indexOf(document.activeElement as HTMLButtonElement);
    const next =
      e.key === "Home"
        ? 0
        : e.key === "End"
          ? options.length - 1
          : e.key === "ArrowDown"
            ? (index + 1) % options.length
            : index <= 0
              ? options.length - 1
              : index - 1;
    options[next].focus();
  }

  return {
    trigger,
    panel,
    id,
    open,
    close,
    toggle,
    navigate,
    sync: (e: React.ToggleEvent<HTMLDivElement>) =>
      setOpen(e.newState === "open"),
  };
}
