import { get } from "node:https";
import { readFile } from "node:fs/promises";
import { localFluxerHost } from "../../server/integration/fluxer-local.js";
import { loadFluxerInstallation } from "../../server/integration/config.js";

// No browser cookies or client secrets are needed for discovery.
async function discover(issuer: string, ca: Buffer) {
  return new Promise<boolean>((resolve) => {
    const req = get(
      issuer + "/.well-known/openid-configuration",
      { ca, timeout: 4500 },
      (res) => {
        let raw = "";
        res.setEncoding("utf8");
        res.on("data", (part) => {
          raw += part;
          if (raw.length > 65536) res.destroy();
        });
        res.on("error", () => resolve(false));
        res.on("close", () => {
          if (!res.complete) resolve(false);
        });
        res.on("end", () => {
          try {
            const doc = JSON.parse(raw);
            resolve(
              res.statusCode === 200 &&
                doc.issuer === issuer &&
                doc.authorization_endpoint === issuer + "/authorize" &&
                doc.token_endpoint === issuer + "/token" &&
                doc.jwks_uri === issuer + "/jwks" &&
                doc.code_challenge_methods_supported?.includes("S256") === true,
            );
          } catch {
            resolve(false);
          }
        });
      },
    );
    req.on("timeout", () => req.destroy());
    req.on("error", () => resolve(false));
  });
}

async function check() {
  const env = process.env;
  const org = process.argv[2];
  if (!org || org !== env.ORGMAP_FLUXER_ORG) return "ORGANIZATION_REQUIRED";
  if (!env.ORGMAP_FLUXER_CONFIG) return "DISABLED";
  const shell = env.VITE_FLUXER_SHELL!;
  const client = env.VITE_FLUXER_URL!;
  const host = await localFluxerHost(shell, env);
  if (!host) return "DISABLED";
  const bridge = await loadFluxerInstallation(host.privateFile, org, client);
  if (process.argv[3] === "--config-only") return "CONFIG_VALID";
  const response = await fetch(client + "/orgmap-ready", {
    headers: { origin: shell },
    redirect: "error",
    signal: AbortSignal.timeout(5500),
  });
  if (
    response.status !== 204 ||
    response.headers.get("access-control-allow-origin") !== shell
  )
    return "PROXY_OR_ORIGIN_UNAVAILABLE";
  const home = await fetch(client + "/", {
    redirect: "error",
    signal: AbortSignal.timeout(5500),
  });
  await home.body?.cancel();
  const ancestors = home.headers
    .get("content-security-policy")
    ?.split(";")
    .find((rule) => rule.trim().startsWith("frame-ancestors "))
    ?.trim();
  if (
    !home.ok ||
    home.headers.get("x-orgmap-fluxer") !== "fork" ||
    ancestors !== "frame-ancestors " + shell
  )
    return "FORK_OR_FRAME_POLICY_INVALID";
  if (
    !(await discover(
      env.ORGMAP_FLUXER_ISSUER!,
      await readFile(env.ORGMAP_FLUXER_CA!),
    ))
  )
    return "CHECK_ISSUER_TLS_AND_DISCOVERY";
  const recipients = await bridge.diagnose();
  console.log(JSON.stringify({ recipients }));
  return recipients.every((r) => r.state === "READY" || r.state === "PARTIAL")
    ? "REMOTE_BINDINGS_VALID"
    : "CHECK_BINDINGS";
}
const state = await check().catch((error) => {
  const safe = [
    "FLUXER_INSTALLATION_INVALID",
    "FLUXER_ORIGINS_INVALID",
    "FLUXER_CA_REQUIRED",
  ];
  return safe.includes(error?.message)
    ? error.message
    : "CHECK_LOCAL_SERVICES_AND_CA";
});
console.log(state);
if (!["DISABLED", "CONFIG_VALID", "REMOTE_BINDINGS_VALID"].includes(state))
  process.exitCode = 1;
