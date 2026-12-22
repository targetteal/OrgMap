import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import React, { act } from "react";
import { createServer } from "vite";

const dom = new JSDOM('<!doctype html><html><body><main></main></body></html>', { url: "http://structure.localhost/structure" });
for (const key of ["window", "document", "navigator", "HTMLElement", "SVGElement", "Element", "Node", "Event", "KeyboardEvent", "getComputedStyle", "localStorage", "requestAnimationFrame"])
  Object.defineProperty(globalThis, key, {
    value: key === "window" ? dom.window : key === "requestAnimationFrame" ? (callback: FrameRequestCallback) => setTimeout(() => callback(0), 0) : (dom.window as any)[key],
    configurable: true,
  });
Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { value: true, configurable: true });
Object.defineProperty(globalThis, "ResizeObserver", { value: class { observe() {} unobserve() {} disconnect() {} }, configurable: true });
const rect = dom.window.Element.prototype.getBoundingClientRect;
dom.window.Element.prototype.getBoundingClientRect = function () {
  return { x: 0, y: 0, left: 0, top: 0, right: 900, bottom: 700, width: 900, height: 700, toJSON() { return {}; } } as DOMRect;
};
const { createRoot } = await import("react-dom/client");
const vite = await createServer({ root: new URL("../", import.meta.url).pathname, configFile: false, logLevel: "error", server: { middlewareMode: true, watch: null, hmr: false, ws: false }, appType: "custom" });
const { StructureExplorer } = await vite.ssrLoadModule("/src/StructureExplorer.tsx");
const { BrandContext } = await vite.ssrLoadModule("/src/WorkspaceBrand.tsx");
const container = document.querySelector("main")!;
test.after(async () => {
  dom.window.Element.prototype.getBoundingClientRect = rect;
  await vite.close();
  dom.window.close();
});

const nodes = [
  { nodeId: "n-root", entityId: "c-root", kind: "CIRCLE", parentNodeId: null, name: "Pagoana", version: 1 },
  { nodeId: "n-team", entityId: "c-team", kind: "CIRCLE", parentNodeId: "n-root", name: "Campo", version: 1 },
  { nodeId: "n-role", entityId: "r-guide", kind: "ROLE", parentNodeId: "n-team", name: "Guia", version: 1 },
  { nodeId: "n-empty", entityId: "r-empty", kind: "ROLE", parentNodeId: "n-team", name: "Escriba", version: 1 },
];
/** In-memory stand-in for the account's personal map style endpoint. */
const account = { style: null as unknown, version: 0, puts: 0 };
async function api(path: string, options: { method?: string; version?: number; body?: any } = {}) {
  if (path.endsWith("/administration/settings")) return { data: { version: 1, settings: {}, capabilities: { manage: false } } };
  if (path.endsWith("/administration/map-style/personal")) {
    if (options.method === "PUT") {
      if (options.version !== account.version) throw Object.assign(new Error("VERSION_CONFLICT"), { code: "VERSION_CONFLICT" });
      account.puts++;
      if (options.body.style === null) { account.style = null; account.version = 0; }
      else { account.style = options.body.style; account.version++; }
    }
    return { data: { style: account.style, version: account.version } };
  }
  throw Error("unexpected " + path);
}
function context(overrides: Record<string, unknown> = {}) {
  return {
    organizationId: "org",
    path: "/structure?view=pack",
    session: { account: { id: "acc" } },
    bootstrap: { organization: { id: "org", name: "Pagoana" }, membership: { id: "m1", memberType: "MEMBER", orgRole: "MEMBER" }, rootCircleId: "c-root", capabilities: {}, modules: { governance: false } },
    structure: {
      structureRevision: 1, nodes,
      circles: [{ id: "c-root", purpose: null }, { id: "c-team", purpose: null }],
      roles: [{ id: "r-guide", purpose: null }, { id: "r-empty", purpose: null }],
      memberships: [], occupancies: [{ memberId: "m1", roleId: "r-guide", circleId: "c-team", startsAt: "" }],
      coverage: { complete: true, depthLimited: false, degradedReasons: [] },
    },
    members: [{ id: "m1", displayName: "Ana Bezerra" }],
    navigate: () => {},
    api,
    notify: () => {},
    refresh: () => {},
    ...overrides,
  };
}
function brand(map: unknown, released = true) {
  return { scope: "acc:org", brand: { asset: { origin: "NONE", revision: 0, readUrl: null }, appearance: { color: "#0B7077", showOrganizationName: true, mapStyleReleased: released, mapStyle: map } } };
}
async function render(root: ReturnType<typeof createRoot>, value: unknown, ctx = context()) {
  await act(async () => root.render(<BrandContext.Provider value={value as any}><StructureExplorer context={ctx}/></BrandContext.Provider>));
}
const q = (selector: string) => container.querySelector(selector);
const qa = (selector: string) => container.querySelectorAll(selector);
const button = (text: string) => [...qa("button")].find(b => b.textContent?.trim() === text || b.getAttribute("aria-label") === text) as HTMLButtonElement | undefined;
const click = async (element: Element | undefined | null) => { assert.ok(element); await act(async () => { element.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true })); await new Promise(r => setTimeout(r, 5)); }); };
const key = async (target: Element, value: string) => act(async () => { target.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: value, bubbles: true })); await new Promise(r => setTimeout(r, 5)); });

