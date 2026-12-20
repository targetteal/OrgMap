import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { patchConversationStart } from "./conversation-start.mjs";
import { standalone } from "./local-origins.mjs";

const upstream = process.env.ORGMAP_FLUXER_UPSTREAM ?? new URL("../../.orgmap/fluxer/upstream/", import.meta.url);
const skip = !existsSync(upstream) && "requires a Fluxer checkout";

function patchedUpstream() {
  const sources = new Map();
  const amend = (path, match, replacement) => {
    const source = sources.get(path) ?? execFileSync("git", ["show", "HEAD:" + path], {
      cwd: upstream,
      encoding: "utf8",
    });
    if (source.includes(replacement)) return;
    assert.equal(source.split(match).length, 2, path);
    const patched = source.replace(match, () => replacement);
    const parse = ts.createSourceFile(path, patched, ts.ScriptTarget.Latest, true);
    assert.deepEqual(parse.parseDiagnostics, [], path);
    sources.set(path, patched);
  };
  patchConversationStart(amend, standalone);
  const firstPass = new Map(sources);
  patchConversationStart(amend, standalone);
  assert.deepEqual(sources, firstPass);
  return [...sources.values()];
}

function frame({ embedded = true, idle = true, name = "orgmap-guild-12345678901234567" } = {}) {
  const jobs = new Map();
  const schedule = (callback) => {
    const id = jobs.size + 1;
    jobs.set(id, callback);
    return id;
  };
  const location = { origin: "http://localhost:18780", pathname: "/channels/12345678901234567/12345678901234568" };
  const window = {
    location,
    name,
    setTimeout: schedule,
    clearTimeout: (id) => jobs.delete(id),
    requestIdleCallback: idle ? schedule : undefined,
    cancelIdleCallback: (id) => jobs.delete(id),
  };
  window.parent = embedded ? {} : window;
  return {
    window,
    location,
    jobs,
    flush: () => {
      for (const [id, callback] of jobs) {
        jobs.delete(id);
        callback();
      }
    },
  };
}

function between(source, from, to) {
  const start = source.indexOf(from);
  const end = source.indexOf(to, start);
  assert.ok(start >= 0 && end > start);
  return source.slice(start, end);
}

function run(source, context) {
  return runInNewContext(ts.transpile(source.replaceAll("import(", "importModule("), {
    target: ts.ScriptTarget.ES2022,
  }), context);
}

test("only an authenticated OrgMap conversation reload warms the codec, without waiting on the result", { skip }, async () => {
  const [bootstrap] = patchedUpstream();
  const source = between(bootstrap, "// Warm the same codec", "const bootStateRead");
  for (const [options, account, shouldWarm] of [
    [{}, { id: "test" }, true],
    [{}, null, false],
    [{ embedded: false }, { id: "test" }, false],
    [{ name: "unrelated-frame" }, { id: "test" }, false],
  ]) {
    const calls = [];
    const wasm = Promise.withResolvers();
    run(source + "bootStateRead();", {
      ...frame(options),
      SessionManager: { currentAccount: account },
      loadLazyModule: (load) => load(),
      importModule: async () => {
        calls.push("import");
        return { ensureLibfluxcoreReady: () => wasm.promise };
      },
      bootStateRead: () => calls.push("read"),
      logger: { debug: () => calls.push("warmup failed") },
    });
    await new Promise(setImmediate);
    assert.deepEqual(calls, shouldWarm ? ["import", "read"] : ["read"]);
    if (shouldWarm) wasm.reject(Error("transient wasm error"));
    await new Promise(setImmediate);
    assert.equal(calls.includes("warmup failed"), shouldWarm);
  }
});

test("gateway warmup runs alongside metadata for the current account and never blocks socket startup", { skip }, async () => {
  const [, connection] = patchedUpstream();
  const source = between(connection, "// The authenticated foreground session", "const socket = this.createGatewaySocket");
  for (const [options, accountKey, currentAccountKey, shouldWarm] of [
    [{}, "current", "current", true],
    [{}, "prior", "current", false],
    [{}, null, null, false],
    [{ embedded: false }, "current", "current", false],
  ]) {
    const calls = [];
    const wasm = Promise.withResolvers();
    const metadata = Promise.withResolvers();
    const startup = run(`(async function() { ${source}; return properties; })()`, {
      ...frame(options),
      accountKey,
      SessionManager: { currentAccountKey },
      generation: 1,
      GeoIP: {},
      ensureLibfluxcoreReady: () => {
        calls.push("wasm");
        return wasm.promise;
      },
      getGatewayClientProperties: () => {
        calls.push("metadata");
        return metadata.promise;
      },
      logger: { debug: () => calls.push("warmup failed") },
    });
    assert.deepEqual(calls, shouldWarm ? ["wasm", "metadata"] : ["metadata"]);
    metadata.resolve("properties");
    assert.equal(await startup, "properties");
    if (shouldWarm) wasm.reject(Error("transient wasm error"));
    await new Promise(setImmediate);
    assert.equal(calls.includes("warmup failed"), shouldWarm);
  }
});

test("speculative UI work remains eager in standalone, waits in the frame, and cleans up media preload", { skip }, async () => {
  const [bootstrap, , media] = patchedUpstream();
  const quickSwitcher = between(bootstrap, "preloadAfterMount: () => {", "\n\t};");
  const preloadMedia = between(media, "let disposed = false;", "\n\t}, []);");
  for (const options of [{}, { idle: false }, { embedded: false }]) {
    const calls = [];
    const browser = frame(options);
    const dispose = run(`() => {${preloadMedia}}`, {
      ...browser,
      loadLazyModule: (load) => load(),
      importModule: async () => {
        calls.push("import media");
        return { startMediaDeviceStartupPreload: () => {
          calls.push("preload devices");
          return () => calls.push("stop media");
        } };
      },
    })();
    run(`({${quickSwitcher}}).preloadAfterMount();`, {
      ...browser,
      QuickSwitcher: { preloadModal: () => calls.push("quick switcher") },
    });
    if (options.embedded !== false) {
      assert.deepEqual(calls, []);
      assert.equal(browser.jobs.size, 2);
      dispose();
      browser.flush();
      assert.deepEqual(calls, ["quick switcher"]);
    } else {
      assert.deepEqual(calls, ["import media", "quick switcher"]);
      await new Promise(setImmediate);
      dispose();
      assert.deepEqual(calls, ["import media", "quick switcher", "preload devices", "stop media"]);
    }
  }
});
