import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { patchEmbeddedBoot } from "./embedded-boot.mjs";
import { standalone } from "./local-origins.mjs";

const upstream = process.env.ORGMAP_FLUXER_UPSTREAM
  ? pathToFileURL(process.env.ORGMAP_FLUXER_UPSTREAM.replace(/\/$/, "") + "/")
  : new URL("../../.orgmap/fluxer/upstream/", import.meta.url);
const bootstrapFile = new URL("fluxer_app/src/app/AppBootstrap.tsx", upstream);
const skip = !existsSync(bootstrapFile) && "requires the patched Fluxer fork";

function boot({
  embedded = true,
  account = null,
  handoff = false,
  frameName = "orgmap-guild-12345678901234567",
  pathname = "/channels/12345678901234567",
} = {}) {
  let source = readFileSync(bootstrapFile, "utf8");
  // Exercise the opt-in adapter in memory even on the default checkout.
  if (!source.includes("function loadMessagingAndVoice()")) {
    patchEmbeddedBoot((path, match, replacement) => {
      assert.equal(path, "fluxer_app/src/app/AppBootstrap.tsx");
      assert.equal(source.split(match).length, 2);
      source = source.replace(match, () => replacement);
    }, standalone);
  }
  const functions = source.slice(
    source.indexOf("function loadMessagingAndVoice()"),
    source.indexOf("export async function runApp("),
  ).replaceAll("import(", "importModule(");
  const calls = [];
  const mark = (name) => () => calls.push(name);
  const http = Promise.withResolvers();
  const window = {
    location: { pathname, origin: "http://localhost:18780" },
    name: frameName,
  };
  window.parent = embedded ? {} : window;
  let authRoot;
  const modules = {
    AuthSession: { default: {
      currentAccount: account,
      accounts: account ? [account] : [],
      userId: account?.userId ?? null,
      initialize: mark("session"),
    } },
    AuthRoot: { AuthRoot: "auth" },
    LibFluxcore: { ensureLibfluxcoreReady: mark("gatewayCodec") },
    ThemeProfileMigration: { migrateThemeProfiles: mark("theme") },
    SetupHttp: http.promise,
    CaptchaInterceptor: { default: { setI18n: mark("captcha") } },
    EmojiProviderSetup: { initializeEmojiParser: mark("emoji") },
    DomainMigrationDeviceRemap: { installMigratedDeviceRemap: mark("voice") },
  };
  const bootstrap = runInNewContext(ts.transpile(
    functions + "\nbootstrapApp;",
    { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, jsxFactory: "jsx" },
  ), {
    jsx: (component, props) => ({ component, props }),
    importModule: async (id) => {
      const name = id.split("/").at(-1);
      calls.push(name);
      assert.ok(name in modules, id);
      return modules[name];
    },
    loadLazyModule: (load) => load(),
    window,
    location: window.location,
    reactiveI18n: {},
    isAccountHandoffArrival: () => handoff,
    startBootStateRead: () => null,
    storageSessionAccount: (value) => value,
    loadSignedInApp: async () => ({
      App: "app",
      RevealSignal: "ready",
      initialize: mark("initializeApp"),
      preloadAfterMount: mark("preloadApp"),
    }),
    probeSignedOutDomainMigration: mark("migrationProbe"),
    activateSignedOutDocumentInstance: mark("instance"),
    prepareSignedOutFirstScreen: mark("firstScreen"),
    mountRoot: ({ component, props }) => {
      calls.push(component);
      if (component === "auth") authRoot = props;
    },
    afterBootReveal: () => {},
  });
  const mounted = bootstrap(
    { finalizeAfterSessionResolution: async () => mark("storage")() },
    Promise.resolve(),
  );
  return {
    calls,
    mounted,
    allowHttp: () => http.resolve({ setupHttp: mark("http") }),
    signedIn: () => authRoot.loadApp(),
  };
}

test("embedded auth prepares the login route alongside HTTP and defers messaging and voice until login", { skip }, async () => {
  for (const pathname of ["/", "/login", "/channels/12345678901234567", "/auth/sso/callback"]) {
    const { calls, mounted, allowHttp, signedIn } = boot({ pathname });
    await new Promise(setImmediate);
    assert.deepEqual(calls.filter((name) => ["instance", "firstScreen", "auth", "emoji", "voice"].includes(name)),
      ["instance", "firstScreen"], pathname);
    assert.ok(calls.indexOf("storage") < calls.indexOf("instance"), pathname);
    allowHttp();
    await mounted;
    assert.deepEqual(calls.slice(-4), ["captcha", "migrationProbe", "http", "auth"], pathname);
    assert.ok(!calls.includes("EmojiProviderSetup") && !calls.includes("DomainMigrationDeviceRemap"), pathname);
    assert.equal(await signedIn(), "app", pathname);
    assert.deepEqual(calls.slice(-6), ["EmojiProviderSetup", "DomainMigrationDeviceRemap", "voice", "emoji", "initializeApp", "preloadApp"], pathname);
  }
});

test("standalone, unrelated frames, existing sessions and handoffs keep eager infrastructure", { skip }, async () => {
  for (const scenario of [
    { embedded: false },
    { frameName: "another-iframe" },
    { account: { userId: "1", storageKey: "saved" } },
    { handoff: true },
    { pathname: "/reset" },
    { pathname: "/invite/fictitious/login" },
  ]) {
    const { calls, mounted, allowHttp } = boot(scenario);
    await new Promise(setImmediate);
    assert.ok(calls.includes("EmojiProviderSetup") && calls.includes("DomainMigrationDeviceRemap"));
    assert.ok(!calls.includes("instance") && !calls.includes("firstScreen"));
    if (!scenario.account) assert.ok(!calls.includes("LibFluxcore"));
    allowHttp();
    await mounted;
    assert.ok(calls.indexOf("voice") < calls.indexOf("http"));
    assert.ok(calls.indexOf("http") < calls.indexOf("emoji"));
    assert.ok(calls.indexOf("emoji") < calls.indexOf(scenario.handoff || scenario.account ? "app" : "auth"));
  }
});
