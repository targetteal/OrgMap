// Local experiment only. The temporary sibling never receives chat data.
// The result is read by Fluxer under the browser's same-origin policy.
export function listenForInlineSso(frame: HTMLIFrameElement, origin: string) {
  let discard: (() => void) | undefined;
  const active = () =>
    frame.isConnected &&
    frame.dataset.orgmapSso === "ready" &&
    /^orgmap-guild-[1-9]\d{15,19}$/.test(frame.name);
  function receive(event: MessageEvent) {
    if (
      event.data !== "orgmap:inline-sso" ||
      event.origin !== origin ||
      !active() ||
      !event.source ||
      event.source !== frame.contentWindow ||
      event.ports.length !== 1 ||
      discard
    )
      return;
    const port = event.ports[0];
    const helper = document.createElement("iframe");
    helper.hidden = true;
    helper.inert = true;
    helper.referrerPolicy = "no-referrer";
    helper.name = frame.name;
    helper.dataset.orgmapSso = "ready";
    helper.dataset.orgmapInline = "1";
    const timer = window.setTimeout(close, 13000);
    function close() {
      window.clearTimeout(timer);
      helper.onload = null;
      helper.remove();
      port.close();
      discard = undefined;
    }
    discard = close;
    helper.onload = () => {
      if (!active() || helper.name !== frame.name) return close();
      // The GET page and a denied POST are both on our own origin.
      if (helper.contentDocument) {
        if (helper.contentDocument.querySelector("form")) return;
        port.postMessage("denied");
        return close();
      }
      for (let i = 0; i < window.length; i++) {
        if (window.frames[i] === helper.contentWindow) {
          port.postMessage(i);
          return;
        }
      }
      close();
    };
    port.onmessage = ({ data }) => {
      if (
        !active() ||
        helper.isConnected ||
        typeof data !== "string" ||
        !data.startsWith("?") ||
        data.length > 4000 ||
        data.includes("#")
      )
        return close();
      helper.src = "/orgmap-oidc-inline" + data;
      document.body.appendChild(helper);
    };
    port.postMessage("ready");
  }
  window.addEventListener("message", receive);
  return () => {
    window.removeEventListener("message", receive);
    discard?.();
  };
}
