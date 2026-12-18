import { pageMarker } from "./CollectionClipboard";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { Editor } from "@tiptap/core";
import Collaboration from "@tiptap/extension-collaboration";
import StarterKit from "@tiptap/starter-kit";
import { JSDOM } from "jsdom";
import * as Y from "yjs";
import {
  collectionNode,
  collectionStore,
  readCollection,
  writeCollection,
  type CollectionData,
} from "./CollectionData";

const dom = new JSDOM("<!doctype html><body></body>", {
  pretendToBeVisual: true,
});
for (const key of [
  "window",
  "document",
  "navigator",
  "HTMLElement",
  "DOMParser",
  "MutationObserver",
  "requestAnimationFrame",
  "cancelAnimationFrame",
] as const) {
  Object.defineProperty(globalThis, key, {
    configurable: true,
    value: key === "window" ? dom.window : dom.window[key],
  });
}
registerHooks({
  load(url, options, next) {
    if (url.endsWith(".css"))
      return { format: "module", source: "export {};", shortCircuit: true };
    return next(url, options);
  },
});
const { Collection } = await import("./Collection");

const uid = (n: number) =>
  "10000000-0000-4000-8000-" + String(n).padStart(12, "0");
const alpha = uid(1),
  beta = uid(2),
  relation = uid(3),
  internal = uid(4),
  rowA = uid(5),
  rowB = uid(6),
  internalRow = uid(7);
const field = (id: string, target?: string) => ({
  id,
  label: "Vínculo",
  rank: 1,
  spec: {
    kind: "relation" as const,
    ...(target ? { collectionId: target } : {}),
  },
});
function data(
  title: string,
  row: string,
  target: string,
  targetRow: string,
): CollectionData {
  return {
    title,
    fields: [field(relation, target), field(internal)],
    rows: [
      {
        id: row,
        name: title,
        rank: 1,
        status: "todo",
        cells: { [relation]: targetRow, [internal]: internalRow },
      },
      {
        id: internalRow,
        name: "Item interno",
        rank: 2,
        status: "todo",
        cells: {},
      },
    ],
  };
}

function fixture(guid: string, source?: Y.Doc) {
  const doc = new Y.Doc({ guid });
  if (source) Y.applyUpdate(doc, Y.encodeStateAsUpdate(source));
  const element = document.createElement("div");
  document.body.append(element);
  const notices: string[] = [];
  const editor = new Editor({
    element,
    extensions: [
      StarterKit.configure({ undoRedo: false, trailingNode: false }),
      Collaboration.configure({ document: doc, field: "default" }),
      Collection.configure({ doc, notify: (message) => notices.push(message) }),
    ],
  });
  function seed(id: string, collection: CollectionData) {
    writeCollection(doc, id, collection);
    editor.commands.insertContentAt(editor.state.doc.content.size, {
      type: collectionNode,
      attrs: { id },
    });
  }
  function collection(id: string) {
    return readCollection(collectionStore(doc).get(id))!;
  }
  function destroy() {
    editor.destroy();
    element.remove();
    doc.destroy();
  }
  return { doc, editor, seed, collection, notices, destroy };
}

function clipboard() {
  const entries = new Map<string, string>();
  function event(type: string): ClipboardEvent {
    const event = new dom.window.Event(type, {
      bubbles: true,
      cancelable: true,
    });
    Object.defineProperty(event, "clipboardData", {
      value: {
        getData: (key: string) => entries.get(key) ?? "",
        setData: (key: string, value: string) => entries.set(key, value),
        clearData: () => entries.clear(),
      },
    });
    return event as ClipboardEvent;
  }
  function copy(editor: Editor, mode: "copy" | "cut", id?: string) {
    if (id) {
      let from = -1;
      editor.state.doc.forEach((node, offset) => {
        if (node.attrs.id === id) from = offset;
      });
      assert.ok(from >= 0);
      editor.commands.setNodeSelection(from);
    } else {
      editor.commands.selectAll();
    }
    editor.view.dom.dispatchEvent(event(mode));
    assert.match(entries.get("text/html") ?? "", /data-orgmap-collections/);
  }
  function paste(editor: Editor) {
    editor.commands.setTextSelection(editor.state.doc.content.size);
    editor.view.pasteHTML(entries.get("text/html")!, event("paste"));
  }
  return { copy, paste, entries, event };
}

