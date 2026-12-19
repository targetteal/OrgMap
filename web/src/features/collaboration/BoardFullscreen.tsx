import { Maximize, Minimize } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import "./BoardFullscreen.css";

// Keep the shell, its dialogs and the live editors in the same DOM tree.
// Only the person who requested fullscreen can enter it.
export function BoardFullscreen({
  notify,
}: {
  notify: (message: string) => void;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [active, setActive] = useState(false);
  const [pending, setPending] = useState(false);
  useEffect(() => {
    const shell = trigger.current?.closest(".co-shell");
    if (!shell) return;
    let wasActive = false;
    const changed = () => {
      const current = document.fullscreenElement === shell;
      setActive(current);
      if (wasActive && !current && document.activeElement === document.body)
        trigger.current?.focus({ preventScroll: true });
      wasActive = current;
    };
    changed();
    document.addEventListener("fullscreenchange", changed);
    return () => {
      document.removeEventListener("fullscreenchange", changed);
      if (document.fullscreenElement === shell)
        void document.exitFullscreen().catch(() => {});
    };
  }, []);
  if (typeof document === "undefined" || !document.fullscreenEnabled)
    return null;
  const title = active ? "Sair da tela cheia" : "Quadro em tela cheia";
  async function toggle() {
    const shell = trigger.current?.closest(".co-shell");
    if (!shell || pending) return;
    setPending(true);
    try {
      if (document.fullscreenElement === shell) await document.exitFullscreen();
      else {
        await shell.requestFullscreen();
        if (!trigger.current && document.fullscreenElement === shell)
          await document.exitFullscreen();
      }
    } catch {
      notify("O navegador não permitiu mudar a tela cheia.");
    } finally {
      setPending(false);
    }
  }
  return (
    <button
      type="button"
      ref={trigger}
      className="board-fullscreen"
      aria-label={title}
      title={title}
      disabled={pending}
      onClick={toggle}
    >
      {active ? <Minimize size={17} /> : <Maximize size={17} />}
    </button>
  );
}
