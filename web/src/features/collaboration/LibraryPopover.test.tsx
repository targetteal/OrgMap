import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { JSDOM } from "jsdom";
import { act } from "react";
registerHooks({
  load(url, opts, next) {
    if (url.endsWith(".css"))
      return { format: "module", source: "export {};", shortCircuit: true };
    return next(url, opts);
  },
});
const dom = new JSDOM("<main></main><button id='outside'>Fora</button>", {
  pretendToBeVisual: true,
});
const { window } = dom;
Object.assign(globalThis, {
  window,
  document: window.document,
  IS_REACT_ACT_ENVIRONMENT: true,
});
const { createRoot } = await import("react-dom/client");
const { LayoutChoice } = await import("./LayoutChoice");
const { useLibraryPopover } = await import("./LibraryPopover");
test.after(() => window.close());
const key = (key: string) =>
  act(async () => {
    document.activeElement!.dispatchEvent(
      new window.KeyboardEvent("keydown", {
        bubbles: true,
        cancelable: true,
        key,
      }),
    );
  });
test("submenu mantém o contexto, navega com setas e Esc retorna um nível por vez", async (t) => {
  const root = createRoot(document.querySelector("main")!);
  t.after(async () => act(async () => root.unmount()));
  function Fixture() {
    const pop = useLibraryPopover("start");
    return (
      <>
        <button
          id="trigger"
          ref={pop.trigger}
          aria-expanded={pop.open}
          onClick={() => pop.toggle()}
        >
          Configurar
        </button>
        <div ref={pop.panel} popover="auto" onKeyDown={pop.navigate}>
          <button data-popover-option>Canal</button>
          <button data-popover-option disabled>
            Ignorado
          </button>
          <button data-popover-option>Época</button>
          <LayoutChoice
            label="Estado"
            options={[
              ["t", "A fazer"],
              ["d", "Concluído"],
            ]}
            selected="d"
            onChange={() => {}}
          />
        </div>
      </>
    );
  }
  await act(async () => root.render(<Fixture />));
  const trigger = document.querySelector<HTMLButtonElement>("#trigger")!;
  const sub = document.querySelector<HTMLButtonElement>(".cl-choice > button")!;
  await act(async () => trigger.click());
  assert.equal(document.activeElement?.textContent, "Canal");
  await key("ArrowUp");
  assert.equal(document.activeElement?.textContent, "Época");
  await key("Home");
  await key("e");
  assert.equal(document.activeElement?.textContent, "Época");
  await act(async () => sub.focus());
  await key("ArrowRight");
  assert.equal(document.activeElement?.textContent, "Concluído");
  assert.equal(trigger.getAttribute("aria-expanded"), "true");
  await key("ArrowDown");
  assert.equal(document.activeElement?.textContent, "A fazer");
  await key("Escape");
  assert.equal(document.activeElement, sub);
  assert.equal(trigger.getAttribute("aria-expanded"), "true");
  await key("Escape");
  assert.equal(document.activeElement, trigger);
  assert.equal(trigger.getAttribute("aria-expanded"), "false");
});
test("busca sem acento, Enter e fechamento por foco externo", async (t) => {
  const root = createRoot(document.querySelector("main")!);
  t.after(async () => act(async () => root.unmount()));
  let selected = "";
  await act(async () =>
    root.render(
      <LayoutChoice
        label="Escolher pessoa"
        options={Array.from({ length: 12 }, (_, i) => [
          String(i),
          i === 8 ? "Álvaro" : "Pessoa " + i,
        ])}
        selected="1"
        onChange={(v) => {
          selected = v;
        }}
      />,
    ),
  );
  const trigger = document.querySelector<HTMLButtonElement>(
    ".cl-choice > button",
  )!;
  await act(async () => trigger.click());
  const search = document.querySelector("input")!;
  assert.equal(document.activeElement, search);
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      "value",
    )!.set!.call(search, "alva");
    search.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
  await key("Enter");
  assert.equal(selected, "8");
  assert.equal(document.activeElement, trigger);
  await act(async () => trigger.click());
  await act(async () =>
    document.querySelector<HTMLButtonElement>("#outside")!.focus(),
  );
  assert.equal(trigger.getAttribute("aria-expanded"), "false");
  assert.equal(document.activeElement?.id, "outside");
});
