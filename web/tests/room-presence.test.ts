import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";

test("room refresh skips only an explicit presence change, not legacy messages or reconnects", async () => {
  const vite = await createServer({
    root: new URL("../", import.meta.url).pathname,
    configFile: false,
    logLevel: "error",
    server: { middlewareMode: true, watch: null, hmr: false, ws: false },
    appType: "custom",
  });
  try {
    const { roomNeedsRead, roomMembers } = await vite.ssrLoadModule(
      "/src/features/collaboration/RoomView.tsx",
    );
    const peers = Array.from({ length: 1000 }, (_, i) => "member" + i);
    assert.equal(roomMembers(peers, [...peers]), peers);
    assert.deepEqual(roomMembers(peers, peers.slice(1)), peers.slice(1));
    assert.deepEqual(roomMembers(["a", "b"], ["a", "c"]), ["a", "c"]);
    assert.equal(roomNeedsRead({ full: false, presenceOnly: true }), false);
    assert.equal(roomNeedsRead({ full: true, presenceOnly: true }), true);
    assert.equal(roomNeedsRead({ full: true }), true);
    assert.equal(roomNeedsRead({ full: false }), true);
    assert.equal(roomNeedsRead({ members: [] }), true);
    assert.equal(roomNeedsRead({ full: false, presenceOnly: "true" }), true);
  } finally {
    await vite.close();
  }
});
