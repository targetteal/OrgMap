import { CircleHelp } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import "./field-help.css";

function placeTip(trigger: HTMLElement, tip: HTMLElement) {
  const anchor = trigger.getBoundingClientRect();
  const viewport = document.documentElement;
  const edge = 8;
  const gap = 5;
  const left = Math.max(edge, Math.min(anchor.left, viewport.clientWidth - tip.offsetWidth - edge));
  const below = anchor.bottom + gap;
  const top = below + tip.offsetHeight <= viewport.clientHeight - edge
    ? below : Math.max(edge, anchor.top - tip.offsetHeight - gap);
  tip.style.left = left + "px";
  tip.style.top = top + "px";
}

export function HelpTip({ id, topic, children }: { id?: string; topic: string; children: ReactNode }) {
  const uid = useId();
  const tipId = id ?? uid + "-help";
  const trigger = useRef<HTMLButtonElement>(null);
  const tip = useRef<HTMLSpanElement>(null);
  const pinned = useRef(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [shown, setShown] = useState(false);

  useEffect(() => () => clearTimeout(closeTimer.current), []);
  useEffect(() => {
    if (!shown) return;
    function followTrigger() {
      if (trigger.current && tip.current?.matches(":popover-open")) placeTip(trigger.current, tip.current);
    }
    window.addEventListener("scroll", followTrigger, true);
    window.addEventListener("resize", followTrigger);
    return () => {
      window.removeEventListener("scroll", followTrigger, true);
      window.removeEventListener("resize", followTrigger);
    };
  }, [shown]);

  function open() {
    clearTimeout(closeTimer.current);
    if (!trigger.current || !tip.current || tip.current.matches(":popover-open")) return;
    tip.current.showPopover();
    placeTip(trigger.current, tip.current);
  }

  function close() {
    clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(() => {
      if (!pinned.current && document.activeElement !== trigger.current) tip.current?.hidePopover();
    }, 160);
  }

  return (
    <span className="formal-help-tip">
      <button ref={trigger} type="button" className="formal-help-trigger"
        aria-label={"Ajuda sobre " + topic} aria-describedby={tipId} aria-expanded={shown} popoverTarget={tipId}
        onFocus={open} onBlur={close}
        onPointerEnter={(event) => { if (event.pointerType === "mouse") open(); }}
        onPointerLeave={close}
        onClick={(event) => {
          event.preventDefault();
          if (pinned.current && tip.current?.matches(":popover-open")) {
            pinned.current = false;
            tip.current.hidePopover();
          } else {
            pinned.current = true;
            open();
          }
        }}>
        <CircleHelp size={15} aria-hidden="true" />
      </button>
      <span ref={tip} id={tipId} className="formal-help-panel" role="tooltip" popover="auto"
        onPointerEnter={() => clearTimeout(closeTimer.current)} onPointerLeave={close}
        onToggle={(event) => {
          setShown(event.newState === "open");
          if (event.newState === "closed") pinned.current = false;
        }}>
        {children}
      </span>
    </span>
  );
}

export function FieldHelp({ label, help, checkbox, children }: {
  label: string;
  help: string;
  checkbox?: boolean;
  children: (attrs: { id: string; "aria-describedby": string }) => ReactNode;
}) {
  const id = useId();
  const helpId = id + "-help";
  const control = children({ id, "aria-describedby": helpId });
  return (
    <div className="formal-help-field">
      <div className="formal-help-label">
        <label htmlFor={id}>{checkbox && control}{label}</label>
        <HelpTip id={helpId} topic={label}>{help}</HelpTip>
      </div>
      {!checkbox && control}
    </div>
  );
}
