import { test } from "node:test";
import assert from "node:assert/strict";
import { Schema } from "@tiptap/pm/model";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { history, undo } from "@tiptap/pm/history";
import { activeColumnBlock, columnMove } from "./PageColumnMove";

const schema = new Schema({
  nodes: {
    doc: { content: "pageColumns" },
    pageColumns: { content: "pageColumn{2,6}" },
    pageColumn: { content: "paragraph+" },
    paragraph: { content: "text*" },
    text: {},
  },
  marks: { bold: {} },
});
function example(filled = false) {
  const p = (name: string) =>
    schema.node(
      "paragraph",
      null,
      name ? [schema.text(name, [schema.mark("bold")])] : [],
    );
  const col = (name: string) => schema.node("pageColumn", null, [p(name)]);
  const doc = schema.node("doc", null, [
    schema.node("pageColumns", null, [
      col("Escuta"),
      col(filled ? "Oficina" : ""),
      col(""),
    ]),
  ]);
  return EditorState.create({
    doc,
    selection: TextSelection.create(doc, 4, 7),
    plugins: [history()],
  });
}
test("Mover uma seleção preserva o bloco inteiro, marcas e intervalo em uma operação reversível", () => {
  const initial = example();
  const moved = initial.apply(columnMove(initial, 2)!);
  assert.equal(moved.doc.textContent, "Escuta");
  assert.equal(activeColumnBlock(moved)?.column, 2);
  assert.equal(
    moved.doc.textBetween(moved.selection.from, moved.selection.to),
    "scu",
  );
  assert.equal(moved.selection.$from.marks()[0].type.name, "bold");
  const back = moved.apply(columnMove(moved, 0)!);
  assert(back.doc.eq(initial.doc));
  assert(back.selection.eq(initial.selection));
  assert(undo(moved, (tr) => assert(tr.doc.eq(initial.doc))));
});
test("Mover para coluna ocupada adiciona no fim e conserva os irmãos", () => {
  const initial = example(true);
  const moved = initial.apply(columnMove(initial, 1)!);
  const target = moved.doc.firstChild!.child(1);
  assert.equal(target.childCount, 2);
  assert.equal(target.textContent, "OficinaEscuta");
  const back = moved.apply(columnMove(moved, 0)!);
  assert(back.doc.eq(initial.doc));
});
test("Rejeita coluna inexistente, repetida ou seleção em várias colunas", () => {
  const state = example(true);
  for (const n of [-1, 0, 3, 1.2])
    assert.equal(columnMove(state, n), undefined);
  const across = state.apply(
    state.tr.setSelection(TextSelection.create(state.doc, 4, 14)),
  );
  assert.equal(columnMove(across, 2), undefined);
});
