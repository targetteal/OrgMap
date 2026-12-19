import { presentBoard } from "../../../../server/modules/collaboration/presentation";
import assert from "node:assert/strict";
import test from "node:test";
import * as Y from "yjs";
import { mergeSnapshot } from "../../../../server/modules/collaboration/documents";
import { encode } from "./model";

function fixture() {
  const doc = new Y.Doc(),
    frame = crypto.randomUUID();
  doc.getMap("frames").set(frame, "Perguntas em aberto");
  const card = new Y.Map<unknown>();
  doc.getMap("cards").set(crypto.randomUUID(), card);
  card.set("x", 20);
  card.set("y", 40);
  card.set("body", new Y.Text("Ideia"));
  card.set("frameId", frame);
  return { doc, frame, card };
}
function save(doc: Y.Doc) {
  return mergeSnapshot(
    "board",
    null,
    encode(Y.encodeStateAsUpdate(doc)),
    crypto.randomUUID(),
  );
}
test("molduras sobrevivem ao snapshot e dissolução concorrente preserva o cartão", () => {
  const { doc, frame } = fixture(),
    other = new Y.Doc();
  Y.applyUpdate(other, save(doc));
  doc.getMap("frames").delete(frame);
  const card = Array.from(other.getMap<Y.Map<unknown>>("cards").values())[0];
  card.set("x", 120);
  Y.applyUpdate(other, Y.encodeStateAsUpdate(doc));
  const restored = new Y.Doc();
  Y.applyUpdate(restored, save(other));
  assert.equal(restored.getMap("frames").size, 0);
  assert.equal(
    Array.from(restored.getMap<Y.Map<unknown>>("cards").values())[0].get("x"),
    120,
  );
});
test("molduras rejeitam ids malformados, títulos vazios, tipos e excesso de registros", () => {
  for (const title of [" ", "A".repeat(81), 123, { label: "Teste" }]) {
    const { doc, frame } = fixture();
    doc.getMap("frames").set(frame, title);
    assert.throws(() => save(doc));
  }
  const { doc, card } = fixture();
  card.set("frameId", "qualquer");
  assert.throws(() => save(doc));
  card.delete("frameId");
  for (let i = 0; i < 100; i++)
    doc.getMap("frames").set(crypto.randomUUID(), "Oficina");
  assert.throws(() => save(doc));
});

test("condutor controla a apresentação e transferência invalida comandos anteriores", () => {
  const { doc, frame } = fixture();
  const owner = crypto.randomUUID(),
    peer = crypto.randomUUID(),
    third = crypto.randomUUID();
  const first = presentBoard(
    save(doc),
    { action: "start", frameId: frame },
    owner,
    true,
  );
  Y.applyUpdate(doc, first.snapshot);
  const workshop = doc.getMap("workshop"),
    sessionId = workshop.get("sessionId");
  assert.equal(workshop.get("presenterId"), owner);
  for (const action of ["stop", "recover", "go", "transfer"]) {
    assert.throws(() =>
      presentBoard(
        first.snapshot,
        { action, frameId: frame, sessionId, memberId: third },
        peer,
        false,
      ),
    );
  }
  const offered = presentBoard(
    first.snapshot,
    { action: "transfer", sessionId, memberId: peer },
    owner,
    true,
  );
  Y.applyUpdate(doc, offered.snapshot);
  assert.equal(workshop.get("presenterId"), owner);
  const inviteId = workshop.get("inviteId");
  const accept = { action: "accept", sessionId, inviteId };
  assert.throws(() =>
    presentBoard(
      offered.snapshot,
      accept,
      peer,
      false,
      Number(workshop.get("inviteUntil")),
    ),
  );
  assert.throws(() => presentBoard(offered.snapshot, accept, third, false));
  const forgery = new Y.Doc();
  Y.applyUpdate(forgery, offered.snapshot);
  forgery.getMap("workshop").set("inviteeId", third);
  assert.throws(() =>
    mergeSnapshot(
      "board",
      offered.snapshot,
      encode(Y.encodeStateAsUpdate(forgery)),
      third,
    ),
  );
  forgery.destroy();
  const next = presentBoard(offered.snapshot, accept, peer, false);
  assert.throws(() =>
    presentBoard(next.snapshot, { action: "stop", sessionId }, owner, true),
  );
  Y.applyUpdate(doc, next.snapshot);
  assert.equal(workshop.get("presenterId"), peer);
  const restored = presentBoard(
    next.snapshot,
    { action: "recover", sessionId: workshop.get("sessionId") },
    owner,
    true,
  );
  Y.applyUpdate(doc, restored.snapshot);
  assert.equal(workshop.get("presenterId"), owner);
  const vector = Y.encodeStateVector(doc);
  doc.getMap("frames").delete(frame);
  const merged = mergeSnapshot(
    "board",
    restored.snapshot,
    encode(Y.encodeStateAsUpdate(doc, vector)),
    peer,
  );
  workshop.set("presenting", false);
  assert.throws(() =>
    mergeSnapshot(
      "board",
      merged,
      encode(Y.encodeStateAsUpdate(doc, vector)),
      peer,
    ),
  );
  const end = presentBoard(
    merged,
    { action: "stop", sessionId: workshop.get("sessionId") },
    owner,
    true,
  );
  const check = new Y.Doc();
  Y.applyUpdate(check, end.snapshot);
  assert.equal(check.getMap("workshop").has("presenterId"), false);
});

import { agendaPosition } from "./BoardAgendaModel";
test("a note near the lower edge produces a valid page placement", () => {
  const { doc, card } = fixture();
  card.delete("frameId");
  card.set("x", 100);
  card.set("y", 1440);
  const cards = doc.getMap("cards");
  const position = agendaPosition(doc, 1, [...cards.keys()]);
  assert.deepEqual(position, { x: 372, y: 1440 });
  const linked = new Y.Map();
  cards.set(crypto.randomUUID(), linked);
  linked.set("pageId", crypto.randomUUID());
  linked.set("x", position.x);
  linked.set("y", position.y);
  assert.doesNotThrow(() => save(doc));
  doc.destroy();
});
