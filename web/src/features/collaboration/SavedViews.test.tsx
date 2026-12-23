import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { JSDOM } from "jsdom";
import { act, useState } from "react";
import * as Y from "yjs";
import { validView, type ViewConfig } from "../../../../packages/contracts/collection-views";

registerHooks({
  load(url, options, next) {
    if (url.endsWith(".css")) {
      return { format: "module", source: "export {};", shortCircuit: true };
    }
    return next(url, options);
  },
});

const dom = new JSDOM("<main></main>");
for (const name of ["window", "document", "navigator"]) {
  Object.defineProperty(globalThis, name, {
    value: name === "window" ? dom.window : dom.window[name as "document" | "navigator"],
    configurable: true,
  });
}
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const { createRoot } = await import("react-dom/client");
const { SavedViews } = await import("./SavedViews");
const collectionId = crypto.randomUUID();
const config: ViewConfig = { layout: "calendar", status: "doing", sort: "start" };
const snapshot = { ...config, collectionId, name: "Agenda" };
test.after(() => dom.window.close());

test("valida exatamente a configuração compartilhada da vista", () => {
  assert.ok(validView(snapshot));
  for (const entry of [
    { ...snapshot, collectionId: "bad" },
    { ...snapshot, name: "  " },
    { ...snapshot, name: "a".repeat(49) },
    { ...snapshot, layout: "grid" },
    { ...snapshot, status: null },
    { ...snapshot, sort: "manual" },
    { ...snapshot, query: "termo" },
  ]) assert.equal(validView(entry), false);
});

test("salva, aplica, renomeia e apaga vistas da coleção", async () => {
  const doc = new Y.Doc();
  const peer = new Y.Doc();
  const store = doc.getMap<Y.Map<unknown>>("collectionViews");
  const peerViews = peer.getMap<Y.Map<unknown>>("collectionViews");
  const target = document.querySelector("main")!;
  const root = createRoot(target);
  function Fixture() {
    const [active, apply] = useState(config);
    return <SavedViews doc={doc} collectionId={collectionId} config={active} apply={apply} />;
  }
  const press = async (label: string) => act(async () => {
    const button = Array.from(target.querySelectorAll("button")).find(
      (entry) => (entry.getAttribute("aria-label") ?? entry.textContent?.trim()) === label,
    );
    assert.ok(button, label);
    button.click();
  });
  const enterName = async (value: string) => act(async () => {
    const input = target.querySelector("input")!;
    (Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value")!.set!).call(input, value);
    input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  });
  try {
    await act(async () => root.render(<Fixture />));
    await press("Salvar vista");
    await enterName("  Agenda  ");
    await press("Salvar");
    const [id, saved] = Array.from(store)[0];
    assert.deepEqual(saved.toJSON(), snapshot);
    Y.applyUpdate(peer, Y.encodeStateAsUpdate(doc));
    assert.deepEqual(peerViews.get(id)?.toJSON(), snapshot);

    const remoteId = crypto.randomUUID();
    const remoteView = { ...snapshot, name: "Encerrados", layout: "list", status: "done" };
    peerViews.set(remoteId, new Y.Map(Object.entries(remoteView)));
    peerViews.set(crypto.randomUUID(), new Y.Map(Object.entries({
      ...snapshot, collectionId: crypto.randomUUID(), name: "Outra coleção",
    })));
    await act(async () => Y.applyUpdate(doc, Y.encodeStateAsUpdate(peer)));
    const trigger=target.querySelector<HTMLButtonElement>(".cl-choice > button")!;
    await act(async()=>trigger.click());
    assert.deepEqual(Array.from(target.querySelectorAll("[data-popover-option]"), b=>b.textContent?.trim()), ["Agenda","Encerrados"]);
    await press("Encerrados");
    assert.equal(trigger.textContent?.trim(),"Encerrados");
    assert.equal(document.activeElement,trigger);
    await press("Renomear vista");
    await enterName("Concluídos");
    await press("Salvar");
    assert.deepEqual(store.get(remoteId)?.toJSON(), { ...remoteView, name: "Concluídos" });
    await press("Apagar vista");
    await press("Cancelar");
    assert.ok(store.has(remoteId));
    await press("Apagar vista");
    await press("Apagar");
    assert.equal(store.has(remoteId), false);
    assert.ok(store.has(id));
  } finally {
    await act(async () => root.unmount());
    doc.destroy();
    peer.destroy();
  }
});
