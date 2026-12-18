import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { createServer } from "vite";
import React, { act } from "react";

const dom = new JSDOM("<!doctype html><main></main>", { url: "http://qa.localhost" });
for (const key of ["window", "document", "navigator", "HTMLElement", "HTMLInputElement", "Event", "FormData"])
  Object.defineProperty(globalThis, key, { value: key === "window" ? dom.window : (dom.window as any)[key], configurable: true });
Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { value: true, configurable: true });
dom.window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
dom.window.HTMLDialogElement.prototype.close = function () { this.open = false; };
const { createRoot } = await import("react-dom/client");
const vite = await createServer({
  root: new URL("../", import.meta.url).pathname, configFile: false, logLevel: "error",
  server: { middlewareMode: true, watch: null, hmr: false, ws: false }, appType: "custom",
});
const { GlobalSearch } = await vite.ssrLoadModule("/src/features/platform/index.tsx");
const { LocalizationProvider } = await vite.ssrLoadModule("/src/localization/index.tsx");
test.after(async () => { await vite.close(); dom.window.close(); });
const context = (vocabulary: Record<string, string> = {}, id = "org") => ({
  organizationId: id,
  bootstrap: { organization: { id, vocabulary }, membership: { id: "self", memberType: "MEMBER" } },
  api: async () => ({ data: { items: [] } }), navigate() {},
});

test("the real global search header and open overlay follow vocabulary after organization context changes", async () => {
  const root = createRoot(document.querySelector("main")!);
  const render = (value: ReturnType<typeof context>) => act(async () => root.render(
    <LocalizationProvider preferences={{ locale: "pt-BR" }}><GlobalSearch context={value} /></LocalizationProvider>,
  ));
  try {
    await render(context());
    const trigger = document.querySelector(".platform-global-search")!;
    assert.equal(trigger.querySelector("span")!.textContent, "Pesquisar na organização");
    assert.equal(trigger.getAttribute("aria-label"), "Pesquisar na organização");
    assert.equal(trigger.querySelector("kbd")!.textContent, "Ctrl K");
    assert.match(document.querySelector(".platform-global-search")!.getAttribute("title")!, /Pesquisar papéis, círculos, membros, projetos/);
    await act(async () => (document.querySelector(".platform-global-search") as HTMLButtonElement).click());
    assert.equal(document.querySelector<HTMLInputElement>(".platform-search-overlay input")!.placeholder, "Papéis, círculos, membros, projetos…");
    await render(context({ circle: "Área", role: "Cargo", member: "Pessoa" }, "other-org"));
    assert.match(document.querySelector(".platform-global-search")!.getAttribute("title")!, /Pesquisar Cargo, Área, Pessoa, projetos/);
    assert.equal(document.querySelector<HTMLInputElement>(".platform-search-overlay input")!.placeholder, "Cargo, Área, Pessoa, projetos…");
    assert.doesNotMatch(document.querySelector(".platform-search-overlay input")!.getAttribute("placeholder")!, /Papéis|círculos|membros/);
  } finally { await act(async () => root.unmount()); }
});

test("default vocabulary retains localized global search text", async () => {
  const root = createRoot(document.querySelector("main")!);
  try {
    await act(async () => root.render(
      <LocalizationProvider preferences={{ locale: "en-US" }}><GlobalSearch context={context()} /></LocalizationProvider>,
    ));
    assert.match(document.querySelector(".platform-global-search")!.getAttribute("title")!, /Search roles, circles, members, projects/);
    await act(async () => (document.querySelector(".platform-global-search") as HTMLButtonElement).click());
    assert.equal(document.querySelector<HTMLInputElement>(".platform-search-overlay input")!.placeholder, "Roles, circles, members, projects…");
  } finally { await act(async () => root.unmount()); }
});

async function enterSearchQuery() {
  // Opening the dialog shows recent rooms. A query starts the server search.
  const input = document.querySelector<HTMLInputElement>(".platform-search-overlay input")!;
  const setValue = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value")!.set!;
  await act(async () => {
    setValue.call(input, "Guia");
    input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  });
}

