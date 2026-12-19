// Idempotent zero-touch bootstrap for an OrgMap-managed Fluxer instance.
// Runs inside the Fluxer image (same UID as fluxerd) with access to the private
// operator Unix socket (/run/fluxer/operator.sock). Never triggers Altcha or
// interactive setup wizards.
import http from "node:http";
import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

const SOCKET_PATH = process.env.FLUXER_OPERATOR_SOCKET || "/run/fluxer/operator.sock";
const FLUXER_API = (process.env.ORGMAP_FLUXER_API_URL || "http://fluxer:8080").replace(/\/+$/, "");
const OUTPUT_FILE = process.env.ORGMAP_FLUXER_CREDENTIALS_FILE || "/var/lib/fluxer-orgmap/fluxer-service.json";
const OIDC_CLIENT_ID = process.env.ORGMAP_FLUXER_CLIENT_ID || "orgmap-fluxer";
const OIDC_CLIENT_SECRET = process.env.ORGMAP_FLUXER_OIDC_SECRET || "";
const SERVICE_USERNAME = process.env.ORGMAP_FLUXER_SERVICE_USERNAME || "orgmap_system";
const WAIT_TIMEOUT_MS = Number(process.env.ORGMAP_FLUXER_BOOTSTRAP_TIMEOUT_MS || 90_000);

if (OIDC_CLIENT_SECRET.length < 32) {
  console.error("ORGMAP_FLUXER_OIDC_SECRET must be at least 32 characters.");
  process.exit(1);
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function operatorRequest(method, path, body) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const headers = {
      host: "localhost",
      "x-fluxer-operator-client": "fluxerd",
      "x-fluxer-operator-host-user": "orgmap-bootstrap",
    };
    if (payload !== undefined) {
      headers["content-type"] = "application/json";
      headers["content-length"] = Buffer.byteLength(payload);
    }
    const req = http.request(
      { socketPath: SOCKET_PATH, method, path, headers, timeout: 10_000 },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          let json = null;
          try { json = text ? JSON.parse(text) : null; } catch {}
          resolve({ status: res.statusCode ?? 0, text, json });
        });
      },
    );
    req.on("error", reject);
    req.on("timeout", () => req.destroy(new Error("OPERATOR_SOCKET_TIMEOUT")));
    if (payload !== undefined) req.write(payload);
    req.end();
  });
}

