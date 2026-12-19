import {
  useEffect,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  useMemo,
} from "react";

export function useRailPreference(
  account: string | undefined,
  org: string,
  focused: boolean,
) {
  const key =
    account && org
      ? JSON.stringify([
          "mare.navigation",
          account,
          org,
          focused ? "studio" : "workspace",
        ])
      : "";
  const [choice, setChoice] = useState<{ key: string; expanded: boolean }>();
  function read() {
    try {
      const saved = key ? localStorage.getItem(key) : null;
      return saved === null ? !focused : saved === "open";
    } catch {
      return !focused;
    }
  }
  const expanded = useMemo(
    () => (choice?.key === key ? choice.expanded : read()),
    [choice, key, focused],
  );
  useEffect(() => {
    const update = (event: StorageEvent) => {
      if (event.key === key) setChoice({ key, expanded: read() });
    };
    window.addEventListener("storage", update);
    return () => window.removeEventListener("storage", update);
  }, [key]);
  return {
    expanded,
    toggle() {
      setChoice({ key, expanded: !expanded });
      try {
        if (key) localStorage.setItem(key, expanded ? "compact" : "open");
      } catch {
        /* session only */
      }
    },
  };
}

export function moveRailFocus(event: ReactKeyboardEvent<HTMLElement>) {
  if (
    event.altKey ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.defaultPrevented
  )
    return;
  if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
  const buttons = Array.from(
    event.currentTarget.querySelectorAll<HTMLButtonElement>(
      "button.nav-item:not(:disabled)",
    ),
  ).filter((b) => b.getClientRects().length);
  const i = buttons.indexOf(event.target as HTMLButtonElement);
  if (i === -1) return;
  const index =
    event.key === "Home"
      ? 0
      : event.key === "End"
        ? buttons.length - 1
        : (i + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) %
          buttons.length;
  event.preventDefault();
  buttons[index].focus();
}

export function RailHint() {
  const [hint, setHint] = useState<{
    text: string;
    left: number;
    top: number;
  }>();
  useEffect(() => {
    function clear() {
      setHint(undefined);
    }
    function show(e: Event) {
      const item =
        e.target instanceof Element
          ? e.target.closest<HTMLElement>(
              ".secondary-collapsed .mare-sidebar button.nav-item",
            )
          : null;
      if (!item || window.innerWidth < 768 || !item.title) {
        clear();
        return;
      }
      const rect = item.getBoundingClientRect();
      setHint({
        text: item.title,
        left: rect.right + 13,
        top: rect.top + rect.height / 2,
      });
    }
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape") clear();
    }
    document.addEventListener("pointerover", show);
    document.addEventListener("focusin", show);
    document.addEventListener("keydown", escape);
    document.addEventListener("click", clear);
    document.addEventListener("scroll", clear, true);
    window.addEventListener("resize", clear);
    return () => {
      document.removeEventListener("pointerover", show);
      document.removeEventListener("focusin", show);
      document.removeEventListener("keydown", escape);
      document.removeEventListener("click", clear);
      document.removeEventListener("scroll", clear, true);
      window.removeEventListener("resize", clear);
    };
  }, []);
  return hint ? (
    <span
      aria-hidden
      className="mare-rail-hint"
      style={{ left: hint.left, top: hint.top }}
    >
      {hint.text}
    </span>
  ) : null;
}
