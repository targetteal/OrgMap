import { test } from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import { mergeSnapshot } from "../../server/modules/collaboration/documents.js";
import { styleRoot, htmlLimit } from "../../packages/contracts/page-studio.js";
import { reviewRoot } from "../../packages/contracts/page-review.js";
const ana = crypto.randomUUID(),
  bruno = crypto.randomUUID();
function send(doc: Y.Doc, current: Buffer | null = null, member = ana) {
  return mergeSnapshot(
    "page",
    current,
    Buffer.from(Y.encodeStateAsUpdate(doc)).toString("base64"),
    member,
  );
}
test("A troca de apresentação conserva a raiz de blocos e a fonte HTML", () => {
  const doc = new Y.Doc(),
    style = doc.getMap<string>(styleRoot);
  const embed = new Y.XmlElement("htmlEmbed");
  embed.setAttribute("code", "<h1>Dentro da página</h1>");
  embed.setAttribute("prompt", "Indicador da oficina");
  doc.getXmlFragment("default").push([embed]);
  style.set("code", "<h1>Página HTML</h1>");
  style.set("format", "html");
  style.set("cover", "mar");
  style.set("coverWidth", "full");
  const before = send(doc);
  style.set("format", "blocks");
  const copy = new Y.Doc();
  Y.applyUpdate(copy, send(doc, before));
  assert.equal(copy.getMap(styleRoot).get("coverWidth"), "full");
  assert.equal(copy.getMap(styleRoot).get("code"), style.get("code"));
  assert.equal(
    copy.getXmlFragment("default").toString(),
    doc.getXmlFragment("default").toString(),
  );
});
test("O serviço limita HTML e recusa capas remotas e atributos de execução", () => {
  const doc = new Y.Doc(),
    style = doc.getMap<string>(styleRoot);
  for (const [key, value] of [
    ["coverWidth", "auto"],
    ["cover", "https://example.invalid/foto"],
    ["position", "101"],
    ["allowScripts", "true"],
    ["code", "a".repeat(htmlLimit + 1)],
  ]) {
    style.set(key, value);
    assert.throws(() => send(doc));
    style.delete(key);
  }
  const block = new Y.XmlElement("htmlEmbed");
  doc.getXmlFragment("default").push([block]);
  for (const [key, value] of [
    ["prompt", "a".repeat(1501)],
    ["code", "a".repeat(htmlLimit + 1)],
    ["sandbox", "allow-scripts"],
  ]) {
    block.setAttribute(key, value);
    assert.throws(() => send(doc));
    block.removeAttribute(key);
  }
});
test("Comentários são anexados com autoria validada, sem reescrita por outro membro", () => {
  const doc = new Y.Doc(),
    thread = crypto.randomUUID(),
    events = doc.getMap<string>(reviewRoot);
  const root = {
    kind: "comment",
    author: ana,
    time: 1,
    thread,
    quote: "",
    start: "",
    end: "",
    text: "E o prazo?",
  };
  events.set(thread, JSON.stringify(root));
  assert.throws(() => send(doc, null, bruno));
  const first = send(doc);
  events.set(
    crypto.randomUUID(),
    JSON.stringify({
      ...root,
      author: bruno,
      time: 2,
      kind: "reply",
      text: "Até sexta",
    }),
  );
  const second = send(doc, first, bruno);
  events.set(thread, JSON.stringify({ ...root, text: "alterado" }));
  assert.throws(() => send(doc, second, bruno));
  events.delete(thread);
  assert.throws(() => send(doc, second, ana));
});
test("Uma resposta exige uma conversa existente e não pode trocar seu tipo", () => {
  const doc = new Y.Doc(),
    thread = crypto.randomUUID(),
    events = doc.getMap<string>(reviewRoot);
  const root = {
    kind: "comment",
    author: ana,
    time: 1,
    thread,
    quote: "",
    start: "",
    end: "",
    text: "Qual horário?",
  };
  events.set(crypto.randomUUID(), JSON.stringify({ ...root, kind: "reply" }));
  assert.throws(() => send(doc));
  events.set(thread, JSON.stringify(root));
  const saved = send(doc);
  events.set(
    crypto.randomUUID(),
    JSON.stringify({ ...root, kind: "accept", text: "" }),
  );
  assert.throws(() => send(doc, saved));
});

