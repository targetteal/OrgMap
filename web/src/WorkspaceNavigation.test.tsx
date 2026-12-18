import { test } from "node:test";
import assert from "node:assert/strict";
import { act } from "react";
import { JSDOM } from "jsdom";
import { createRoot } from "react-dom/client";
import { moveRailFocus, useRailPreference } from "./WorkspaceNavigation";
const dom = new JSDOM('<div id="root"></div>', { url: "http://localhost" });
Object.assign(globalThis, {
  window: dom.window,
  document: dom.window.document,
  localStorage: dom.window.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
});
function Fixture({
  account,
  org,
  studio,
}: {
  account: string;
  org: string;
  studio: boolean;
}) {
  const rail = useRailPreference(account, org, studio);
  return (
    <nav onKeyDown={moveRailFocus}>
      <button onClick={rail.toggle} aria-expanded={rail.expanded} />
      <button className="nav-item">A</button>
      <button className="nav-item" disabled>
        B
      </button>
      <button className="nav-item">C</button>
    </nav>
  );
}
test("preferências isoladas por conta, organização e superfície", () => {
  const node = document.querySelector("#root")!;
  const root = createRoot(node);
  function render(account = "A", org = "1", studio = true) {
    act(() =>
      root.render(<Fixture account={account} org={org} studio={studio} />),
    );
    return node.querySelector("button")!.getAttribute("aria-expanded");
  }
  assert.equal(render(), "false");
  act(() => node.querySelector("button")!.click());
  assert.equal(render("B"), "false");
  assert.equal(render("A", "2"), "false");
  assert.equal(render(), "true");
  assert.equal(render("A", "1", false), "true");
  act(() => node.querySelector("button")!.click());
  assert.equal(render(), "true");
  assert.equal(render("A", "1", false), "false");
  act(() => root.unmount());
});
test("setas e extremos percorrem somente destinos habilitados", () => {
  const node = document.querySelector("#root")!;
  const root = createRoot(node);
  act(() => root.render(<Fixture account="B" org="1" studio />));
  const items = node.querySelectorAll<HTMLButtonElement>(".nav-item");
  for (const b of items)
    Object.defineProperty(b, "getClientRects", { value: () => [{}] });
  items[0].focus();
  for (const [key, index] of [
    ["ArrowDown", 2],
    ["ArrowDown", 0],
    ["ArrowUp", 2],
    ["Home", 0],
    ["End", 2],
  ] as const) {
    document.activeElement!.dispatchEvent(
      new dom.window.KeyboardEvent("keydown", { key, bubbles: true }),
    );
    assert.equal(document.activeElement, items[index]);
  }
  act(() => root.unmount());
});