test("the default style draws nothing beyond today's map, released or not", async () => {
  const root = createRoot(container);
  try {
    await render(root, null);
    assert.equal(button("Personalizar o mapa"), undefined, "unreleased organizations do not see the editor");
    assert.equal(qa(".sx-decor, .sx-people-ring, .sx-style-legend, pattern").length, 0);
    await render(root, brand(undefined));
    assert.ok(button("Personalizar o mapa"));
    assert.equal(qa(".sx-decor, .sx-people-ring, .sx-style-legend, pattern").length, 0);
    assert.equal((q(".sx-graph") as SVGElement).getAttribute("class")?.includes("sx-border-line"), true);
  } finally { await act(async () => root.unmount()); }
});

test("the organization's style reaches every viewer and a lock hides the editor from members", async () => {
  const root = createRoot(container);
  try {
    await render(root, brand({ style: { texture: "dots", vacant: "tint", legend: "corner" }, allowPersonal: false }));
    assert.equal(qa('pattern[id*="-texture-"]').length, 2, "one textured paint per tonal level in use");
    assert.equal(qa(".sx-pack-role.sx-vacant-tint").length, 1, "only the role nobody fills");
    assert.ok(q(".sx-style-legend"));
    await act(async () => new Promise(r => setTimeout(r, 10)));
    assert.equal(button("Personalizar o mapa"), undefined, "a member of a locked organization has nothing to change");
    await render(root, brand({ style: { texture: "dots" } }), context({ bootstrap: { ...context().bootstrap, membership: { id: "g", memberType: "GUEST", orgRole: "MEMBER" } } }));
    assert.ok(qa('pattern[id*="-texture-"]').length > 0, "guests draw the organization's style too");
  } finally { await act(async () => root.unmount()); }
});

