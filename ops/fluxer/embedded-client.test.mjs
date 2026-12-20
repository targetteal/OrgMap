import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const code = ts.transpile(readFileSync(new URL("./embedded-client.ts", import.meta.url), "utf8"), {
  module: ts.ModuleKind.CommonJS,
  target: ts.ScriptTarget.ES2022,
});

function bridge() {
  const window = { parent: {}, name: "orgmap-guild-12345678901234567", addEventListener() {} };
  const imports = [];
  const api = {};
  runInNewContext(code, {
    exports: api, window, queueMicrotask, TextEncoder, crypto: webcrypto,
    document: { documentElement: { setAttribute() {} }, readyState: "loading", addEventListener() {} },
    ResizeObserver: class {},
    require(name) {
      if (name.endsWith("/fluxer-bridge")) return { toOrgMap() {} };
      imports.push(name);
      return { autorun() {} };
    },
  });
  return { window, api, imports };
}

test("SSO asset hints run after the request starts, only in the named frame, and cannot abort login", async () => {
  const { window, api } = bridge();
  const order = [];
  api.prefetchOrgMapCallback(() => { order.push("hint"); throw Error("unavailable"); });
  order.push("exchange");
  await Promise.resolve();
  assert.deepEqual(order, ["exchange", "hint"]);
  window.name = "unrelated";
  api.prefetchOrgMapCallback(() => order.push("wrong frame"));
  window.name = "orgmap-guild-12345678901234567";
  window.parent = window;
  api.prefetchOrgMapCallback(() => order.push("standalone"));
  await Promise.resolve();
  assert.deepEqual(order, ["exchange", "hint"]);
});

test("thread state imports wait for the viewer and do not repeat on account changes", async () => {
  const { api, imports } = bridge();
  api.connectOrgMap();
  await api.reportOrgMapViewer(null);
  assert.deepEqual(imports, []);
  await api.reportOrgMapViewer("12345678901234567");
  await api.reportOrgMapViewer("23456789012345678");
  assert.deepEqual(imports, [
    "mobx", "@app/features/navigation/state/Navigation", "@app/features/threads/state/ChannelThreads",
  ]);
});
