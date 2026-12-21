import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { fromFluxer, fromOrgMap } from "../../packages/contracts/fluxer-bridge.ts";
import { connectOrgMap } from "./embedded-client.ts";

const origin = process.env.ORGMAP_FLUXER_SHELL_ORIGIN || "http://qa.orgmap.localhost:5289";

test("navigation messages validate the viewport anchor, creation mode and command", () => {
  const source = {};
  const read = (fn, data) => fn({ source, origin, data }, source, origin);
  const menu = { type: "orgmap:action", action: "menu", x: 932, y: 42.5, favorite: false };
  assert.equal(read(fromFluxer, menu), menu);
  for (const invalid of [{x: NaN}, {y: -1}, {action: "reload"}, {favorite: "yes"}, {request: "x"}])
    assert.equal(read(fromFluxer, {...menu, ...invalid}), undefined);
  assert.equal(read(fromOrgMap, {type: "orgmap:navigation", creation: "admin", menuOpen: false}), undefined);
  assert.equal(read(fromOrgMap, {type: "orgmap:channel-command", action: "logout"}), undefined);
});

test("navigation activates only with a pinned host and a desktop lane, then scopes commands to their originating conversation", async () => {
  const dom = new JSDOM(`<main id="root">
    <button data-flx="app.generic-channel-item.long-pressable.click" data-scroll-id="channel-link" data-om-resource><span id="resource">Página</span></button>
    <button data-flx="app.generic-channel-item.long-pressable.click" id="regular">Canal</button>
    <button data-om-mobile></button><div data-om-lane="channels"><button data-om-action="direct"></button></div>
    <button data-om-action="menu"></button>
    <button data-flx="channel.channel-header.icon-button.toggle-favorite" aria-pressed="false"></button>
    <span data-flx="channel.channel-header.overflow-slot.notifications"><button></button></span>
    <button data-flx="channel.channel-header.channel-header-icon.toggle-members"></button>
    <button data-om-fold="members"></button>
  </main>`, {url: "https://chat.example/channels/123456789012345678/223456789012345678", pretendToBeVisual: true});
  const {window} = dom;
  const {document} = window;
  const host = {postMessage: (data, target) => { assert.equal(target, origin); received.push(data); }};
  const received = [];
  Object.defineProperty(window, "parent", {value: host});
  const globals = {
    window, document, location: window.location, Element: window.Element, HTMLElement: window.HTMLElement, Event: window.Event,
    MutationObserver: window.MutationObserver, ResizeObserver: class {},
    requestAnimationFrame: window.requestAnimationFrame.bind(window),
  };
  const saved = Object.getOwnPropertyDescriptors(globalThis);
  Object.assign(globalThis, globals);
  try {
    document.querySelector("main").getClientRects = () => [{}];
    const send = (data, sender = origin) =>
      window.dispatchEvent(new window.MessageEvent("message", {source: host, origin: sender, data}));
    await new Promise(resolve => setImmediate(resolve));
    connectOrgMap();
    const enabled = () => document.documentElement.hasAttribute("data-orgmap-navigation");
    const state = {type: "orgmap:navigation", creation: "none", menuOpen: false};
    assert.equal(received.find(x => x.type === "orgmap:navigation-ready").enabled, true);
    assert.equal(enabled(), false);
    send(state, "https://unrelated.example");
    assert.equal(enabled(), false);
    send(state);
    assert.equal(enabled(), true);
    const click = selector => document.querySelector(selector).click();
    send({type:"orgmap:document", active:true});
    click("#resource");
    assert.equal(received.some(x => x.type === "orgmap:resume"), false);
    click("#regular");
    assert.equal(received.at(-1).type, "orgmap:resume");
    send({type:"orgmap:document", active:false});
    click('[data-om-action="direct"]');
    assert.equal(received.at(-1).action, "direct");
    click('[data-om-action="menu"]');
    const menu = received.at(-1);
    assert.equal(menu.notifications, true);
    assert.equal(menu.favorite, false);
    let favorites = 0;
    document.querySelector("[aria-pressed]").onclick = () => favorites++;
    const command = {type: "orgmap:channel-command", request: menu.request, action: "favorite"};
    send({...command, request: undefined});
    assert.equal(favorites, 0);
    send(command);
    send(command);
    assert.equal(favorites, 1);
    click('[data-om-action="menu"]');
    window.history.pushState({}, "", "/channels/@me");
    send({...command, request: received.at(-1).request});
    assert.equal(favorites, 1);
    let members = 0;
    document.querySelector('[data-flx$="toggle-members"]').onclick = () => members++;
    click("[data-om-fold]");
    assert.equal(members, 1);
    window.innerWidth = 390;
    send(state);
    assert.equal(enabled(), false);
    const compact = () => document.documentElement.hasAttribute("data-om-compact");
    assert.equal(compact(), false);
    send({...state, compact:true});
    assert.equal(compact(), true);
    click("[data-om-mobile]");
    assert.equal(compact(), false);
    click("[data-om-mobile]");
    assert.equal(compact(), true);
    document.querySelector("[data-om-mobile]").remove();
    send({...state, compact:true});
    assert.equal(compact(), false);
    assert.deepEqual(received.filter(x=>x.type==="orgmap:mobile-tools").map(x=>x.compact), [true,false,true,false]);
    const workspace = document.createElement("button");
    workspace.setAttribute("data-om-workspace", "");
    document.querySelector("main").append(workspace);
    send({...state, compact:true});
    assert.equal(compact(), true);
    workspace.click();
    assert.deepEqual(received.at(-1), {type:"orgmap:mobile-tools", compact:false, list:true});
    send({type:"orgmap:close-tools"});
    assert.equal(compact(), true);
    assert.equal(document.activeElement, workspace);
    window.innerWidth = 1200;
    send({...state, compact:true});
    assert.equal(compact(), false);
    assert.equal(enabled(), true);
    await new Promise(resolve => setImmediate(resolve));
  } finally {
    dom.window.close();
    for (const key of Object.keys(globals)) {
      if (saved[key]) Object.defineProperty(globalThis, key, saved[key]);
      else delete globalThis[key];
    }
  }
});