test("copia coleções relacionadas em conjunto, remapeando os alvos e preservando os IDs locais das linhas", () => {
  const from = fixture("source");
  const to = fixture("destination");
  const exchange = clipboard();
  try {
    from.seed(alpha, data("Alfa", rowA, beta, rowB));
    from.seed(beta, data("Beta", rowB, alpha, rowA));
    exchange.copy(from.editor, "copy");
    exchange.entries.delete("application/x-orgmap-collection+json");
    exchange.paste(to.editor);

    const copied = new Map(
      [...collectionStore(to.doc)].map(([id, value]) => [
        readCollection(value)!.title,
        id,
      ]),
    );
    const a = copied.get("Alfa")!,
      b = copied.get("Beta")!;
    assert.notEqual(a, alpha);
    assert.notEqual(b, beta);
    assert.deepEqual(to.collection(a).fields[0].spec, {
      kind: "relation",
      collectionId: b,
    });
    assert.deepEqual(to.collection(b).fields[0].spec, {
      kind: "relation",
      collectionId: a,
    });
    assert.deepEqual(to.collection(a).fields[1].spec, { kind: "relation" });
    assert.equal(to.collection(a).rows[0].cells[relation], rowB);
    assert.equal(to.collection(b).rows[0].cells[relation], rowA);
    assert.equal(to.collection(a).rows[0].cells[internal], internalRow);
    assert.deepEqual(to.notices, []);
  } finally {
    from.destroy();
    to.destroy();
  }
});

test("cópia individual preserva o alvo na mesma página, sem resolver uma coleção homônima de outra página", () => {
  const from = fixture(pageMarker(uid(8), uid(9), uid(10)));
  const to = fixture("other-page");
  const exchange = clipboard();
  let reopened: ReturnType<typeof fixture> | undefined;
  try {
    from.seed(alpha, data("Alfa", rowA, beta, rowB));
    from.seed(beta, data("Beta", rowB, alpha, rowA));
    exchange.copy(from.editor, "copy", alpha);

    reopened = fixture(pageMarker(uid(8), uid(9), uid(10)), from.doc);
    exchange.paste(reopened.editor);
    const clone = [...collectionStore(reopened.doc).keys()].find(
      (id) => id !== alpha && id !== beta,
    )!;
    assert.deepEqual(reopened.collection(clone).fields[0].spec, {
      kind: "relation",
      collectionId: beta,
    });

    to.seed(beta, data("Coleção alheia", rowB, alpha, rowA));
    exchange.paste(to.editor);
    const externalCopy = [...collectionStore(to.doc).keys()].find(
      (id) => id !== beta,
    )!;
    const imported = to.collection(externalCopy);
    const spec = imported.fields[0].spec;
    assert.equal(spec?.kind, "relation");
    assert.ok(spec?.kind === "relation" && spec.collectionId);
    assert.notEqual(spec.collectionId, beta);
    assert.ok(!collectionStore(to.doc).has(spec.collectionId));
    assert.equal(imported.rows[0].cells[relation], rowB);
  } finally {
    from.destroy();
    to.destroy();
    reopened?.destroy();
  }
});

test("recortar e colar na mesma página reutiliza os mapas e seus vínculos", () => {
  const page = fixture("same-page");
  const exchange = clipboard();
  try {
    page.seed(alpha, data("Alfa", rowA, beta, rowB));
    page.seed(beta, data("Beta", rowB, alpha, rowA));
    const before = collectionStore(page.doc).get(alpha)!;
    exchange.copy(page.editor, "cut");
    before.set("title", "Editada enquanto recortada");
    exchange.paste(page.editor);
    assert.equal(collectionStore(page.doc).size, 2);
    assert.equal(collectionStore(page.doc).get(alpha), before);
    assert.equal(page.collection(alpha).title, "Editada enquanto recortada");
    assert.deepEqual(page.collection(alpha).fields[0].spec, {
      kind: "relation",
      collectionId: beta,
    });
    assert.deepEqual(page.collection(beta).fields[0].spec, {
      kind: "relation",
      collectionId: alpha,
    });
    assert.deepEqual(page.notices, []);
  } finally {
    page.destroy();
  }
});

test("page marker isolates different memberships and pages without embedding source IDs", () => {
  const marker = pageMarker(uid(8), uid(9), uid(10));
  assert.equal(marker, pageMarker(uid(8), uid(9), uid(10)));
  assert.notEqual(marker, pageMarker(uid(8), uid(11), uid(10)));
  assert.notEqual(marker, pageMarker(uid(8), uid(9), uid(11)));
  assert.notEqual(marker, pageMarker(uid(11), uid(9), uid(10)));
  assert.ok(!marker.includes(uid(10)));
});