test("Sugestões de inserção exigem âncora única e exclusões exigem trecho", async () => {
  const { readReview } =
    await import("../../packages/contracts/page-review.js");
  const event = {
    author: ana,
    time: 123,
    kind: "suggest",
    thread: bruno,
    text: "um",
    quote: "",
    start: "AQ==",
    end: "AQ==",
  };
  const read = (patch: Partial<typeof event>) =>
    readReview(JSON.stringify({ ...event, ...patch }));
  assert.ok(read({}));
  assert.ok(read({ quote: "remover", text: "", end: "Ag==" }));
  assert.equal(read({ text: "" }), undefined);
  assert.equal(read({ end: "Ag==" }), undefined);
  assert.equal(read({ start: "", end: "" }), undefined);
  assert.equal(read({ text: "a\nb" }), undefined);
});

test("apenas a primeira decisão por sugestão é gravada, independentemente do relógio do autor", () => {
  const doc = new Y.Doc();
  const thread = crypto.randomUUID();
  const events = doc.getMap<string>(reviewRoot);
  const base = { author: ana, thread, start: "", end: "", quote: "", text: "", time: 100 };
  const block = new Y.XmlElement("paragraph");
  const text = new Y.XmlText("Antes");
  doc.getXmlFragment("default").insert(0,[block]);
  block.insert(0,[text]);
  const start = Buffer.from(Y.encodeRelativePosition(Y.createRelativePositionFromTypeIndex(text,0))).toString("base64");
  events.set(thread, JSON.stringify({ ...base, kind: "suggest", start, end:start, text: "Novo" }));
  const first = send(doc);
  const conflict = {status:409, code:"VERSION_CONFLICT"};
  for (const winner of ["accept", "reject"]) {
    const a = new Y.Doc();
    Y.applyUpdate(a, first);
    if(winner==="accept") ((a.getXmlFragment("default").get(0) as Y.XmlElement).get(0) as Y.XmlText).insert(0,"Novo");
    a.getMap(reviewRoot).set(crypto.randomUUID(), JSON.stringify({...base, kind:winner}));
    const saved = send(a, first);
    assert.deepEqual(send(a, saved),saved);
    for(const kind of ["accept","reject"]) {
      const b = new Y.Doc();
      Y.applyUpdate(b, first);
      b.getMap(reviewRoot).set(crypto.randomUUID(), JSON.stringify({...base, kind, author:bruno, time:1}));
      assert.throws(()=>send(b,saved,bruno),conflict);
      b.destroy();
    }
    a.getMap(reviewRoot).set(crypto.randomUUID(),JSON.stringify({...base,kind:"reject"}));
    assert.throws(()=>send(a,first),conflict);
    // A legacy document carrying a conflict can still receive unrelated edits.
    const legacy = Buffer.from(Y.encodeStateAsUpdate(a));
    a.getMap(reviewRoot).set(crypto.randomUUID(), JSON.stringify({...base,kind:"reply",text:"Histórico"}));
    assert.ok(send(a,legacy));
    a.destroy();
  }
  doc.destroy();
});

test("aceitar exige que a citação ainda esteja na âncora, mesmo que haja outra igual", () => {
  const doc = new Y.Doc();
  const thread = crypto.randomUUID();
  const block = new Y.XmlElement("paragraph");
  const line = new Y.XmlText("uma rodada e outra rodada");
  doc.getXmlFragment("default").insert(0, [block]);
  block.insert(0, [line]);
  const anchor = (offset: number) =>
    Buffer.from(Y.encodeRelativePosition(Y.createRelativePositionFromTypeIndex(line, offset))).toString("base64");
  const proposal = {
    thread, kind: "suggest", time: 10, author: ana, start: anchor(4),
    end: anchor(10), quote: "rodada", text: "conversa",
  };
  doc.getMap(reviewRoot).set(thread, JSON.stringify(proposal));
  const original = send(doc);
  const decision = new Y.Doc();
  Y.applyUpdate(decision, original);
  const change = (decision.getXmlFragment("default").get(0) as Y.XmlElement).get(0) as Y.XmlText;
  change.delete(4, 6);
  change.insert(4, "conversa");
  decision.getMap(reviewRoot).set(crypto.randomUUID(), JSON.stringify({
    thread, author: bruno, time: 11, kind: "accept", text: "", start: "", end: "", quote: "",
  }));
  line.insert(0, "Antes, ");
  const shifted = send(doc, original);
  const saved = send(decision, shifted, bruno);
  const result = new Y.Doc();
  Y.applyUpdate(result, saved);
  assert.equal(result.getXmlFragment("default").toString(), "<paragraph>Antes, uma conversa e outra rodada</paragraph>");
  line.delete(11, 6);
  line.insert(11, "escuta");
  const changed = send(doc, shifted);
  assert.throws(() => send(decision, changed, bruno), {status:409,code:"VERSION_CONFLICT"});
  doc.destroy();
  result.destroy();
  decision.destroy();
});
