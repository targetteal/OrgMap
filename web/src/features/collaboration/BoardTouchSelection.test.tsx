import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
registerHooks({
  load(url, options, next) {
    if (url.endsWith(".css"))
      return { format: "module", source: "export {};", shortCircuit: true };
    return next(url, options);
  },
});
const {
  touchSelection,
  TouchSelectionButton,
  TouchNoteSelector,
  TouchSelectionNotice,
} = await import("./BoardTouchSelection");
test("entering touch selection keeps notes and excludes the page selected through a frame", () => {
  assert.deepEqual(
    touchSelection(
      ["note1", "page", "note2", "deleted"],
      [{ id: "note1" }, { id: "note2" }, { id: "page", pageId: "source" }],
    ),
    ["note1", "note2"],
  );
});
test("touch controls have an explicit toggle, cancellation and pressed state", () => {
  const button = renderToStaticMarkup(
    createElement(TouchSelectionButton, { active: true, onClick() {} }),
  );
  assert.match(button, /aria-label="Selecionar várias notas por toque"/);
  assert.match(button, /aria-pressed="true"/);
  const overlay = renderToStaticMarkup(
    createElement(TouchNoteSelector, {
      selected: true,
      page: false,
      onToggle() {},
    }),
  );
  assert.match(overlay, /aria-pressed="true"/);
  assert.match(overlay, /Selecionar nota por toque/);
  const page = renderToStaticMarkup(
    createElement(TouchNoteSelector, {
      selected: false,
      page: true,
      onToggle() {},
    }),
  );
  assert.match(page, /disabled/);
  const notice = renderToStaticMarkup(
    createElement(TouchSelectionNotice, {
      count: 2,
      onCancel() {},
      onDone() {},
    }),
  );
  assert.match(notice, /2 selecionadas/);
  assert.match(notice, /Cancelar/);
  assert.match(notice, /Concluir seleção/);
});
