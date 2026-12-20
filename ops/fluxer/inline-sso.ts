// QA experiment. The parent coordinates a disposable frame. Only the original
// Fluxer window can read the same-origin result. No code or token on the bus.
export async function inlineSso(
  authorizationUrl: string,
  state: string | null,
  replace: (url: URL) => void,
): Promise<boolean> {
  const config = (globalThis as { __ORGMAP_FLUXER_CONFIG__?: {
    inline?: boolean; shell: string; client: string;
  } }).__ORGMAP_FLUXER_CONFIG__;
  if (!config?.inline || config.client !== location.origin || !state ||
      parent === window || !/^orgmap-guild-[1-9]\d{15,19}$/.test(window.name)) return false;
  const request = new URL(authorizationUrl);
  if (request.origin !== config.shell || request.pathname !== "/orgmap-oidc" ||
      request.username || request.password || request.hash ||
      request.searchParams.getAll("state").length !== 1 ||
      request.searchParams.get("state") !== state) return false;
  const initial = location.href;
  return new Promise<boolean>((resolve, reject) => {
    const { port1, port2 } = new MessageChannel();
    let started = false;
    const finish = (ok?: boolean) => {
      clearTimeout(timer);
      window.removeEventListener("pagehide", cancel);
      port1.postMessage("close");
      port1.close();
      if (ok === undefined) reject(new Error("SSO interrompido"));
      else resolve(ok);
    };
    const cancel = () => finish();
    window.addEventListener("pagehide", cancel, {once:true});
    // No authorization starts before both parties agree to use this path.
    let timer = setTimeout(() => finish(false), 500);
    port1.onmessage = ({data}) => {
      if (location.href !== initial) return cancel();
      if (!started) {
        if (data !== "ready") return finish(false);
        started = true;
        clearTimeout(timer);
        timer = setTimeout(cancel, 12000);
        port1.postMessage(request.search);
        return;
      }
      if (!Number.isInteger(data) || data < 0 || data >= parent.length) return cancel();
      try {
        const target = new URL(parent.frames[data].location.href);
        if (target.origin !== location.origin || target.pathname !== "/orgmap-sso-result" ||
            target.search) return cancel();
        const callback = new URL("/auth/sso/callback", location.origin);
        callback.search = target.hash.slice(1);
        const params = callback.searchParams;
        if (params.getAll("state").length !== 1 || params.get("state") !== state ||
            params.getAll("code").length !== 1 || !params.get("code") ||
            [...params.keys()].some(k => k !== "code" && k !== "state")) return cancel();
        replace(callback);
        finish(true);
      } catch {
        cancel();
      }
    };
    parent.postMessage("orgmap:inline-sso", config.shell, [port2]);
  });
}