test("returning to search clears stale titles and ignores responses from before reconnect", async () => {
  const root = createRoot(document.querySelector("main")!);
  const hit = { type: "knowledge-page", id: "00000000-0000-4000-8000-000000000001", title: "Guia interno" };
  const pending: Array<(items: typeof hit[]) => void> = [];
  const api = () => new Promise(resolve => {
    pending.push(items => resolve({ data: { items } }));
  });
  const hasHit = () => document.querySelector(".platform-search-item")?.textContent;
  try {
    await act(async () => root.render(
      <LocalizationProvider preferences={{ locale: "pt-BR" }}>
        <GlobalSearch context={{ ...context(), api }} />
      </LocalizationProvider>,
    ));
    await act(async () => document.querySelector<HTMLButtonElement>(".platform-global-search")!.click());
    assert.equal(pending.length, 0);
    await enterSearchQuery();
    await act(async () => pending.shift()!([hit]));
    assert.equal(hasHit(), hit.title);
    await act(async () => { window.dispatchEvent(new Event("focus")); });
    assert.equal(hasHit(), undefined);
    assert.equal(document.querySelector(".platform-search-overlay footer"), null);
    const late = pending.shift()!;
    await act(async () => { window.dispatchEvent(new Event("online")); });
    await act(async () => pending.shift()!([]));
    await act(async () => late([hit]));
    assert.equal(hasHit(), undefined);
    assert.ok(document.querySelector(".platform-search-overlay .empty-state"));
    assert.equal(document.querySelector(".platform-search-overlay footer")?.textContent, "0 resultados");
    await act(async () => { window.dispatchEvent(new dom.window.PageTransitionEvent("pageshow", { persisted: true })); });
    assert.equal(pending.length, 1);
  } finally { await act(async () => root.unmount()); }
});

test("visible search refreshes serially, keeps focus and releases its timer on close", async t => {
  const root = createRoot(document.querySelector("main")!);
  const hit = { type: "knowledge-page", id: "00000000-0000-4000-8000-000000000001", title: "Guia interno" };
  const pending: Array<(items: typeof hit[]) => void> = [];
  const api = () => new Promise(resolve => pending.push(items => resolve({ data: { items } })));
  const timers = new Map<number, () => void>();
  let number = 100000;
  let hidden = true;
  const set = window.setTimeout.bind(window);
  const clear = window.clearTimeout.bind(window);
  t.mock.method(window, "setTimeout", (cb: () => void, delay: number, ...args: unknown[]) => {
    if (delay !== 15000) return set(cb, delay, ...args);
    timers.set(++number, cb);
    return number;
  });
  t.mock.method(window, "clearTimeout", (id: number) => {
    if (!timers.delete(id)) clear(id);
  });
  Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
  const tick = async () => {
    assert.equal(timers.size, 1);
    const [id, callback] = Array.from(timers)[0];
    timers.delete(id);
    await act(async () => callback());
  };
  try {
    await act(async () => root.render(
      <LocalizationProvider preferences={{ locale: "pt-BR" }}>
        <GlobalSearch context={{ ...context(), api }} />
      </LocalizationProvider>,
    ));
    await act(async () => document.querySelector<HTMLButtonElement>(".platform-global-search")!.click());
    assert.equal(pending.length, 0);
    await enterSearchQuery();
    await act(async () => pending.shift()!([hit]));
    const target = document.querySelector<HTMLButtonElement>(".platform-search-item")!;
    target.focus();
    await tick();
    assert.equal(pending.length, 0);
    hidden = false;
    await tick();
    assert.equal(timers.size, 0);
    assert.equal(document.activeElement, target);
    await act(async () => pending.shift()!([hit]));
    assert.equal(document.activeElement, target);
    await tick();
    await act(async () => pending.shift()!([]));
    assert.equal(document.activeElement, document.querySelector(".platform-search-overlay input"));
    assert.equal(timers.size, 1);
  } finally {
    await act(async () => root.unmount());
    Reflect.deleteProperty(document, "hidden");
  }
  assert.equal(timers.size, 0);
});
