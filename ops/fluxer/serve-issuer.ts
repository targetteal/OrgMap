import { readFile, lstat } from "node:fs/promises";
import { resolve } from "node:path";
import { createLocalIssuer } from "./issuer.js";
import { loadFluxerInstallation } from "../../server/integration/config.js";
import { localFluxerHost } from "../../server/integration/fluxer-local.js";

async function start() {
  const env = process.env;
  // Local development listens on loopback only. Containers opt in explicitly.
  const host = env.ORGMAP_FLUXER_ISSUER_HOST ?? "127.0.0.1";
  if (!["127.0.0.1", "0.0.0.0"].includes(host)) throw Error();
  const local = env.ORGMAP_FLUXER_CONFIG
    ? await localFluxerHost(env.VITE_FLUXER_SHELL!, env)
    : undefined;
  const configuration = env.ORGMAP_FLUXER_ACTIVE_CONFIG || local?.privateFile;
  const api = env.ORGMAP_FLUXER_API_ORIGIN
    ? env.ORGMAP_FLUXER_API_ORIGIN
    : /^\d{4,5}$/.test(env.ORGMAP_FLUXER_API_PORT ?? "")
      ? "http://127.0.0.1:" + env.ORGMAP_FLUXER_API_PORT
      : "";
  const issuer = env.ORGMAP_FLUXER_ISSUER!;
  let defaultPort = "";
  try {
    defaultPort = new URL(issuer).port;
  } catch {
    throw Error();
  }
  const port = env.ORGMAP_FLUXER_ISSUER_PORT || defaultPort;
  if (
    !configuration ||
    !env.ORGMAP_FLUXER_TLS_DIR ||
    !env.ORGMAP_FLUXER_CLIENT_ID ||
    !api ||
    !/^\d{4,5}$/.test(port) ||
    Number(port) < 1024 ||
    Number(port) > 65535
  )
    throw Error();
  const privateDir = resolve(env.ORGMAP_FLUXER_TLS_DIR);
  for (const name of ["server.key", "client-secret"]) {
    const meta = await lstat(resolve(privateDir, name));
    if (
      !meta.isFile() ||
      meta.mode & 0o077 ||
      meta.size > 65536 ||
      (process.getuid && process.getuid() !== meta.uid)
    )
      throw Error();
  }
  const organizationId = env.ORGMAP_FLUXER_ORG!;
  const client = env.VITE_FLUXER_URL!;
  const server = await createLocalIssuer({
    organizationId,
    issuer,
    privateDir,
    api,
    clientId: env.ORGMAP_FLUXER_CLIENT_ID,
    clientSecret: (
      await readFile(resolve(privateDir, "client-secret"), "utf8")
    ).trim(),
    redirectUri: client + "/auth/sso/callback",
    allowInternalApi: env.ORGMAP_FLUXER_ALLOW_INTERNAL_API === "1",
    bridge: await loadFluxerInstallation(configuration, organizationId, client),
  });
  server.once("error", () => {
    console.error("FLUXER_ISSUER_UNAVAILABLE");
    process.exitCode = 1;
  });
  server.listen(Number(port), host, () => console.log("FLUXER_ISSUER_READY"));
}
start().catch(() => {
  console.error("FLUXER_ISSUER_INVALID");
  process.exitCode = 1;
});
