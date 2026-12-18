import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { JSDOM } from "jsdom";
import { act } from "react";
import { collectionLimits } from "./CollectionData";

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
const { CollectionForm } = await import("./CollectionForm");
test.after(() => dom.window.close());

test("valida título e datas, preserva o rascunho e permite adicionar outro item", async (t) => {
  const target = document.querySelector("main")!;
  const root = createRoot(target);
  t.after(async () => act(async () => root.unmount()));
  const field = { id: crypto.randomUUID(), rank: 0, label: "Responsável" };
  const removed = { id: crypto.randomUUID(), rank: 1, label: "Local" };
  const saved: unknown[] = [];
  let succeeds = false;
  const submit: Parameters<typeof CollectionForm>[0]["submit"] = (input) => {
    saved.push(input);
    return succeeds;
  };
  const render = (fields = [field, removed], full = false) =>
    act(async () => {
      root.render(
        <CollectionForm
          data={{ title: "Agenda", fields, rows: [] }}
          full={full}
          submit={submit}
        />,
      );
    });
  const control = (label: string) => {
    const wrapper = Array.from(target.querySelectorAll("label")).find((item) =>
      item.textContent?.startsWith(label),
    );
    const entry = wrapper?.querySelector("input,select");
    assert.ok(entry, label);
    return entry as HTMLInputElement | HTMLSelectElement;
  };
  const change = (label: string, value: string) =>
    act(async () => {
      const entry = control(label);
      const prototype =
        entry instanceof dom.window.HTMLInputElement
          ? dom.window.HTMLInputElement.prototype
          : dom.window.HTMLSelectElement.prototype;
      Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(
        entry,
        value,
      );
      entry.dispatchEvent(
        new dom.window.Event(entry.tagName === "SELECT" ? "change" : "input", {
          bubbles: true,
        }),
      );
    });
  const click = () => act(async () => target.querySelector("button")!.click());

  await render();
  await click();
  assert.match(target.textContent!, /Informe o título/);
  assert.equal(document.activeElement, control("Título"));
  await change("Título", "  Encontro  ");
  await change("Responsável", "Lúcia");
  await change("Local", "Sala 3");
  await change("Status", "doing");
  await change("Data final", "2027-02-06");
  await click();
  assert.match(target.textContent!, /Informe a data inicial/);
  await change("Data inicial", "2027-02-07");
  await click();
  assert.match(target.textContent!, /igual ou posterior/);
  assert.equal(saved.length, 0);

  await change("Data inicial", "2027-02-02");
  await render([field], true);
  await click();
  assert.equal(saved.length, 0);
  assert.ok(target.textContent?.includes(`limite de ${collectionLimits.rows} itens`));
  await render([field]);
  await click();
  assert.match(target.textContent!, /rascunho/);
  assert.equal(control("Responsável").value, "Lúcia");
  succeeds = true;
  await click();
  assert.deepEqual(
    saved,
    Array.from({ length: 2 }, () => ({
      name: "Encontro",
      status: "doing",
      period: "2027-02-02/2027-02-06",
      cells: { [field.id]: "Lúcia" },
    })),
  );
  assert.match(target.textContent!, /Item adicionado nesta sessão/);
  await click();
  assert.equal(control("Título").value, "");
  assert.equal(control("Status").value, "todo");
  assert.equal(control("Data inicial").value, "");
  assert.equal(document.activeElement, control("Título"));
  await change("Título", "Sem data");
  await click();
  assert.deepEqual(saved.at(-1), {
    name: "Sem data",
    status: "todo",
    cells: {},
  });
});
