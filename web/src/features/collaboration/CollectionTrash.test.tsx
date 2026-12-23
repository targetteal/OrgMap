import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { JSDOM } from "jsdom";
import { act } from "react";
import * as Y from "yjs";

registerHooks({
  load(url, options, next) {
    if (url.endsWith(".css")) {
      return { format: "module", source: "export {};", shortCircuit: true };
    }
    return next(url, options);
  },
});

const dom = new JSDOM("<main></main>");
Object.assign(globalThis, {
  window: dom.window,
  document: dom.window.document,
  IS_REACT_ACT_ENVIRONMENT: true,
});
const { createRoot } = await import("react-dom/client");
const {
  CollectionTrash,
  CollectionTrashConfirmation,
  deleteTrashedItem,
  setItemTrashed,
  trashedItems,
} = await import("./CollectionTrash");
test.after(() => dom.window.close());

test("preserva identidade, dados e edições simultâneas até a exclusão definitiva", () => {
  const doc = new Y.Doc();
  const replica = new Y.Doc();
  try {
    const rows = doc.getMap<Y.Map<unknown>>("rows");
    const row = new Y.Map(
      Object.entries({ name: "Planejamento", rank: 42, status: "doing" }),
    );
    rows.set("item", row);
    Y.applyUpdate(replica, Y.encodeStateAsUpdate(doc));

    assert.equal(deleteTrashedItem(rows, "item"), false);
    assert.equal(setItemTrashed(rows, "missing", true), false);
    assert.equal(setItemTrashed(rows, "item", true), true);
    assert.equal(setItemTrashed(rows, "item", true), false);
    replica
      .getMap<Y.Map<unknown>>("rows")
      .get("item")
      ?.set("name", "Planejamento anual");
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(replica));

    assert.deepEqual(trashedItems(rows), [
      { id: "item", name: "Planejamento anual" },
    ]);
    assert.equal(rows.size, 1);
    assert.equal(setItemTrashed(rows, "item", false), true);
    assert.equal(rows.get("item"), row);
    assert.deepEqual(row.toJSON(), {
      name: "Planejamento anual",
      rank: 42,
      status: "doing",
    });
    assert.equal(deleteTrashedItem(rows, "item"), false);
    assert.deepEqual(trashedItems(rows), []);

    assert.equal(setItemTrashed(rows, "item", true), true);
    assert.equal(deleteTrashedItem(rows, "item"), true);
    assert.equal(rows.size, 0);
    assert.equal(setItemTrashed(rows, "item", false), false);
  } finally {
    replica.destroy();
    doc.destroy();
  }
});

test("abre a lixeira, mostra a ocupação, oferece ações pelo nome e foca Desfazer", async (t) => {
  const target = document.querySelector("main")!;
  const root = createRoot(target);
  const doc = new Y.Doc();
  t.after(async () => {
    await act(async () => root.unmount());
    doc.destroy();
  });
  const rows = doc.getMap<Y.Map<unknown>>("rows");
  rows.set(
    "removed",
    new Y.Map<unknown>([["name", "Plano"], ["trashed", true]]),
  );
  rows.set("active", new Y.Map<unknown>([["name", "Agenda"]]));
  const actions: unknown[] = [];
  await act(async () => {
    root.render(
      <CollectionTrash
        records={rows}
        notice={{ text: "Plano foi para a lixeira." }}
        undo={() => actions.push("undo")}
        dismiss={() => actions.push("dismiss")}
        restore={(item) => actions.push(["restore", item.id])}
        confirmDelete={(item) => actions.push(["delete", item.id])}
      />,
    );
  });
  const toggle = target.querySelector<HTMLButtonElement>("button[aria-expanded]")!;
  const panel = target.querySelector("section")!;
  const undo = document.activeElement as HTMLButtonElement;
  assert.equal(undo.textContent?.trim(), "Desfazer");
  assert.match(toggle.textContent!, /Lixeira \(1\)/);
  assert.equal(panel.hidden, true);

  await act(async () => toggle.click());
  assert.equal(panel.hidden, false);
  assert.match(panel.textContent!, /2 de 1000 vagas ocupadas/);
  assert.doesNotMatch(panel.textContent!, /Agenda/);
  await act(async () => {
    panel
      .querySelector<HTMLButtonElement>('[aria-label="Restaurar Plano"]')!
      .click();
    panel
      .querySelector<HTMLButtonElement>('[aria-label="Excluir definitivamente Plano"]')!
      .click();
    undo.click();
  });
  assert.deepEqual(actions, [
    ["restore", "removed"],
    ["delete", "removed"],
    "undo",
  ]);

  await act(async () => {
    panel.dispatchEvent(
      new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
  });
  assert.equal(panel.hidden, true);
  assert.equal(document.activeElement, toggle);
});

test("explica a exclusão definitiva e foca Cancelar antes da confirmação", async (t) => {
  const target = document.querySelector("main")!;
  const root = createRoot(target);
  t.after(async () => act(async () => root.unmount()));
  const dialogPrototype = dom.window.HTMLDialogElement.prototype;
  dialogPrototype.showModal = function () {
    this.open = true;
  };
  dialogPrototype.close = function () {
    this.open = false;
  };
  const actions: string[] = [];
  const open = (key: string) => act(async () => {
    root.render(
      <CollectionTrashConfirmation
        key={key}
        item={{ id: "item", name: "Plano" }}
        action="delete"
        cancel={() => actions.push("cancel")}
        confirm={() => actions.push("confirm")}
      />,
    );
  });
  await open("cancel");
  assert.equal(document.activeElement?.textContent, "Cancelar");
  assert.match(target.textContent!, /A exclusão é irreversível/);
  assert.deepEqual(actions, []);
  await act(async () => (document.activeElement as HTMLButtonElement).click());
  assert.deepEqual(actions, ["cancel"]);

  await open("confirm");
  await act(async () => {
    target.querySelector<HTMLButtonElement>("button:last-child")!.click();
  });
  assert.deepEqual(actions, ["cancel", "confirm"]);
});
