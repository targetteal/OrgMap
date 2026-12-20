import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { bindOrigins, localOrigins, standalone } from "./local-origins.mjs";
import { patchPreLogin } from "./pre-login.mjs";

const origin = "http://localhost:18780";
const guild = "12345678901234567";
const frameName = `orgmap-guild-${guild}`;
const documentDiscovery = `${origin}/.well-known/fluxer`;
const records = [];
patchPreLogin((file, match, replacement) => records.push({ file, match, replacement }), standalone);

function preload({
  embedded = true, configuredOrigin = origin, name = frameName, pathname = `/channels/${guild}`,
  search = "", hash = "", account = null, saveData = false, storageError = false,
} = {}) {
  const source = records.find(({ match }) => match.startsWith("function bootPreloadPlugin")).replacement;
  const js = source.slice(0, source.indexOf("\n\nfunction bootPreloadPlugin"));
  const window = { location: { origin, pathname, search, hash }, name,
    __ORGMAP_FLUXER_CONFIG__: { client: configuredOrigin } };
  window.parent = embedded ? {} : window;
  const appended = [];
  const invoke = runInNewContext(`${js}\npreloadOrgMapLogin`, {
    window,
    URL,
    navigator: { connection: { saveData } },
    localStorage: { getItem: (key) => {
      assert.equal(key, "fluxer:auth:active-account-key");
      if (storageError) throw new Error("storage unavailable");
      return account;
    } },
    document: {
      createElement: (tag) => {
        assert.equal(tag, "link");
        return { setAttribute(key, value) { this[key] = value; } };
      },
      head: { appendChild: (link) => appended.push(link) },
    },
  });
  invoke([
    { href: "/assets/login.js", as: "script", integrity: "sha384-script" },
    { href: "/assets/login.css", as: "style", integrity: "sha384-style" },
    { href: "https://example.test/foreign.js", as: "script", integrity: "sha384-foreign" },
    { href: "/assets/unsigned.js", as: "script" },
  ]);
  return appended;
}

test("managed signed-out documents preload only same-origin assets with build integrity", () => {
  for (const url of ["/app", `/channels/${guild}/${guild}/threads/${guild}`, "/channels/@me", "/login?sso=1"]) {
    const { pathname, search } = new URL(url, origin);
    const links = preload({ pathname, search });
    assert.deepEqual(links.map(({ href, integrity, as, crossOrigin, fetchpriority }) =>
      [href, integrity, as, crossOrigin, fetchpriority]), [
      [`${origin}/assets/login.js`, "sha384-script", "script", "anonymous", "low"],
      [`${origin}/assets/login.css`, "sha384-style", "style", "anonymous", "low"],
    ], url);
  }
});

test("standalone, other origins, signed-in hints, callbacks, special routes and storage failures use the normal loader", () => {
  for (const scenario of [
    { embedded: false }, { configuredOrigin: "https://elsewhere.test" }, { name: "sso-result" },
    { pathname: "/auth/sso/callback", search: "?code=fictional" }, { pathname: "/reset" },
    { pathname: "/login", hash: "#handoff=fictional" }, { pathname: "/login", search: "?handoff=1" },
    { account: "another-account" }, { storageError: true }, { saveData: true },
  ]) assert.deepEqual(preload(scenario), [], JSON.stringify(scenario));
});

function freshResolution({ entries, endpoint = origin, embedded = true, runtime = false,
  configuredOrigin = origin, pathname = `/channels/${guild}` }) {
  const source = records.filter(({ file }) => file.endsWith("InstanceSnapshotStore.ts"));
  const method = `function findFreshResolution(apiEndpoint: string) {
    ${source[0].replacement}
      ${source[1].replacement}
    });
    return found ?? null;
  }\nfindFreshResolution.call({findBy: (match) => entries.find(match)}, endpoint);`;
  const location = { origin, pathname };
  const window = { name: frameName, location };
  window.parent = embedded ? {} : window;
  const script = bindOrigins(method, runtime ? { runtime: true } : localOrigins({}));
  return runInNewContext(ts.transpile(script, { target: ts.ScriptTarget.ES2022 }), {
    entries, endpoint, window, location, Date: { now: () => 10_000 },
    __ORGMAP_FLUXER_CONFIG__: { client: configuredOrigin },
    browserDocumentOrigin: () => origin, sameOriginApiEndpoint: (value) => `${value}/api`,
    normalizeInstanceEndpoint: (value) => value, InstanceEndpointKind: { API: "api" },
    SNAPSHOT_CACHE_TTL_MS: 3_600_000,
  });
}

