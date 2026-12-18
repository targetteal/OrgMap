import { test } from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import { mergeSnapshot } from "../../server/modules/collaboration/documents.js";
import {
  pagePropertiesRoot,
  propertyLimit,
} from "../../packages/contracts/page-properties.js";
const member = crypto.randomUUID();
const entry = {
  label: "Prazo",
  value: "2027-03-15",
  mode: "pinned",
  kind: "date",
};
function merge(doc: Y.Doc, previous: Buffer | null = null) {
  return mergeSnapshot(
    "page",
    previous,
    Buffer.from(Y.encodeStateAsUpdate(doc)).toString("base64"),
    member,
  );
}
test("page properties merge concurrent layout and value changes without rewriting blocks", () => {
  const initial = new Y.Doc(),
    id = crypto.randomUUID();
  const p = new Y.XmlElement("paragraph"),
    text = new Y.XmlText();
  initial.getXmlFragment("default").push([p]);
  p.push([text]);
  text.insert(0, "Não apagar");
  const original = merge(initial);
  initial.getMap(pagePropertiesRoot).set(id, new Y.Map(Object.entries(entry)));
  const result = merge(initial, original);
  const a = new Y.Doc(),
    b = new Y.Doc();
  Y.applyUpdate(a, result);
  Y.applyUpdate(b, result);
  a.getMap<Y.Map<string>>(pagePropertiesRoot).get(id)!.set("mode", "hidden");
  b.getMap<Y.Map<string>>(pagePropertiesRoot)
    .get(id)!
    .set("value", "2027-05-01");
  const final = new Y.Doc();
  Y.applyUpdate(final, merge(b, merge(a, result)));
  assert.equal(
    final.getXmlFragment("default").toString(),
    "<paragraph>Não apagar</paragraph>",
  );
  assert.deepEqual(
    final.getMap<Y.Map<string>>(pagePropertiesRoot).get(id)?.toJSON(),
    { ...entry, mode: "hidden", value: "2027-05-01" },
  );
});
test("page properties reject unexpected keys, dates, visibility, foreign text as identity and excess entries", () => {
  for (const patch of [
    { mode: "other" },
    { value: "2027-02-29" },
    { kind: "page", value: "Título privado" },
    { other: "extra" },
    { label: " " },
  ]) {
    const doc = new Y.Doc();
    doc
      .getMap(pagePropertiesRoot)
      .set(
        crypto.randomUUID(),
        new Y.Map(Object.entries({ ...entry, ...patch })),
      );
    assert.throws(() => merge(doc));
  }
  const doc = new Y.Doc();
  for (let i = 0; i <= propertyLimit; i++)
    doc
      .getMap(pagePropertiesRoot)
      .set(crypto.randomUUID(), new Y.Map(Object.entries(entry)));
  assert.throws(() => merge(doc));
});

test("linked views keep the source ID and reject embedded data or mixed targets", () => {
  const doc = new Y.Doc();
  const reference = new Y.XmlElement("roomReference");
  doc.getXmlFragment("default").push([reference]);
  reference.setAttribute("roomId", crypto.randomUUID());
  const view = {
    collection: crypto.randomUUID(),
    layout: "board",
    status: "doing",
    sort: "asc",
  };
  reference.setAttribute("databaseView", JSON.stringify(view));
  const copy = new Y.Doc();
  Y.applyUpdate(copy, merge(doc));
  assert.equal(
    (copy.getXmlFragment("default").get(0) as Y.XmlElement).getAttribute(
      "databaseView",
    ),
    JSON.stringify(view),
  );
  for (const patch of [
    { rows: [] },
    { collection: "Título" },
    { layout: "bad" },
    { sort: "bad" },
  ]) {
    reference.setAttribute(
      "databaseView",
      JSON.stringify({ ...view, ...patch }),
    );
    assert.throws(() => merge(doc));
  }
  reference.setAttribute("databaseView", JSON.stringify(view));
  reference.setAttribute("cardId", crypto.randomUUID());
  assert.throws(() => merge(doc));
});

test("columns require two to six children and exactly 100% of usable width", () => {
  const doc = new Y.Doc();
  const columns = new Y.XmlElement("pageColumns");
  doc.getXmlFragment("default").push([columns]);
  for (let i = 1; i <= 7; i++) {
    const column = new Y.XmlElement("pageColumn");
    columns.push([column]);
    column.push([new Y.XmlElement("paragraph")]);
    if (i === 1 || i === 7) assert.throws(() => merge(doc));
    else assert.doesNotThrow(() => merge(doc));
    if (i === 2) {
      for (const widths of ["4000,4000", "500,9500", "3000,3000,4000"]) {
        columns.setAttribute("widths", widths);
        assert.throws(() => merge(doc));
      }
      columns.setAttribute("widths", "3450,6550");
      assert.doesNotThrow(() => merge(doc));
      columns.removeAttribute("widths");
    }
  }
});

test("page relations contribute one backlink only to pages, regardless of display mode", async () => {
  const { referenceHits } =
    await import("../../server/modules/collaboration/backlinks.js");
  const doc = new Y.Doc();
  const props = doc.getMap<Y.Map<string>>(pagePropertiesRoot);
  const target = crypto.randomUUID();
  const org = crypto.randomUUID();
  const hits = (page = true) =>
    referenceHits(org, "page", merge(doc), target, page);
  for (const mode of ["pinned", "hidden"]) {
    props.set(
      crypto.randomUUID(),
      new Y.Map<string>(
        Object.entries({ kind: "page", mode, label: "Projeto", value: target }),
      ),
    );
  }
  assert.deepEqual(hits(), [{}]);
  assert.deepEqual(hits(false), []);
  props.clear();
  props.set(
    crypto.randomUUID(),
    new Y.Map<string>(
      Object.entries({
        kind: "member",
        mode: "normal",
        label: "Pessoa",
        value: target,
      }),
    ),
  );
  assert.deepEqual(hits(), []);
});

test("linked view options are bounded and support legacy defaults", async () => {
  const { initialLink, readLinkedView } =
    await import("../../packages/contracts/linked-view.js");
  const field = crypto.randomUUID();
  const read = (patch: object) =>
    readLinkedView(JSON.stringify({ ...initialLink, ...patch }));
  assert.deepEqual(read({}), initialLink);
  const settings = {
    columns: [field],
    groupStatus: true,
    compact: false,
    hideStatus: true,
  };
  assert.deepEqual(read(settings), { ...initialLink, ...settings });
  for (const patch of [
    { columns: [field, field] },
    { columns: ["Nome privado"] },
    { compact: "sim" },
    { columns: Array.from({ length: 13 }, () => crypto.randomUUID()) },
    { hideStatus: null },
    { rows: [] },
  ])
    assert.equal(read(patch), undefined);
});

test("checkbox values and linked agenda filters reject untyped payloads", async () => {
  for (const value of ["", "true", "false", "1"]) {
    const doc = new Y.Doc();
    doc.getMap(pagePropertiesRoot).set(crypto.randomUUID(),
      new Y.Map(Object.entries({...entry, kind: "checkbox", value})));
    if (value === "" || value === "true") assert.doesNotThrow(() => merge(doc));
    else assert.throws(() => merge(doc));
  }
  const {readLinkedView, initialLink} = await import("../../packages/contracts/linked-view.js");
  const config = {...initialLink, layout: "agenda", person: member};
  assert.deepEqual(readLinkedView(JSON.stringify(config)), config);
  assert.equal(readLinkedView(JSON.stringify({...config, person:"Ana"})), undefined);
});
