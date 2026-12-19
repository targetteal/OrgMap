import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import * as Y from "yjs";
// @ts-expect-error The Freero sandbox imports this untyped JavaScript module.
import { connectNative } from "./nativeSync.js";

type Position = { x: number; y: number };
type Element = Position & { type: string };
type Inbound =
  { type: "rebase"; bytes: Uint8Array } | { type: "saved"; sequence: number };
type SnapshotMessage = {
  type: "update" | "rebased";
  bytes: Uint8Array;
  sequence: number;
};
type Outbound = { type: "connected" } | SnapshotMessage;

const origin = { x: 0, y: 0 };
const localPosition = { x: 20, y: 10 };
const teamPosition = { x: 80, y: 50 };
const nextTeamPosition = { x: 120, y: 30 };

function element(position: Position): Element {
  return { type: "rect", ...position };
}

function elements(doc: Y.Doc) {
  return doc.getMap<Element>("elements");
}

function setup(t: TestContext, localClientId: number, teamClientId: number) {
  const original = new Y.Doc();
  original.clientID = 1;
  elements(original).set("shape", element(origin));
  elements(original).set("other", element(origin));
  const checkpoint = Y.encodeStateAsUpdate(original);
  original.destroy();

  const local = new Y.Doc();
  const team = new Y.Doc();
  local.clientID = localClientId;
  team.clientID = teamClientId;
  Y.applyUpdate(local, checkpoint);
  Y.applyUpdate(team, checkpoint);

  const outbound: Outbound[] = [];
  const movements: [string, Position, Element][] = [];
  const port = {
    onmessage: undefined as ((event: { data: Inbound }) => void) | undefined,
    postMessage(message: Outbound) {
      outbound.push(message);
    },
    close() {},
  };
  const stop = connectNative(
    Y,
    local,
    port,
    undefined,
    () => {},
    (id: string, local: Position, saved: Element) =>
      movements.push([id, local, saved]),
  );
  t.after(() => {
    stop();
    local.destroy();
    team.destroy();
  });
  const deliver = (data: Inbound) => {
    assert.ok(port.onmessage);
    port.onmessage({ data });
  };
  const expectMessage = (type: SnapshotMessage["type"]): SnapshotMessage => {
    const message = outbound.shift();
    assert.ok(message && message.type !== "connected");
    assert.equal(message.type, type);
    assert.deepEqual(outbound, []);
    return message;
  };
  assert.deepEqual(outbound.splice(0), [{ type: "connected" }]);

  const rebase = () => {
    deliver({ type: "rebase", bytes: Y.encodeStateAsUpdate(team) });
    const message = expectMessage("rebased");
    Y.applyUpdate(team, message.bytes);
    assert.deepEqual(elements(team).toJSON(), elements(local).toJSON());
    return message;
  };
  const moveLocally = (id: string, position: Position) => {
    elements(local).set(id, element(position));
    return expectMessage("update");
  };
  return { team, movements, deliver, rebase, moveLocally };
}

for (const [localClientId, teamClientId] of [
  [3, 2],
  [2, 3],
]) {
  test(`rebase preserves the saved move when local Yjs ID is ${localClientId > teamClientId ? "higher" : "lower"}`, (t) => {
    const { team, movements, rebase, moveLocally } = setup(
      t,
      localClientId,
      teamClientId,
    );
    const pending = moveLocally("shape", localPosition);
    elements(team).set("shape", element(teamPosition));

    const naiveMerge = new Y.Doc();
    t.after(() => naiveMerge.destroy());
    Y.applyUpdate(naiveMerge, Y.encodeStateAsUpdate(team));
    Y.applyUpdate(naiveMerge, pending.bytes);
    assert.deepEqual(
      elements(naiveMerge).get("shape"),
      element(localClientId > teamClientId ? localPosition : teamPosition),
    );

    rebase();
    assert.deepEqual(elements(team).get("shape"), element(teamPosition));
    assert.deepEqual(movements, [
      ["shape", localPosition, element(teamPosition)],
    ]);
  });
}

test("rebase merges distinct moves and does not report an acknowledged move as pending", (t) => {
  const { team, movements, deliver, rebase, moveLocally } = setup(t, 3, 2);
  moveLocally("other", localPosition);
  elements(team).set("shape", element(teamPosition));
  const merged = rebase();
  assert.deepEqual(elements(team).get("shape"), element(teamPosition));
  assert.deepEqual(elements(team).get("other"), element(localPosition));
  assert.deepEqual(movements, []);

  deliver({ type: "saved", sequence: merged.sequence });
  elements(team).set("other", element(nextTeamPosition));
  rebase();
  assert.deepEqual(elements(team).get("other"), element(nextTeamPosition));
  assert.deepEqual(movements, []);
});
