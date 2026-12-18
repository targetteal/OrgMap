import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as Y from "yjs";
import type { Room } from "./model";
registerHooks({
  load(url, options, next) {
    if (url.endsWith(".css"))
      return { format: "module", source: "export {};", shortCircuit: true };
    return next(url, options);
  },
});
const { BoardTrail } = await import("./BoardTrail");
test("only a connected, readable, eligible page can be compared directly", () => {
  const doc = new Y.Doc();
  try {
    const cards = doc.getMap("cards");
    const edges = doc.getMap("edges");
    for (const id of ["source", "visible", "omitted", "unknown", "note"]) {
      cards.set(
        id,
        new Y.Map<string>([
          id === "note" ? ["body", "Lembrete"] : ["pageId", id],
        ]),
      );
      if (id !== "source") edges.set(id, { from: "source", to: id });
    }
    const rooms = ["source", "visible", "omitted"].map(
      (id) => ({ id, title: id, kind: "page" }) as Room,
    );
    const noop = () => {};
    const render = (paired: boolean) =>
      renderToStaticMarkup(
        createElement(BoardTrail, {
          doc,
          rooms,
          source: "Mapa",
          close: noop,
          initialExpanded: true,
          visit: { pageId: "source" },
          paired,
          compare: paired ? undefined : noop,
          eligible: [rooms[1]],
          back: noop,
          follow: noop,
          locate: noop,
        }),
      );
    const html = render(false);
    assert.match(html, /aria-label="Comparar com visible"/);
    assert.match(html, /Abrir página omitted/);
    assert.match(html, /Localizar nota Lembrete/);
    assert.doesNotMatch(
      html,
      /unknown|Comparar com omitted|Comparar com Lembrete/,
    );
    assert.doesNotMatch(render(true), /Comparar com/);
  } finally {
    doc.destroy();
  }
});