test("relations use the visible target collection even when another collection shares a row ID", async () => {
  const { activeCollections, relationRows, incomingLinks } =
    await import("./CollectionRelations");
  const { validSpec } =
    await import("../../../../packages/contracts/collection-property");
  assert.ok(validSpec({ kind: "relation", collectionId: beta }));
  assert.ok(validSpec({ kind: "relation" }));
  assert.ok(!validSpec({ kind: "relation", collectionId: "other" }));
  assert.ok(
    !validSpec({ kind: "relation", collectionId: beta, pageId: alpha }),
  );
  const a = data("Oficinas", rowA, beta, rowB),
    b = data("Projetos", rowB, alpha, rowA);
  const collections = new Map([
    [alpha, a],
    [beta, b],
  ]);
  assert.equal(relationRows(a.fields[0], a.rows, collections), b.rows);
  assert.equal(relationRows(a.fields[1], a.rows, collections), a.rows);
  assert.equal(
    incomingLinks(collections, { collectionId: beta, rowId: rowB })[0]?.name,
    "Oficinas",
  );
  assert.equal(
    incomingLinks(collections, { collectionId: beta, rowId: internalRow })
      .length,
    1,
  );
  collections.delete(beta);
  assert.deepEqual(relationRows(a.fields[0], a.rows, collections), []);
  const doc = new Y.Doc();
  try {
    writeCollection(doc, alpha, a);
    writeCollection(doc, beta, b);
    const node = new Y.XmlElement(collectionNode);
    node.setAttribute("id", alpha);
    const root = doc.getXmlFragment("default");
    root.push([node]);
    assert.deepEqual(activeCollections(doc), [alpha]);
    root.delete(0, 1);
    assert.deepEqual(activeCollections(doc), []);
    assert.ok(collectionStore(doc).has(alpha));
  } finally {
    doc.destroy();
  }
});

test("rollups mantêm os IDs de propriedades e remapeiam fontes parceiras, próprias ou ausentes", () => {
  const from = fixture("rollup-source");
  const to = fixture("rollup-destination");
  const solo = fixture("rollup-solo");
  const exchange = clipboard();
  const amount = uid(32);
  const pairedRollup = uid(33);
  const selfRollup = uid(34);
  const a = data("Alfa", rowA, beta, rowB);
  const b = data("Beta", rowB, alpha, rowA);

  b.fields.push({
    id: amount,
    label: "Valor",
    rank: 2,
    spec: { kind: "number" },
  });
  a.fields.push(
    {
      id: pairedRollup,
      label: "Soma de Beta",
      rank: 2,
      spec: {
        kind: "rollup",
        collectionId: beta,
        relationId: relation,
        operation: "sum",
        fieldId: amount,
      },
    },
    {
      id: selfRollup,
      label: "Recebidas na própria coleção",
      rank: 3,
      spec: {
        kind: "rollup",
        collectionId: alpha,
        relationId: internal,
        operation: "count",
      },
    },
  );
  try {
    from.seed(alpha, a);
    from.seed(beta, b);
    exchange.copy(from.editor, "copy");
    exchange.paste(to.editor);
    const copied = new Map(
      [...collectionStore(to.doc)].map(([id, item]) => [
        readCollection(item)!.title,
        id,
      ]),
    );
    const aCopy = copied.get("Alfa")!,
      bCopy = copied.get("Beta")!;
    const specs = new Map(
      to.collection(aCopy).fields.map((field) => [field.id, field.spec]),
    );
    assert.deepEqual(specs.get(pairedRollup), {
      kind: "rollup",
      collectionId: bCopy,
      relationId: relation,
      operation: "sum",
      fieldId: amount,
    });
    assert.deepEqual(specs.get(selfRollup), {
      kind: "rollup",
      collectionId: aCopy,
      relationId: internal,
      operation: "count",
    });

    exchange.copy(from.editor, "copy", alpha);
    exchange.paste(from.editor);
    const localCopy = [...collectionStore(from.doc).keys()].find(
      (id) => id !== alpha && id !== beta,
    )!;
    const localSpecs = new Map(
      from.collection(localCopy).fields.map((field) => [field.id, field.spec]),
    );
    const local = localSpecs.get(pairedRollup);
    assert.ok(local?.kind === "rollup");
    assert.equal(local.collectionId, beta);

    solo.seed(beta, b);
    exchange.copy(from.editor, "copy", alpha);
    exchange.paste(solo.editor);
    const loneCopy = [...collectionStore(solo.doc).keys()].find(
      (id) => id !== beta,
    )!;
    const soloSpecs = new Map(
      solo.collection(loneCopy).fields.map((field) => [field.id, field.spec]),
    );
    const external = soloSpecs.get(pairedRollup);
    assert.ok(external?.kind === "rollup");
    assert.notEqual(external.collectionId, beta);
    assert.ok(!collectionStore(solo.doc).has(external.collectionId));
    assert.deepEqual(soloSpecs.get(relation), {
      kind: "relation",
      collectionId: external.collectionId,
    });
    assert.deepEqual(soloSpecs.get(selfRollup), {
      kind: "rollup",
      collectionId: loneCopy,
      relationId: internal,
      operation: "count",
    });
  } finally {
    from.destroy();
    to.destroy();
    solo.destroy();
  }
});
