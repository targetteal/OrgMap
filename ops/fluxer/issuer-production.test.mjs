import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLocalIssuer } from "./issuer.ts";

test("produção aceita HTTPS público e API interna somente com opt-in", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orgmap-issuer-prod-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const config = join(dir, "cert.conf");
  await writeFile(
    config,
    "[req]\ndistinguished_name=dn\nx509_extensions=v3\nprompt=no\n[dn]\nCN=issuer.example.com\n[v3]\nsubjectAltName=DNS:issuer.example.com\nbasicConstraints=critical,CA:true\n",
  );
  execFileSync(
    "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-days",
      "1",
      "-config",
      config,
      "-keyout",
      join(dir, "server.key"),
      "-out",
      join(dir, "server.crt"),
    ],
    { stdio: "ignore" },
  );
  const base = {
    organizationId: "11111111-1111-1111-1111-111111111111",
    clientId: "channels-prod",
    clientSecret: "s".repeat(32),
    issuer: "https://issuer.example.com",
    redirectUri: "https://channels.example.com/auth/sso/callback",
    privateDir: dir,
    bridge: { routes: JSON.stringify({ guild: "1" }) },
  };
  const close = (server) => {
    if (server.listening) server.close();
  };
  const httpsApi = await createLocalIssuer({
    ...base,
    api: "https://app.example.com",
  });
  t.after(() => close(httpsApi));
  await assert.rejects(
    () => createLocalIssuer({ ...base, api: "http://app:3001" }),
    /FLUXER_ISSUER_INVALID/,
  );
  const internalApi = await createLocalIssuer({
    ...base,
    api: "http://app:3001",
    allowInternalApi: true,
  });
  t.after(() => close(internalApi));
  await assert.rejects(
    () =>
      createLocalIssuer({
        ...base,
        issuer: "http://issuer.example.com",
        api: "https://app.example.com",
      }),
    /FLUXER_ISSUER_INVALID/,
  );
  await assert.rejects(
    () =>
      createLocalIssuer({
        ...base,
        redirectUri: "https://channels.example.com/other",
        api: "https://app.example.com",
      }),
    /FLUXER_ISSUER_INVALID/,
  );
});
