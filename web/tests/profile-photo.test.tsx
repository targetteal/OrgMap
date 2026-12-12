import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { createServer } from "vite";
import React, { act } from "react";

const dom = new JSDOM("<!doctype html><main></main>", { url: "http://qa.localhost" });
for (const key of ["window", "document", "navigator", "HTMLElement", "Event"]) {
  Object.defineProperty(globalThis, key, { value: key === "window" ? dom.window : (dom.window as any)[key], configurable: true });
}
Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { value: true, configurable: true });
const { createRoot } = await import("react-dom/client");
const vite = await createServer({
  root: new URL("../", import.meta.url).pathname, configFile: false, logLevel: "error",
  server: { middlewareMode: true, watch: null, hmr: false, ws: false }, appType: "custom",
});
const { squareCrop } = await vite.ssrLoadModule("/src/account/ProfilePhoto.tsx");
const { AvatarScope, PersonAvatar } = await vite.ssrLoadModule("/src/PersonAvatar.tsx");

test.after(async () => { await vite.close(); dom.window.close(); });

test("square crop maps horizontal and vertical travel to oriented source pixels", () => {
  assert.deepEqual(squareCrop(640, 360, 50), { x: 140, y: 0, width: 360, height: 360 });
  assert.deepEqual(squareCrop(360, 640, 100), { x: 0, y: 280, width: 360, height: 360 });
  assert.deepEqual(squareCrop(90, 90, 0), { x: 0, y: 0, width: 90, height: 90 });
});

test("avatar preserves initials through loading and failure, and retries when its scope changes", async () => {
  const host = document.querySelector("main")!;
  const root = createRoot(host);
  const render = (revision: number, organizationId?: string) => act(async () => {
    root.render(<AvatarScope.Provider value={{ accountId: "viewer", organizationId, revision }}>
      <PersonAvatar className="avatar" memberId="person" name="Dani Teste" />
    </AvatarScope.Provider>);
  });
  try {
    await render(0);
    assert.equal(host.querySelector("img"), null);
    assert.equal(host.textContent, "DT");
    await render(1, "first-org");
    const image = host.querySelector("img")!;
    assert.equal(image.getAttribute("src"), "/api/v1/organizations/first-org/members/person/avatar?v=1.0");
    assert.ok(image.classList.contains("person-avatar-hidden"));
    await act(async () => image.dispatchEvent(new Event("error")));
    assert.equal(host.querySelector("img"), null);
    assert.equal(host.textContent, "DT");
    await render(2, "second-org");
    const next = host.querySelector("img")!;
    assert.match(next.getAttribute("src")!, /second-org.*v=2/);
    await act(async () => next.dispatchEvent(new Event("load")));
    assert.ok(!next.classList.contains("person-avatar-hidden"));
    assert.equal(host.querySelector("span.person-avatar-hidden")?.textContent, "DT");
  } finally {
    await act(async () => root.unmount());
  }
});
