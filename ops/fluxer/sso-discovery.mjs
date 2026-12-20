import http from "node:http";
import https from "node:https";

// Do not expose a standalone password prompt when the provider is disabled.
export function supportsOrgMapLogin(discovery, client) {
  return discovery?.sso?.enabled === true &&
    discovery.sso.redirect_uri === client + "/auth/sso/callback";
}

// One instance per proxy. Only the public provider configuration is probed,
// never a user's identity, session, channel list or permission to use a room.
export function createReadinessHandler({
  shell, client, upstream, headers, timeoutMs = 3500, now = () => performance.now(),
}) {
  const endpoint = new URL("/.well-known/fluxer", upstream);
  const transport = endpoint.protocol === "https:" ? https : http;
  let readyUntil = 0;
  let pending;

  async function probe() {
    // Use fixed deployment headers, not browser cookies or authorization.
    // The same deadline covers connection, response headers and body.
    const signal = AbortSignal.timeout(timeoutMs);
    const response = await new Promise((resolve, reject) => {
      transport.get(endpoint, {
        headers: { ...headers, "accept-encoding": "identity" },
        signal,
      }, resolve).on("error", reject);
    });
    if (response.statusCode !== 200 || !response.headers["content-type"]?.toLowerCase().includes("json")) {
      response.destroy();
      return 503;
    }
    const chunks = [];
    let bytes = 0;
    for await (const chunk of response) {
      bytes += chunk.length;
      if (bytes > 1_048_576) return 503;
      chunks.push(chunk);
    }
    const discovery = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!supportsOrgMapLogin(discovery, client)) return 409;
    readyUntil = now() + 2000;
    return 204;
  }

  function statusForInstance() {
    if (now() < readyUntil) return 204;
    pending ??= probe()
      .catch(() => 503)
      .finally(() => { pending = undefined; });
    return pending;
  }

  return async (req, res) => {
    if (req.headers.origin !== shell)
      return res.writeHead(403, { "cache-control": "no-store" }).end();
    const status = await statusForInstance();
    if (!res.destroyed && !res.writableEnded)
      res.writeHead(status, {
        "access-control-allow-origin": shell,
        "cache-control": "no-store",
      }).end();
  };
}
