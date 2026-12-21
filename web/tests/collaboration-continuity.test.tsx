import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { WorkspaceSurface } from "../src/WorkspaceSurface";
import { watchCatalog } from "../src/features/collaboration/watchCatalog";

test("workspace transition geometry is independent of private data and has no live controls", () => {
  for (const area of ["workspace", "pages", "boards", "chat"] as const) {
    const html = renderToStaticMarkup(createElement(WorkspaceSurface, { area }));
    assert.ok(html.includes('aria-hidden="true"'));
    assert.match(html, /continuity-rows/);
    assert.equal(html.includes("privacy-compose"), area === "chat");
    assert.doesNotMatch(html, /<(?:button|iframe|a |input|img|canvas)|tabindex/i);
    assert.equal(html.replace(/<[^>]+>/g, "").trim(), "");
  }
});

test("slow catalog reads survive polls, while return requires fresh checks and a single owner", t => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const page = Object.assign(new EventTarget(), { hidden: false });
  const network = new EventTarget();
  let pending = true;
  let owns = false;
  let reads = 0;
  const stop = watchCatalog(network, page, () => reads++, () => owns, () => pending);
  t.mock.timers.tick(9000);
  assert.equal(reads, 0);
  pending = false;
  t.mock.timers.tick(4500);
  assert.equal(reads, 1);
  page.hidden = true;
  page.dispatchEvent(new Event("visibilitychange"));
  network.dispatchEvent(new Event("online"));
  t.mock.timers.tick(9000);
  assert.equal(reads, 1);
  page.hidden = false;
  pending = true;
  page.dispatchEvent(new Event("visibilitychange"));
  assert.equal(reads, 2);
  owns = true;
  network.dispatchEvent(new Event("online"));
  t.mock.timers.tick(4500);
  assert.equal(reads, 2);
  pending = false;
  t.mock.timers.tick(4500);
  assert.equal(reads, 3);
  stop();
  owns = false;
  network.dispatchEvent(new Event("online"));
  page.dispatchEvent(new Event("visibilitychange"));
  t.mock.timers.tick(9000);
  assert.equal(reads, 3);
});
