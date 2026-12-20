// Only the verified, static srcdoc can be prepared. The engine waits for
// native-init and a MessagePort, both owned exclusively by the mounted editor.
type Host = HTMLElement & {
  moveBefore?: (node: Node, reference: Node | null) => void;
};

function blankFrame(html: string) {
  const frame = document.createElement("iframe");
  frame.setAttribute("sandbox", "allow-scripts");
  frame.srcdoc = html;
  return frame;
}

export function drawingFrames(load: () => Promise<string>) {
  type Slot = {
    frame?: HTMLIFrameElement;
    loaded: boolean;
    release: () => void;
  };
  let pending: Slot | undefined;

  function warm() {
    if (pending || typeof document === "undefined" || document.hidden) return;
    if (!(document.body as Host | null)?.moveBefore) {
      void load().catch(() => {});
      return;
    }

    const timeout = window.setTimeout(discard, 5000);
    const slot: Slot = {
      loaded: false,
      release() {
        pending = undefined;
        window.clearTimeout(timeout);
        window.removeEventListener("pagehide", discard);
        document.removeEventListener("visibilitychange", discard);
      },
    };
    function discard() {
      if (pending !== slot) return;
      slot.release();
      slot.frame?.remove();
    }
    pending = slot;
    window.addEventListener("pagehide", discard);
    document.addEventListener("visibilitychange", discard);
    void load()
      .then((html) => {
        if (pending !== slot) return;
        const frame = (slot.frame = blankFrame(html));
        frame.hidden = frame.inert = true;
        frame.onload = () => {
          slot.loaded = true;
        };
        document.body.append(frame);
      })
      .catch(discard);
  }

  function mount(
    host: Host,
    html: string,
    onLoad: (frame: HTMLIFrameElement) => void,
  ) {
    const slot = pending;
    slot?.release();
    const frame = slot?.frame;
    if (frame) {
      if (
        host.moveBefore &&
        frame.parentNode === document.body &&
        frame.hidden &&
        frame.inert &&
        frame.getAttribute("sandbox") === "allow-scripts" &&
        frame.srcdoc === html
      ) {
        try {
          // appendChild would reload the document and lose the preparation.
          host.moveBefore(frame, null);
        } catch {
          frame.remove();
        }
        if (host.contains(frame)) {
          frame.hidden = frame.inert = false;
          frame.title = "Editor nativo do Freero";
          frame.onload = () => onLoad(frame);
          if (slot.loaded) onLoad(frame);
          return;
        }
      }
      frame.remove();
    }
    const fresh = blankFrame(html);
    fresh.title = "Editor nativo do Freero";
    fresh.onload = () => onLoad(fresh);
    host.append(fresh);
  }

  return { warm, mount };
}
