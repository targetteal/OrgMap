import assert from "node:assert/strict";
import test from "node:test";
import * as Y from "yjs";
import { writer, hydrate, type Outbox } from "./model";
import { project, place } from "./projection";
import { markBatch, rememberBatch, undoBatch } from "./sources";

test("reenvio preserva chave e lote até confirmação e envia a edição seguinte isolada", async () => {
  const boxes: Outbox = { queued: [] },
    remote = new Y.Doc(),
    local = new Y.Doc();
  const calls: { key: string; data: string }[] = [];
  const w = writer(
    async (data, key) => {
      calls.push({ data, key });
      hydrate(remote, [data]);
      if (calls.length === 1) throw Error("resposta perdida");
    },
    () => {},
    boxes,
  );
  local.on("update", w.push);
  local.getText().insert(0, "A");
  await w.flush();
  local.getText().insert(1, "B");
  w.close();
  const next = new Y.Doc();
  const restored = writer(
    async (data, key) => {
      calls.push({ key, data });
      hydrate(remote, [data]);
    },
    () => {},
    boxes,
  );
  restored.recover(next);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(calls.length, 3);
  assert.deepEqual(calls[0], calls[1]);
  assert.notEqual(calls[2].key, calls[1].key);
  assert.equal(remote.getText().toString(), "AB");
  assert.equal(next.getText().toString(), "AB");
  assert.equal(restored.dirty(), false);
  restored.close();
  local.destroy();
  remote.destroy();
  next.destroy();
});
test("a projeção preserva direção e recusa vínculos inconsistentes antes de editar", () => {
  const map = {
    id: "map",
    nodes: [
      { id: "a", label: "Teste" },
      { id: "b", label: "Entrega" },
    ],
    edges: [{ source: "a", target: "b", sourceSign: "+", targetSign: "−" }],
  };
  assert.throws(() => project({ ...map, nodes: map.nodes.slice(0, 1) }));
  assert.throws(() => project({ ...map, nodes: [...map.nodes, map.nodes[1]] }));
  const doc = new Y.Doc();
  place(doc, project(map), (fn) => doc.transact(fn));
  const [a, b] = doc.getMap("cards").keys();
  assert.deepEqual([...doc.getMap("edges").values()], [{ from: a, to: b }]);
  const hex = project({
    id: "map",
    schemaVersion: "1.0.0",
    hexagons: [{ id: "a", title: "Etapa" }],
    clusters: [{ id: "a", title: "Campo" }],
    relations: [
      {
        sourceType: "hexagon",
        source: "a",
        targetType: "cluster",
        target: "a",
      },
    ],
  });
  assert.deepEqual(hex.links, [{ from: "hexagon/a", to: "cluster/a" }]);
  doc.destroy();
});
test("desfazer sugestão não apaga um bloco revisado por outra pessoa", () => {
  const doc = new Y.Doc(),
    root = doc.getXmlFragment("default");
  const paragraph = new Y.XmlElement("paragraph");
  root.push([paragraph]);
  rememberBatch("page", markBatch(doc, 0));
  paragraph.push([new Y.XmlText("Complemento")]);
  assert.equal(undoBatch("page", doc), false);
  assert.match(root.toString(), /Complemento/);
  doc.destroy();
});

test("duas transações válidas acima do limite agregado mantêm ordem, confirmação e identidade", async () => {
  const source = new Y.Doc(),
    replica = new Y.Doc();
  const sent: string[] = [];
  const w = writer(
    async (data, key) => {
      assert.ok(Buffer.from(data, "base64").length <= 1_000_000);
      sent.push(key);
      hydrate(replica, [data]);
    },
    () => {},
  );
  source.on("update", w.push);
  const text = source.getText();
  text.insert(0, "a".repeat(540000));
  text.insert(text.length, "b".repeat(540000));
  assert.equal(await w.acknowledged(), true);
  assert.equal(new Set(sent).size, 2);
  assert.equal(text.toString(), replica.getText().toString());
  w.close();
  source.destroy();
  replica.destroy();
});
