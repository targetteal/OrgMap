import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { JSDOM } from "jsdom";
import { createElement, useRef } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import type { Room } from "./model";
registerHooks({
  load(url, options, next) {
    if (url.endsWith(".css"))
      return { format: "module", source: "export {};", shortCircuit: true };
    return next(url, options);
  },
});
const { useReaderPair, ReaderDivider } = await import("./ReaderPair");
const dom = new JSDOM("<!doctype html><main></main>", {
  pretendToBeVisual: true,
});
for (const name of [
  "window",
  "document",
  "HTMLElement",
  "requestAnimationFrame",
] as const)
  Object.defineProperty(globalThis, name, {
    configurable: true,
    value: name === "window" ? dom.window : dom.window[name],
  });
const a: Room = { id: "a", title: "Primeira", kind: "page" };
const b: Room = { id: "b", title: "Outra", kind: "page" };
const personal: Room = { ...a, id: "p", personal: true };
const board: Room = { id: "board", title: "Quadro", kind: "board" };
const catalog = [a, b, personal, board];
function reader() {
  const host = document.createElement("div");
  const root = createRoot(host);
  let pair!: ReturnType<typeof useReaderPair>;
  function Harness({
    rooms,
    doc,
    source,
  }: {
    rooms: Room[];
    doc: Room;
    source: Room;
  }) {
    const ref = useRef<HTMLDivElement>(null);
    pair = useReaderPair(ref, doc, rooms, source);
    return createElement("div", { ref });
  }
  function render(rooms = catalog, doc = a, source = board) {
    flushSync(() =>
      root.render(createElement(Harness, { rooms, doc, source })),
    );
  }
  render();
  return {
    get pair() {
      return pair;
    },
    render,
    dispose: () => root.unmount(),
  };
}
test("comparison rechecks eligibility and drops stale references when access changes", () => {
  const ui = reader();
  try {
    assert.deepEqual(ui.pair.eligible, [a, b]);
    for (const id of ["p", "board", "a", "absent"]) {
      flushSync(() => ui.pair.open(id));
      assert.equal(ui.pair.reference, undefined);
    }
    flushSync(() => ui.pair.open("b"));
    assert.equal(ui.pair.reference, b);
    ui.render([a, personal, board]);
    assert.equal(ui.pair.reference, undefined);
    ui.render();
    assert.equal(ui.pair.reference, undefined);
    ui.render(catalog, a, { ...board, personal: true });
    flushSync(() => ui.pair.open("p"));
    assert.equal(ui.pair.reference, personal);
    ui.render();
    assert.equal(ui.pair.reference, undefined);
    ui.render(catalog, a, { ...board, kind: "channel" });
    assert.equal(ui.pair.eligible.length, 0);
  } finally {
    ui.dispose();
  }
});
test("a dirty reference survives promotion and cannot prevent editing a different page", () => {
  const ui = reader();
  try {
    flushSync(() => ui.pair.open("b"));
    ui.pair.dirty("b", true);
    assert.equal(ui.pair.busy("a"), false);
    assert.equal(ui.pair.busy(), true);
    flushSync(() => ui.pair.activate("a"));
    assert.equal(ui.pair.visible, a);
    ui.render(catalog, b);
    assert.equal(ui.pair.busy("b"), true);
    assert.equal(ui.pair.reference, undefined);
    ui.pair.dirty("b", false);
    assert.equal(ui.pair.busy(), false);
  } finally {
    ui.dispose();
  }
});
test("a divider supports keyboard resizing, limits and reset and leaves no stage styles", () => {
  Object.defineProperty(globalThis, "ResizeObserver", {
    configurable: true,
    value: class {
      observe() {}
      disconnect() {}
    },
  });
  const host = document.createElement("div"),
    stage = document.createElement("div");
  Object.defineProperty(stage, "clientWidth", { value: 1350 });
  const root = createRoot(host);
  flushSync(() =>
    root.render(createElement(ReaderDivider, { stage: { current: stage } })),
  );
  const separator = host.querySelector('[role="separator"]')!;
  const key = (key: string) =>
    flushSync(() => {
      separator.dispatchEvent(
        new dom.window.KeyboardEvent("keydown", {
          key,
          bubbles: true,
          shiftKey: true,
        }),
      );
    });
  key("ArrowLeft");
  assert.equal(stage.style.getPropertyValue("--rp-offset"), "-48px");
  key("Home");
  assert.equal(
    separator.getAttribute("aria-valuenow"),
    separator.getAttribute("aria-valuemin"),
  );
  key("End");
  assert.equal(
    separator.getAttribute("aria-valuenow"),
    separator.getAttribute("aria-valuemax"),
  );
  key("Enter");
  assert.equal(separator.getAttribute("aria-valuenow"), "0");
  root.unmount();
  assert.equal(stage.style.getPropertyValue("--rp-offset"), "");
});