async function apiRequest(method, path, { auth, body } = {}) {
  const headers = {};
  if (auth) headers["authorization"] = auth;
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(FLUXER_API + path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch {}
  return { status: res.status, text, json };
}

async function waitForFluxerReady() {
  const deadline = Date.now() + WAIT_TIMEOUT_MS;
  let lastErr = "not ready";
  while (Date.now() < deadline) {
    try {
      const wellKnown = await apiRequest("GET", "/.well-known/fluxer");
      if (wellKnown.status === 200) {
        const op = await operatorRequest("GET", "/api/v1/admin/users?limit=1");
        if (op.status === 200) return;
        lastErr = `operator socket HTTP ${op.status}`;
      } else {
        lastErr = `well-known HTTP ${wellKnown.status}`;
      }
    } catch (err) {
      lastErr = err instanceof Error ? err.message : String(err);
    }
    await sleep(1000);
  }
  throw new Error(`Fluxer did not become ready within ${WAIT_TIMEOUT_MS}ms (${lastErr})`);
}

async function existingCredentialsValid() {
  let raw;
  try {
    raw = JSON.parse(await readFile(OUTPUT_FILE, "utf8"));
  } catch {
    return null;
  }
  if (!raw?.serviceUserId || !raw?.adminApiKey || !raw?.sessionToken) return null;
  if (raw.oidcClientId !== OIDC_CLIENT_ID || raw.oidcClientSecret !== OIDC_CLIENT_SECRET) {
    return null;
  }
  try {
    const me = await apiRequest("GET", "/api/v1/users/@me", { auth: raw.sessionToken });
    const adminCheck = await apiRequest("GET", "/api/v1/admin/guilds?limit=1", {
      auth: `Admin ${raw.adminApiKey}`,
    });
    if (me.status === 200 && adminCheck.status === 200) {
      return raw;
    }
  } catch {}
  return null;
}

async function ensureServiceUser() {
  // Search existing users via operator socket
  const search = await operatorRequest(
    "GET",
    `/api/v1/admin/users?query=${encodeURIComponent(SERVICE_USERNAME)}&limit=25`,
  );
  if (search.status === 200) {
    const list = search.json?.users ?? search.json?.items ?? (Array.isArray(search.json) ? search.json : []);
    const found = list.find((u) => u?.username === SERVICE_USERNAME && typeof u?.id === "string");
    if (found) {
      // Ensure wildcard admin ACL is present
      await operatorRequest("PUT", `/api/v1/admin/users/${found.id}/acls`, { acls: ["*"] }).catch(() => {});
      return found.id;
    }
  }
  const created = await operatorRequest("POST", "/api/v1/admin/users", {
    username: SERVICE_USERNAME,
    admin: true,
  });
  if (created.status !== 200 || !created.json?.user?.id) {
    throw new Error(`Failed to create Fluxer service user: HTTP ${created.status} ${created.text.slice(0, 200)}`);
  }
  return created.json.user.id;
}

async function mintSessionToken(serviceUserId) {
  const link = await operatorRequest("POST", `/api/v1/admin/users/${serviceUserId}/sign-in-link`);
  if (link.status !== 200 || !link.json?.token) {
    throw new Error(`Failed to mint sign-in link: HTTP ${link.status} ${link.text.slice(0, 200)}`);
  }
  const redeemed = await apiRequest("POST", "/api/v1/auth/sign-in-link", {
    body: { token: link.json.token },
  });
  if (redeemed.status !== 200 || !redeemed.json?.token) {
    throw new Error(`Failed to redeem sign-in link: HTTP ${redeemed.status} ${redeemed.text.slice(0, 200)}`);
  }
  return redeemed.json.token;
}

async function mintAdminApiKey(sessionToken) {
  const res = await apiRequest("POST", "/api/v1/admin/api-keys", {
    auth: sessionToken,
    body: {
      name: `orgmap-provisioner-${Date.now()}`,
      service: true,
      acls: ["*"],
    },
  });
  if (res.status !== 200 || !res.json?.key) {
    throw new Error(`Failed to mint Fluxer admin API key: HTTP ${res.status} ${res.text.slice(0, 200)}`);
  }
  return res.json.key;
}

async function writeCredentialsAtomic(creds) {
  await mkdir(dirname(OUTPUT_FILE), { recursive: true });
  const tmp = `${OUTPUT_FILE}.tmp.${process.pid}`;
  await writeFile(tmp, JSON.stringify(creds, null, 2) + "\n", { mode: 0o644 });
  await chmod(tmp, 0o644);
  await rename(tmp, OUTPUT_FILE);
}

async function main() {
  await waitForFluxerReady();
  const valid = await existingCredentialsValid();
  if (valid) {
    console.log(JSON.stringify({ status: "already_bootstrapped", serviceUserId: valid.serviceUserId }));
    return;
  }
  const serviceUserId = await ensureServiceUser();
  const sessionToken = await mintSessionToken(serviceUserId);
  const adminApiKey = await mintAdminApiKey(sessionToken);
  await writeCredentialsAtomic({
    serviceUserId,
    adminApiKey,
    sessionToken,
    oidcClientId: OIDC_CLIENT_ID,
    oidcClientSecret: OIDC_CLIENT_SECRET,
  });
  console.log(JSON.stringify({ status: "bootstrapped", serviceUserId }));
}

main().catch((err) => {
  console.error("FLUXER_BOOTSTRAP_FAILED:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
