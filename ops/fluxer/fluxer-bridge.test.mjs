import assert from "node:assert/strict";
import test from "node:test";
import { fromFluxer, fromOrgMap, toFluxer } from "../../packages/contracts/fluxer-bridge.ts";

const origin = "https://frame.example";
const frame = {};
const read = (receive, data) => receive({ source: frame, origin, data }, frame, origin);
const uuid = "46cc7df1-598b-4f2a-ac86-676077bfd999";
const guildId = "123456789012345678";
const viewer = { type: "orgmap:viewer", value: "a".repeat(64) };
const doc = { type: "orgmap:document", active: true };

test("both directions require the pinned origin, exact live frame and correct sender", () => {
  for (const [receive, data, opposite] of [[fromFluxer, viewer, doc], [fromOrgMap, doc, viewer]]) {
    const event = { data, source: frame, origin };
    assert.equal(read(receive, data), data);
    assert.equal(receive(event, {}, origin), undefined);
    assert.equal(receive({ ...event, source: null }, null, origin), undefined);
    assert.equal(receive(event, frame, origin + ".other"), undefined);
    for (const bad of [opposite, null, [], {}, { type: "toString" }, { type: "orgmap:unknown" }])
      assert.equal(read(receive, bad), undefined);
  }
});

test("malformed state, object references and confirmations never reach the host", () => {
  for (const data of [
    { ...viewer, value: "confirmed" },
    { type: "orgmap:location", path: "", threadId: {} },
    { type: "orgmap:right", kind: "thread", open: "false" },
    { type: "orgmap:open-board", boardId: "../x" },
    { type: "orgmap:pick", request: uuid, guildId: 42 },
    { type: "orgmap:space-result", requestId: uuid, ok: 1 },
    { type: "orgmap:channel-result", operationId: uuid, refused: "true" },
    ...[-1, 0.5, 641, NaN].map((left) => ({ type: "orgmap:layout", left })),
  ]) assert.equal(read(fromFluxer, data), undefined);
  for (const value of ["login", "checking", "unavailable", viewer.value])
    assert.equal(read(fromFluxer, { ...viewer, value }).value, value);
});

test("channel approval crosses the bridge with a scoped target and validated overrides", () => {
  const rule = { id: guildId, type: 0, allow: "0", deny: "1024" };
  const draft = { type: 0, name: "projeto", parent_id: null, permission_overwrites: [rule] };
  const approval = { type: "orgmap:channel-create", guildId, operationId: uuid, draft };
  let sent;
  toFluxer({ postMessage: (...args) => { sent = args; } }, approval, origin);
  assert.deepEqual(sent, [approval, origin]);
  assert.equal(read(fromOrgMap, sent[0]), approval);
  for (const change of [
    { type: 998 }, { name: "../outro" }, { parent_id: "bad" },
    { permission_overwrites: [{ ...rule, allow: true }] },
    { permission_overwrites: Array(101).fill(rule) },
  ]) assert.equal(read(fromOrgMap, { ...approval, draft: { ...draft, ...change } }), undefined);
  assert.equal(read(fromOrgMap, { ...doc, active: "true" }), undefined);
  assert.equal(read(fromOrgMap, { type: "orgmap:switch-account", previous: "login" }), undefined);
});

test("resource cancellation and optional conversation fields survive transfer", () => {
  const cancelled = { type: "orgmap:resource", request: uuid };
  const location = { type: "orgmap:location", path: "", threadId: undefined };
  assert.equal(read(fromOrgMap, cancelled), cancelled);
  assert.equal(read(fromFluxer, location), location);
  assert.equal(read(fromOrgMap, { ...cancelled, id: "bad" }), undefined);
});

test("only scoped space dialogs, enabled channel kinds and viewer digests cross the bridge", () => {
  const open = { type: "orgmap:open-space-modal", guildId, request: uuid, allowed: [0, 2, 13, 998] };
  const submit = { type: "orgmap:space-dialog", request: uuid, action: "submit", requestId: uuid,
    space: { type: 13, name: "Conversa", isPrivate: true } };
  assert.equal(read(fromFluxer, open), open);
  assert.equal(read(fromOrgMap, submit), submit);
  assert.equal(read(fromFluxer, { ...open, allowed: [0, 88] }), undefined);
  assert.equal(read(fromOrgMap, { ...submit, request: "stale" }), undefined);
  assert.equal(read(fromOrgMap, { ...submit, space: { name: "X", type: 88 } }), undefined);
  assert.equal(read(fromFluxer, {type: "orgmap:painted", value: "ready"}), undefined);
});

test("deliberation actions require a scoped OrgMap room, card and native channel", () => {
  const nativePath = "/channels/" + guildId + "/123456789012345679";
  const roomPath = "/channels/" + uuid;
  const open = { type: "orgmap:open-deliberation", id: uuid, organization: uuid, nativePath };
  const draft = { type: "orgmap:deliberation-draft", href: roomPath + "?fluxerMessage=123456789012345680" };
  const room = { type: "orgmap:room", nativePath, roomPath, deliberationLabel: "Nova deliberação",
    deliberationOrganization: uuid };
  assert.equal(read(fromFluxer, open), open);
  assert.equal(read(fromFluxer, draft), draft);
  assert.equal(read(fromOrgMap, room), room);
  assert.equal(read(fromOrgMap, { type: "orgmap:deliberation-panel", open: "true" }), undefined);
  assert.equal(read(fromOrgMap, { ...room, deliberationOrganization: "wrong" }), undefined);
  assert.equal(read(fromFluxer, { ...open, organization: "wrong" }), undefined);
  assert.equal(read(fromFluxer, { ...open, nativePath: "/channels/@me" }), undefined);
  assert.equal(read(fromFluxer, { ...draft, href: "https://elsewhere.example" + roomPath }), undefined);
  assert.equal(read(fromFluxer, { ...draft, href: roomPath + "?fluxerThread=123456789012345680" }), undefined);
});
