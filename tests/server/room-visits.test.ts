import { test } from "node:test";
import assert from "node:assert/strict";
import { recentResources } from "../../web/src/features/collaboration/RoomVisits.js";
import type { Catalog, Room } from "../../packages/contracts/collaboration.js";
const room = (id: string, kind: Room["kind"], personal = false): Room => ({
  id,
  kind,
  title: "Atual " + id,
  personal,
});
const data: Pick<Catalog, "enabled" | "rooms"> = {
  enabled: ["pages", "boards", "chat"],
  rooms: [
    room("p", "page", true),
    room("b", "board"),
    room("c", "channel"),
    room("dm", "dm"),
  ],
};
test("Resume uses only live titles and accessible rooms, omitting DMs and duplicate history", () => {
  const items = recentResources(data, ["b", "dm", "p", "gone", "b", "c"]);
  assert.deepEqual(
    items.map((x) => x.title),
    ["Atual b", "Atual p", "Atual c"],
  );
  assert.equal(items[1].personal, true);
  assert.deepEqual(
    items.map((x) => x.type),
    ["workspace-board", "knowledge-page", "workspace-channel"],
  );
});
test("Revoked access or disabling a plugin removes every corresponding shortcut", () => {
  const ids = ["p", "b", "c"];
  assert.deepEqual(recentResources({ ...data, rooms: [] }, ids), []);
  assert.deepEqual(
    recentResources({ ...data, enabled: ["pages"] }, ids).map((x) => x.id),
    ["p"],
  );
  assert.deepEqual(recentResources({ ...data, enabled: [] }, ids), []);
});
test("Retain six most recent accessible destinations", () => {
  const rooms = Array.from({ length: 9 }, (_, n) => room(String(n), "page"));
  assert.deepEqual(
    recentResources({ ...data, rooms }, [
      "gone",
      ...rooms.map((x) => x.id),
    ]).map((x) => x.id),
    ["0", "1", "2", "3", "4", "5"],
  );
});
