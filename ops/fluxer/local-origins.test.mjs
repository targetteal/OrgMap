import { runInNewContext } from "node:vm";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  standalone,
  localOrigins,
  backendPort,
  forkRoot,
  bindOrigins,
  validateCallback,
} from "./local-origins.mjs";
const env = {
  VITE_FLUXER_SHELL: "http://orgmap.localhost:5220",
  VITE_FLUXER_URL: "http://localhost:18820",
  ORGMAP_FLUXER_ISSUER: "https://orgmap.localhost:18443",
};
test("fork pins shell origins, including expressions and clipboard regex", () => {
  const coordinates = localOrigins(env);
  const source = readFileSync(
    new URL("./embedded-client.ts", import.meta.url),
    "utf8",
  );
  const content = bindOrigins(source, coordinates);
  assert(content.includes(env.VITE_FLUXER_SHELL));
  assert(!content.includes("qa.orgmap.localhost"));
  const pattern = bindOrigins(
    String.raw`^http:\/\/qa\.orgmap\.localhost:5289\/channels\/`,
    coordinates,
  );
  assert(new RegExp(pattern).test(env.VITE_FLUXER_SHELL + "/channels/"));
  assert(!new RegExp(pattern).test("http://orgmapXlocalhost:5220/channels/"));
  assert.equal(
    bindOrigins("http://localhost:18780", coordinates),
    env.VITE_FLUXER_URL,
  );
});
test("SSO refuses mixed origins and callback substitution", () => {
  for (const bad of [
    { VITE_FLUXER_URL: "http://localhost:18781" },
    { VITE_FLUXER_SHELL: "http://orgmap.localhost.evil:5220" },
    { ORGMAP_FLUXER_ISSUER: "http://localhost:18443" },
    { VITE_FLUXER_URL: undefined },
  ])
    assert.throws(() => localOrigins({ ...env, ...bad }), /ORIGINS_INVALID/);
  const client = env.VITE_FLUXER_URL,
    target = client + "/auth/sso/callback?code=x&state=y";
  assert(validateCallback(target, client, "y"));
  for (const other of [
    target + "#extra",
    target + "&state=z",
    target + "&code=x",
    target.replace("state=y", "state=z"),
    target.replace("localhost", "127.0.0.1"),
    target.replace("callback", "other"),
  ])
    assert(!validateCallback(other, client, "y"));
});

test("an alternate fork cannot silently reuse the Oficina root or backend", () => {
  assert.throws(() => forkRoot(env), /SEPARATE_UPSTREAM/);
  assert.throws(
    () => forkRoot({ ORGMAP_FLUXER_UPSTREAM: "/tmp" }),
    /ORIGINS_INVALID/,
  );
  assert.throws(
    () => backendPort({ ...env, ORGMAP_FLUXER_UPSTREAM_PORT: "18781" }),
    /UPSTREAM_PORT/,
  );
  assert.equal(
    backendPort({ ...env, ORGMAP_FLUXER_UPSTREAM_PORT: "18821" }),
    18821,
  );
});

test("produção fixa a origem da shell por HTTPS explícito", () => {
  const prod = {
    ORGMAP_FLUXER_SHELL_ORIGIN: "https://orgmap.example.com",
    VITE_FLUXER_URL: "https://channels.example.com",
    ORGMAP_FLUXER_ISSUER: "https://issuer.example.com",
  };
  const coordinates = localOrigins(prod);
  assert.equal(coordinates.shell, prod.ORGMAP_FLUXER_SHELL_ORIGIN);
  assert.equal(coordinates.client, prod.VITE_FLUXER_URL);
  assert.equal(coordinates.legacy, false);
  assert.equal(
    bindOrigins("const shell = \"http://qa.orgmap.localhost:5289\";", coordinates),
    'const shell = "https://orgmap.example.com";',
  );
  for (const bad of [
    { VITE_FLUXER_URL: "http://channels.example.com" },
    { ORGMAP_FLUXER_SHELL_ORIGIN: "https://channels.example.com" },
    { ORGMAP_FLUXER_ISSUER: "https://issuer.example.com/path" },
    { VITE_FLUXER_URL: undefined },
  ])
    assert.throws(
      () => localOrigins({ ...prod, ...bad }),
      /ORIGINS_INVALID/,
    );
});

test("only the embedded OrgMap guild omits download promotions and the recovery reminder", () => {
  const predicate = bindOrigins(standalone, localOrigins(env));
  const guild = "orgmap-guild-12345678901234567";
  function show(name, embedded, origin = env.VITE_FLUXER_URL) {
    const window = { name };
    window.parent = embedded ? {} : window;
    return runInNewContext(predicate, { window, location: { origin } });
  }
  assert.equal(show(guild, true), false);
  assert.equal(show(guild, false), true);
  assert.equal(show(guild, true, "http://localhost:18780"), true);
  assert.equal(show("", true), true);
  assert.equal(show("orgmap-guild-0", true), true);
});

test("runtime config mode emits valid runtime expressions without $& expansion corruption", () => {
  const coordinates = localOrigins({ ORGMAP_FLUXER_RUNTIME_CONFIG: "1" });
  assert.equal(coordinates.runtime, true);
  assert.equal(localOrigins(coordinates).runtime, true);

  const clipboardSnippet = String.raw`/^http:\/\/qa\.orgmap\.localhost:5289\/channels\/[a-f0-9-]{36}(?:\?fluxer(?:Thread|Message)=\d{16,20}(?:&fluxerMessage=\d{16,20})?)?$/i.test(text)`;
  const boundClipboard = bindOrigins(clipboardSnippet, coordinates);
  assert(boundClipboard.includes("__ORGMAP_FLUXER_CONFIG__?.shell"));
  assert(!boundClipboard.includes("qa.orgmap.localhost"));
  // Execute the generated expression (stripping TypeScript `as any`) to prove valid JS regex behavior
  const jsExpr = boundClipboard.replaceAll("(globalThis as any)", "globalThis");
  const testUrl = "https://orgmap.example.com/channels/12345678-1234-1234-1234-1234567890ab?fluxerMessage=123456789012345678";
  assert.equal(
    runInNewContext(jsExpr, {
      globalThis: { __ORGMAP_FLUXER_CONFIG__: { shell: "https://orgmap.example.com" } },
      text: testUrl,
    }),
    true,
  );
  assert.equal(
    runInNewContext(jsExpr, {
      globalThis: { __ORGMAP_FLUXER_CONFIG__: { shell: "https://orgmap.example.com" } },
      text: "https://evil.example.com/channels/12345678-1234-1234-1234-1234567890ab",
    }),
    false,
  );
});
