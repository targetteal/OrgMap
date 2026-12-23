import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { JSDOM } from "jsdom";
import { act } from "react";
import * as Y from "yjs";
import {
  collectionStore,
  readCollection,
  writeCollection,
  type CollectionData,
} from "./CollectionData";
registerHooks({
  load(url, options, next) {
    if (url.endsWith(".css"))
      return { format: "module", source: "export {};", shortCircuit: true };
    return next(url, options);
  },
});
const dom = new JSDOM(
  '<main contenteditable="true"><div contenteditable="false"></div></main>',
  { pretendToBeVisual: true },
);
const { window } = dom;
Object.assign(globalThis, {
  window,
  document: window.document,
  Node: window.Node,
  Element: window.Element,
  HTMLElement: window.HTMLElement,
  HTMLInputElement: window.HTMLInputElement,
  requestAnimationFrame: window.requestAnimationFrame.bind(window),
  IS_REACT_ACT_ENVIRONMENT: true,
});
const { createRoot } = await import("react-dom/client");
const { CollectionTable } = await import("./CollectionTable");
test.after(() => window.close());
test("seleção por teclado, preenchimento, desfazer e reexibir coluna oculta", async (t) => {
  const host = document.querySelector("main > div")!,
    root = createRoot(host);
  const doc = new Y.Doc(),
    id = crypto.randomUUID(),
    field = crypto.randomUUID();
  t.after(async () => {
    await act(async () => root.unmount());
    doc.destroy();
  });
  const data: CollectionData = {
    title: "Pautas",
    fields: [{ id: field, label: "Canal", rank: 0 }],
    rows: ["Site", "Blog"].map((value, rank) => ({
      name: "Pauta " + rank,
      status: "todo",
      id: crypto.randomUUID(),
      rank,
      cells: { [field]: value },
    })),
  };
  writeCollection(doc, id, data);
  const collection = collectionStore(doc).get(id)!;
  const read = () => readCollection(collection)!.rows[1].cells[field];
  const render = (canWrite: boolean) =>
    act(async () => {
      const data = readCollection(collection)!;
      root.render(
        <CollectionTable
          data={data}
          rows={data.rows}
          collection={collection}
          collectionId={id}
          pageScope="teste"
          view="teste"
          manual
          status="todo"
          content={(row, f) => (
            <input
              aria-label={f?.label ?? "Nome"}
              readOnly
              value={f ? row.cells[f.id] : row.name}
            />
          )}
          statusControl={() => null}
          removeControl={() => null}
          edit={() => {}}
          add={() => {}}
          addColumn={canWrite ? () => {} : undefined}
          reschedule={() => true}
        />,
      );
    });
  await render(true);
  const button = (label: string) => {
    const el = [...host.querySelectorAll("button")].find(
      (b) => (b.getAttribute("aria-label") ?? b.textContent?.trim()) === label,
    );
    assert.ok(el, label);
    return el;
  };
  const click = (label: string) =>
    act(async () => {
      button(label).click();
    });
  const cell = host.querySelector<HTMLElement>("tbody td[data-table-field]")!;
  const key = (key: string, extra: KeyboardEventInit = {}) =>
    act(async () => {
      document.activeElement!.dispatchEvent(
        new window.KeyboardEvent("keydown", {
          key,
          bubbles: true,
          cancelable: true,
          ...extra,
        }),
      );
    });
  await act(async () => {
    cell.dispatchEvent(
      new window.MouseEvent("mousedown", { bubbles: true, button: 0 }),
    );
    window.dispatchEvent(new window.MouseEvent("mouseup"));
  });
  await key("ArrowDown", { shiftKey: true });
  assert.equal(host.querySelectorAll("[data-grid-selected]").length, 2);
  await key("d", { ctrlKey: true });
  assert.equal(read(), "Site");
  await key("z", { ctrlKey: true });
  assert.equal(read(), "Blog");
  await key("z", { ctrlKey: true, shiftKey: true });
  assert.equal(read(), "Site");
  await click("Opções da coluna Canal");
  await click("Ocultar nesta vista");
  assert.equal(host.querySelectorAll("[data-table-field]").length, 0);
  await click("1 oculta");
  await click("Mostrar todas");
  assert.equal(host.querySelectorAll("tbody [data-table-field]").length, 2);
  await render(false);
  await click("Opções da coluna Canal");
  assert.doesNotMatch(
    host.querySelector(".ct-context")!.textContent!,
    /Inserir coluna/,
  );
});