test("the managed document reuses only a recent, validated same-origin discovery for its own API", () => {
  const entry = { fetchedAt: 9_500, snapshot: { apiEndpoint: `${origin}/api` }, discoveryUrl: documentDiscovery };
  assert.equal(freshResolution({ entries: [entry] }), entry);
  assert.equal(freshResolution({ entries: [entry], runtime: true }), entry);
  assert.equal(freshResolution({ entries: [entry], endpoint: `${origin}/api`, embedded: false }), entry);
  for (const scenario of [
    { embedded: false }, { runtime: true, configuredOrigin: "https://elsewhere.test" },
    { pathname: "/auth/sso/callback" }, { endpoint: "https://elsewhere.test" },
    { entries: [{ ...entry, fetchedAt: 4_999 }] }, { entries: [{ ...entry, fetchedAt: 10_001 }] },
    { entries: [{ ...entry, discoveryUrl: "https://elsewhere.test/.well-known/fluxer" }] },
    { entries: [{ ...entry, snapshot: { apiEndpoint: "https://elsewhere.test/api" } }] },
  ]) assert.equal(freshResolution({ entries: [entry], ...scenario }), null, JSON.stringify(scenario));
});

test("the adapter applies twice and generates integrity-bearing links from the upstream chunk groups", {
  skip: !process.env.ORGMAP_FLUXER_UPSTREAM && "requires the pinned Fluxer Git checkout",
}, () => {
  const files = new Map(records.map(({ file }) => [file, execFileSync("git", ["show", `HEAD:${file}`], {
    cwd: process.env.ORGMAP_FLUXER_UPSTREAM, encoding: "utf8",
  })]));
  for (let pass = 0; pass < 2; pass += 1) {
    patchPreLogin((file, match, replacement) => {
      const source = files.get(file);
      if (source.includes(replacement)) return;
      assert.equal(source.split(match).length, 2, file);
      files.set(file, source.replace(match, () => replacement));
    }, standalone);
  }
  for (const [file, code] of files) {
    const { parseDiagnostics } = ts.createSourceFile(file, code, ts.ScriptTarget.ESNext, true);
    assert.deepEqual(parseDiagnostics.map(({ messageText }) => messageText), [], file);
  }

  const rspack = files.get("fluxer_app/rspack.config.mjs");
  const begin = rspack.indexOf("function preloadOrgMapLogin(");
  const end = rspack.indexOf("\nfunction ", rspack.indexOf("function bootPreloadPlugin(") + 1);
  const plugin = runInNewContext(`${rspack.slice(begin, end)}\nbootPreloadPlugin({withIntegrity: true});`, {
    Compilation: { PROCESS_ASSETS_STAGE_REPORT: 1 },
    BOOT_PRELOAD_CHUNK_GROUPS: ["app-bootstrap"],
    SIGNED_IN_PRELOAD_CHUNK_GROUPS: [],
    SIGNED_IN_PRELOADS_ELEMENT_ID: "signed-in-preloads",
    subresourceIntegrity: (asset) => `sha384-${asset}`,
    sources: { RawSource: class { constructor(html) { this.html = html; } } },
  });
  const groups = new Map([
    ["app-bootstrap", ["assets/bootstrap.js"]],
    ["orgmap-auth-root", ["assets/bootstrap.js", "assets/auth-root.js"]],
    ["orgmap-auth-first-screen", ["assets/auth-first.js"]],
    ["orgmap-login", ["assets/login.css", "assets/login.js", "assets/bad<name.js"]],
  ]);
  let emittedHtml;
  const compilation = {
    hooks: { processAssets: { tap: (_options, hook) => hook() } },
    getAsset: (asset) => ({ source: {
      source: () => "<html><head></head><body></body></html>",
      buffer: () => asset.replace("<", ""),
    } }),
    outputOptions: { publicPath: "/" },
    chunkGroups: [...groups].map(([name, assets]) => ({ name, getFiles: () => assets })),
    updateAsset: (_name, asset) => { emittedHtml = asset.html; },
  };
  plugin.apply({ hooks: { thisCompilation: { tap: (_name, hook) => hook(compilation) } } });
  const [, nonceScript] = emittedHtml.match(/<script[^>]* nonce="\{\{CSP_NONCE_PLACEHOLDER\}\}">([\s\S]*?)<\/script>/);
  assert.match(nonceScript, /"href":"\/assets\/login\.css","as":"style","integrity":"sha384-assets\/login\.css"/);
  assert.match(nonceScript, /assets\/bad\\u003cname\.js/);
  assert.doesNotMatch(nonceScript, /bootstrap\.js/);
});
