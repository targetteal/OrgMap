import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { JSDOM } from "jsdom";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { NodeSelection } from "@tiptap/pm/state";
const dom = new JSDOM("<!doctype html><main></main>", {
  pretendToBeVisual: true,
});
for (const key of [
  "window",
  "document",
  "navigator",
  "HTMLElement",
  "MutationObserver",
  "getComputedStyle",
  "requestAnimationFrame",
  "cancelAnimationFrame",
] as const)
  Object.defineProperty(globalThis, key, {
    configurable: true,
    value: key === "window" ? dom.window : dom.window[key],
  });
registerHooks({
  load(url, options, next) {
    if (url.endsWith(".css"))
      return { format: "module", source: "export {};", shortCircuit: true };
    return next(url, options);
  },
});
const { Callout, Fold, exitPageSection } = await import("./PageSections");
const p = (text = "") => ({
  type: "paragraph",
  ...(text ? { content: [{ type: "text", text }] } : {}),
});
function create(type: string, content: object[], after = false) {
  const element = document.createElement("div");
  document.querySelector("main")!.append(element);
  const editor = new Editor({
    element,
    extensions: [StarterKit, Callout, Fold],
    content: {
      type: "doc",
      content: [{ type, content }, ...(after ? [p("Texto posterior")] : [])],
    },
  });
  return editor;
}
function paragraphs(editor: Editor) {
  const result: number[] = [];
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === "paragraph") result.push(pos + 1);
  });
  return result;
}
function press(editor: Editor, key: string, extra = {}) {
  const event = new dom.window.KeyboardEvent("keydown", {
    key,
    bubbles: true,
    cancelable: true,
    ...extra,
  });
  let handled = false;
  editor.view.someProp("handleKeyDown", (handler) => {
    if (handler(editor.view, event)) {
      handled = true;
      return true;
    }
    return false;
  });
  return handled;
}
for (const type of ["pageFold", "pageCallout"]) {
  test(
    type + ": Enter move parágrafo vazio final abaixo sem perder texto",
    () => {
      const editor = create(type, [p("Conteúdo preservado"), p()], true);
      try {
        editor.commands.setTextSelection(paragraphs(editor)[1]);
        assert.equal(press(editor, "Enter"), true);
        assert.equal(editor.state.doc.childCount, 3);
        assert.equal(editor.state.doc.child(0).childCount, 1);
        assert.equal(
          editor.state.doc.child(0).textContent,
          "Conteúdo preservado",
        );
        assert.equal(editor.state.selection.$from.depth, 1);
        assert.equal(editor.state.selection.$from.index(0), 1);
        assert.equal(editor.state.doc.child(2).textContent, "Texto posterior");
      } finally {
        editor.destroy();
      }
    },
  );
  test(
    type + ": Mod+Enter sai de parágrafo com texto e preserva bloco integral",
    () => {
      const editor = create(type, [p("Título"), p("Texto final")]);
      try {
        const before = editor.state.doc.firstChild!.toJSON();
        editor.commands.setTextSelection(paragraphs(editor)[1] + 3);
        assert.equal(
          press(
            editor,
            "Enter",
            process.platform === "darwin"
              ? { metaKey: true }
              : { ctrlKey: true },
          ),
          true,
        );
        assert.deepEqual(editor.state.doc.firstChild!.toJSON(), before);
        assert.equal(editor.state.doc.childCount, 2);
        assert.equal(editor.state.selection.$from.depth, 1);
      } finally {
        editor.destroy();
      }
    },
  );
  test(
    type +
      ": não captura lista, seleção estendida, início vazio ou parágrafo intermediário",
    () => {
      const editor = create(type, [
        p(),
        p("Conteúdo"),
        {
          type: "bulletList",
          content: [{ type: "listItem", content: [p("Item")] }],
        },
        p(),
      ]);
      try {
        const positions = paragraphs(editor);
        editor.commands.setTextSelection(positions[0]);
        assert.equal(exitPageSection(editor, type), false);
        editor.commands.setTextSelection(positions[2] + 1);
        assert.equal(exitPageSection(editor, type, true), false);
        editor.commands.setTextSelection({
          from: positions[1],
          to: positions[1] + 3,
        });
        assert.equal(exitPageSection(editor, type, true), false);
        editor.view.dispatch(
          editor.state.tr.setSelection(
            NodeSelection.create(editor.state.doc, 0),
          ),
        );
        assert.equal(exitPageSection(editor, type, true), false);
      } finally {
        editor.destroy();
      }
      const empty = create(type, [p()]);
      try {
        empty.commands.setTextSelection(paragraphs(empty)[0]);
        assert.equal(exitPageSection(empty, type), false);
      } finally {
        empty.destroy();
      }
    },
  );
}
