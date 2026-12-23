import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import "./LibraryPopover.css";
import "./base-popovers.css";

const option = "[data-popover-option]:not(:disabled)";
function owned(surface: HTMLElement, selector: string) {
  return [...surface.querySelectorAll<HTMLElement>(selector)].filter(
    (el) =>
      !el.closest("[hidden],[inert]") && el.closest("[popover]") === surface,
  );
}
function hide(surface: HTMLElement | null) {
  if (!surface?.isConnected) return;
  if (typeof surface.hidePopover === "function") surface.hidePopover();
  else surface.removeAttribute("data-popover-open");
}
function place(
  anchor: HTMLElement,
  surface: HTMLElement,
  align: "start" | "end",
) {
  const rect = anchor.getBoundingClientRect();
  const margin = 8,
    gap = 5;
  const viewport = window.visualViewport;
  const width = viewport?.width ?? window.innerWidth,
    height = viewport?.height ?? window.innerHeight;
  const x = viewport?.offsetLeft ?? 0,
    y = viewport?.offsetTop ?? 0;
  const below = y + height - rect.bottom - gap - margin,
    above = rect.top - y - gap - margin;
  const w = surface.offsetWidth || Math.min(256, width - margin * 2);
  const parent = anchor.closest("[popover]")?.getBoundingClientRect();
  const right = parent && parent.right + gap + w <= x + width - margin;
  const left = parent && parent.left - gap - w >= x + margin;
  const side = parent && (right || left);
  const preferred =
    parent && side
      ? right
        ? parent.right + gap
        : parent.left - gap - w
      : align === "start"
        ? rect.left
        : rect.right - w;
  const px =
    Math.max(x + margin, Math.min(x + width - margin - w, preferred)) + "px";
  surface.style.setProperty("--library-popover-left", px);
  surface.style.left = px;
  const up =
    !side &&
    below < Math.min(260, surface.scrollHeight || 260) &&
    above > below;
  // A tall property editor may cover its trigger on short screens. Keep the
  // action list together when there is enough room in the viewport.
  const useViewport = side || (surface.classList.contains("prop-settings") &&
    surface.scrollHeight > Math.max(above, below));
  const limit = useViewport ? height - margin * 2 : up ? above : below;
  surface.style.maxHeight = Math.max(48, limit) + "px";
  const h = surface.offsetHeight;
  const desired = side ? rect.top : up ? rect.top - gap - h : rect.bottom + gap;
  surface.style.top =
    Math.max(y + margin, Math.min(desired, y + height - margin - h)) + "px";
  surface.style.bottom = "auto";
}
export function useLibraryPopover(align: "start" | "end" = "end") {
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const first = useRef(option);
  const phrase = useRef({ value: "", at: 0 });
  useLayoutEffect(() => {
    const surface = panel.current,
      anchor = trigger.current;
    if (!open || !surface || !anchor) return;
    const position = () => place(anchor, surface, align);
    position();
    const initial =
      owned(surface, first.current)[0] ??
      owned(surface, option)[0] ??
      owned(surface, "input:not(:disabled),button:not(:disabled)")[0];
    if (!initial) surface.tabIndex = -1;
    (initial ?? surface).focus({ preventScroll: true });
    if (initial) initial.scrollIntoView?.({ block: "nearest" });
    const observer =
      typeof ResizeObserver === "function"
        ? new ResizeObserver(position)
        : undefined;
    observer?.observe(surface);
    observer?.observe(anchor);
    window.addEventListener("resize", position);
    window.visualViewport?.addEventListener("resize", position);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", position);
      window.visualViewport?.removeEventListener("resize", position);
    };
  }, [open, align]);
  useEffect(() => {
    if (!open) return;
    const surface = panel.current,
      anchor = trigger.current;
    const openedAt = anchor?.getBoundingClientRect();
    function dismiss(event: Event) {
      // Scrolling a cell into view can dispatch a queued scroll event after
      // the click. Dismiss only when scrolling actually moved the trigger.
      if (event.type === "scroll" && openedAt && anchor?.isConnected) {
        const now = anchor.getBoundingClientRect();
        if (now.left === openedAt.left && now.top === openedAt.top) return;
      }
      if (
        event.target instanceof window.Node &&
        (surface?.contains(event.target) || anchor?.contains(event.target))
      )
        return;
      hide(surface);
      setOpen(false);
    }
    function escape(e: globalThis.KeyboardEvent) {
      if (
        e.key !== "Escape" ||
        e.defaultPrevented ||
        e.isComposing ||
        !(e.target instanceof window.Element) ||
        e.target.closest("[popover]") !== surface
      )
        return;
      e.preventDefault();
      e.stopPropagation();
      close();
    }
    // Safari focuses the surrounding contenteditable on button presses. Keep
    // focus inside until the click has run, including a nested option picker.
    function keepFocus(event:MouseEvent){
      if(event.button!==0||!(event.target instanceof window.Element))return;
      const control=event.target.closest("button,summary");
      if(!control||control.closest("[popover]")!==surface||control.closest("[draggable=true]"))return;
      event.preventDefault();
      if(control instanceof HTMLElement)control.focus({preventScroll:true});
    }
    surface?.addEventListener("mousedown",keepFocus,true);
    window.addEventListener("scroll", dismiss, true);
    document.addEventListener("focusin", dismiss, true);
    document.addEventListener("pointerdown", dismiss, true);
    document.addEventListener("keydown", escape);
    return () => {
      surface?.removeEventListener("mousedown",keepFocus,true);
      window.removeEventListener("scroll", dismiss, true);
      document.removeEventListener("focusin", dismiss, true);
      document.removeEventListener("pointerdown", dismiss, true);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  function close() {
    hide(panel.current);
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }

  function toggle(initial = option) {
    const anchor = trigger.current;
    const surface = panel.current;
    if (!anchor || !surface) return;
    if (open) return close();
    first.current = initial;
    phrase.current = { value: "", at: 0 };
    if (typeof surface.showPopover === "function") surface.showPopover();
    else surface.setAttribute("data-popover-open", "");
    place(anchor, surface, align);
    setOpen(true);
  }
  function navigate(e: KeyboardEvent<HTMLDivElement>) {
    if (e.nativeEvent.isComposing || e.defaultPrevented) return;
    const target = e.target as HTMLElement;
    if (target.closest("[popover]") !== e.currentTarget) return;
    const typing = target.matches(
      "input,textarea,select,[contenteditable=true]",
    );
    const nested = trigger.current?.closest("[popover]");
    if (e.key === "Escape" || (!typing && nested && e.key === "ArrowLeft")) {
      e.preventDefault();
      e.stopPropagation();
      close();
      return;
    }
    if (
      !typing &&
      e.key === "ArrowRight" &&
      target.matches('button[aria-haspopup="dialog"][aria-expanded="false"]')
    ) {
      e.preventDefault();
      e.stopPropagation();
      target.click();
      return;
    }
    if (
      e.altKey ||
      e.ctrlKey ||
      e.metaKey ||
      target.matches(
        "textarea,select,input[type=number],input[type=date],input[type=time]",
      )
    )
      return;
    if (typing && ["Home", "End"].includes(e.key)) return;
    const options = owned(e.currentTarget, option);
    if (!options.length) return;
    const index = options.indexOf(document.activeElement as HTMLElement);
    let next: number;
    if (e.key === "Home") next = 0;
    else if (e.key === "End") next = options.length - 1;
    else if (e.key === "ArrowDown") next = (index + 1) % options.length;
    else if (e.key === "ArrowUp")
      next = index <= 0 ? options.length - 1 : index - 1;
    else if (!typing && e.key.length === 1 && e.key.trim()) {
      const now = Date.now(),
        normalize = (s: string) =>
          s
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .toLowerCase();
      const value =
        (now - phrase.current.at < 650 ? phrase.current.value : "") +
        normalize(e.key);
      phrase.current = { value, at: now };
      next = options.findIndex((el) =>
        normalize(el.textContent?.trim() ?? "").startsWith(value),
      );
      if (next < 0) return;
    } else return;
    e.preventDefault();
    e.stopPropagation();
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
    sync: (e: React.ToggleEvent<HTMLDivElement>) => {
      if (e.target === e.currentTarget) setOpen(e.newState === "open");
    },
  };
}