test("the editor previews live, asks before discarding, returns focus and saves to the person's account", async () => {
  const root = createRoot(container);
  const guards: (() => string | null)[] = [];
  localStorage.clear();
  Object.assign(account, { style: null, version: 0, puts: 0 });
  try {
    await render(root, brand(undefined), context({ registerNavigationGuard: (guard: () => string | null) => { guards.push(guard); return () => guards.splice(guards.indexOf(guard), 1); } }));
    const trigger = button("Personalizar o mapa")!;
    trigger.focus();
    await click(trigger);
    const editor = q(".sx-style-editor")!;
    assert.ok(editor);
    await click([...qa(".sx-style-preset")].find(b => b.textContent?.includes("Gravura")));
    assert.ok(qa('pattern[id*="-texture-"] line').length > 0, "the draft is drawn on the real map");
    assert.match((q('[data-node="n-team"] > circle') as SVGElement).getAttribute("style") ?? "", /url\(#.*-texture-3\)/, "circles are painted by their textured level");
    assert.equal(guards.length, 1, "unsaved changes guard navigation");
    await key(editor, "Escape");
    assert.match(q(".sx-style-confirm")?.textContent ?? "", /Descartar as mudanças/);
    await click(button("Continuar editando"));
    assert.ok(q(".sx-style-editor"), "keeps editing");
    await click(button("Desfazer"));
    await click(button("Refazer"));
    assert.ok(qa('pattern[id*="-texture-"] line').length > 0);
    await click(button("Cancelar"));
    await click(button("Descartar"));
    assert.equal(q(".sx-style-editor"), null);
    assert.equal(qa("pattern").length, 0, "discarding restores the saved style");
    assert.equal(guards.length, 0);
    await act(async () => new Promise(r => setTimeout(r, 10)));
    assert.equal(document.activeElement, trigger, "focus returns to the control that opened the editor");

    await click(trigger);
    await click([...qa(".sx-style-preset")].find(b => b.textContent?.includes("Mostrador")));
    await click(button("Salvar para mim"));
    assert.equal(q(".sx-style-editor"), null);
    assert.ok(qa(".sx-tick").length > 0, "the saved style stays drawn");
    assert.equal((account.style as any)?.border, "ticks", "stored in the account, not in this browser");
    assert.equal(localStorage.getItem("orgmap.map-style.v1:acc:org:org"), null);
  } finally { await act(async () => root.unmount()); localStorage.clear(); }
});

test("a style kept in this browser by the first version moves to the account once", async () => {
  const root = createRoot(container);
  Object.assign(account, { style: null, version: 0, puts: 0 });
  localStorage.setItem("orgmap.map-style.v1:acc:org:org", JSON.stringify({ border: "ticks" }));
  try {
    await render(root, brand(undefined));
    await act(async () => new Promise(r => setTimeout(r, 20)));
    assert.equal((account.style as any)?.border, "ticks");
    assert.equal(localStorage.getItem("orgmap.map-style.v1:acc:org:org"), null);
    assert.ok(qa(".sx-tick").length > 0, "drawn from the account");
    localStorage.setItem("orgmap.map-style.v1:acc:org:org", JSON.stringify({ border: "double" }));
    await render(root, brand(undefined), context({ organizationId: "org" }));
    await act(async () => new Promise(r => setTimeout(r, 20)));
    assert.equal((account.style as any)?.border, "ticks", "an account style is never overwritten by an old browser copy");
  } finally { await act(async () => root.unmount()); localStorage.clear(); }
});

test("while editing, a role shows its summary instead of opening the drawer", async () => {
  const root = createRoot(container);
  const visited: string[] = [];
  try {
    await render(root, brand(undefined), context({ navigate: (path: string) => visited.push(path) }));
    await click(button("Personalizar o mapa"));
    await click(q('[data-node="n-role"]'));
    assert.deepEqual(visited, []);
    assert.ok(q("#structure-node-tooltip"));
  } finally { await act(async () => root.unmount()); }
});

test("counts, title and faces describe each circle without covering its name", async () => {
  const root = createRoot(container);
  Object.assign(account, { style: null, version: 0, puts: 0 });
  try {
    await render(root, brand({ style: { count: "below", countOf: "all", header: "title", faces: "on", nameCase: "upper" } }));
    const title = q(".sx-style-header")?.textContent ?? "";
    assert.match(title, /^PAGOANA/);
    assert.match(title, /1 círculo/);
    assert.match(title, /1 pessoa/);
    const counts = [...qa(".sx-count-text")].map(text => text.textContent);
    assert.ok(counts.some(text => /papéis · 1 pessoa/.test(text ?? "")), "the open circle tells roles and people: " + counts.join(", "));
    await render(root, brand({ style: { count: "badge" } }));
    assert.equal(qa(".sx-count-text").length, 0);
  } finally { await act(async () => root.unmount()); }
});
