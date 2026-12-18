import assert from "node:assert/strict";
import { test } from "node:test";
import { watchWorkspaceReturn } from "../src/workspace-access.ts";

function session(hidden = false) {
  const network = new EventTarget();
  const page = Object.assign(new EventTarget(), { hidden });
  const events: string[] = [];
  const dispose = watchWorkspaceReturn(network, page,
    () => events.push("conceal"), () => events.push("verify"));
  return {
    events, dispose,
    online: () => network.dispatchEvent(new Event("online")),
    visible(show: boolean) {
      page.hidden = !show;
      page.dispatchEvent(new Event("visibilitychange"));
    },
  };
}

test("a visible workspace rechecks membership on reconnect without a focus event", () => {
  const s = session();
  assert.deepEqual(s.events, []);
  s.online();
  assert.deepEqual(s.events, ["conceal", "verify"]);
  s.dispose();
  s.online();
  s.visible(false);
  s.visible(true);
  assert.deepEqual(s.events, ["conceal", "verify"]);
});

test("a hidden workspace waits until foreground before authorizing the visit", () => {
  const s = session(true);
  s.online();
  assert.deepEqual(s.events, ["conceal", "conceal"]);
  s.visible(true);
  s.visible(false);
  s.visible(true);
  assert.deepEqual(s.events.slice(2), ["verify", "conceal", "verify"]);
  s.dispose();
});
