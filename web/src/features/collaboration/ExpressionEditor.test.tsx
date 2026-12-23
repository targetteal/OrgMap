import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { JSDOM } from "jsdom";
import { act } from "react";
import type { ButtonSpec } from "../../../../packages/contracts/collection-property";
registerHooks({
  load(url, context, next) {
    if (url.endsWith(".css"))
      return { format: "module", source: "export {};", shortCircuit: true };
    return next(url, context);
  },
});
const dom = new JSDOM("<!doctype html><main></main>", {
  pretendToBeVisual: true,
});
for (const key of [
  "window",
  "document",
  "navigator",
  "HTMLElement",
  "HTMLInputElement",
  "HTMLButtonElement",
  "HTMLTextAreaElement",
  "requestAnimationFrame",
] as const) {
  Object.defineProperty(globalThis, key, {
    configurable: true,
    value: key === "window" ? dom.window : dom.window[key],
  });
}
Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", {
  configurable: true,
  value: true,
});
const { createRoot } = await import("react-dom/client");
const { ExpressionEditor } = await import("./ExpressionEditor");
const container = document.querySelector("main")!;
function enter(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(
    Object.getPrototypeOf(input),
    "value",
  )!.set!;
  setter.call(input, value);
  input.dispatchEvent(new window.Event("input", { bubbles: true }));
}
test("Autocompletar usa a posição do cursor e a prévia acompanha a expressão", async () => {
  const root = createRoot(container),
    id = crypto.randomUUID();
  let saved = "";
  try {
    await act(async () =>
      root.render(
        <ExpressionEditor
          source=""
          fields={[{ id, label: "Preço", rank: 1, spec: { kind: "number" } }]}
          change={(s) => {
            saved = s;
          }}
          preview={() => [{ name: "Item 1", value: "12" }]}
        />,
      ),
    );
    const input = container.querySelector("textarea")!;
    await act(async () => enter(input, "2 * Pre"));
    assert.ok(container.querySelector("[role=alert]"));
    await act(async () =>
      container
        .querySelector<HTMLButtonElement>(".expr-suggestions button")!
        .click(),
    );
    assert.equal(saved, "2 * [" + id + "]");
    assert.equal(input.value, "2 * [Preço]");
    assert.equal(container.querySelector("output strong")?.textContent, "12");
    await act(async () => enter(input, 'if(Status == "Pre'));
    assert.equal(container.querySelector(".expr-suggestions"), null);
    assert.equal(saved, "");
  } finally {
    await act(async () => root.unmount());
  }
});
test("Configurar botão preserva rascunho e só publica a sequência completa", async () => {
  const { ButtonActionSettings } = await import("./ButtonAutomations");
  const root = createRoot(container),
    sent: ButtonSpec[] = [];
  const click = async (text: string) => {
    const b = [...container.querySelectorAll("button")].find((el) =>
      el.textContent?.includes(text),
    );
    assert.ok(b, text);
    await act(async () => b.click());
  };
  try {
    await act(async () =>
      root.render(
        <ButtonActionSettings
          spec={{ kind: "button", action: "open" }}
          change={(s) => sent.push(s)}
        />,
      ),
    );
    await click("Abrir item");
    await click("Sequência de ações");
    await click("Adicionar ação");
    const input = container.querySelector<HTMLInputElement>(
      '[aria-label="Texto do botão"]',
    )!;
    await act(async () => enter(input, "Publicar"));
    await act(async () =>
      container
        .querySelector<HTMLButtonElement>('button[aria-label="Enviar"]')!
        .click(),
    );
    assert.equal(sent.length, 0);
    await click("Salvar botão");
    const saved = sent[0];
    assert.equal(saved.action, "sequence");
    assert.equal(saved.caption, "Publicar");
    assert.equal(saved.icon, "send");
    assert.equal(saved.steps.length, 2);
  } finally {
    await act(async () => root.unmount());
  }
});

test("Menu da propriedade salva no desfoque e bloqueia conversão incompatível na prévia", async () => {
  const { PropertyMenu, PropertyScope } = await import("./PropertyEditor");
  const root = createRoot(container),
    writes: unknown[] = [];
  const field = { id: crypto.randomUUID(), label: "Canal", rank: 1 };
  const row = {
    id: crypto.randomUUID(),
    name: "Pauta",
    rank: 1,
    status: "todo" as const,
    cells: { [field.id]: "Blog" },
  };
  try {
    await act(async () =>
      root.render(
        <PropertyScope.Provider
          value={{
            fields: [field],
            rows: [row],
            update: async (edit) => {
              writes.push(edit);
              return undefined;
            },
          }}
        >
          <PropertyMenu field={field} />
        </PropertyScope.Provider>,
      ),
    );
    await act(async () =>
      container.querySelector<HTMLButtonElement>(".prop-label")!.click(),
    );
    const input = container.querySelector<HTMLInputElement>(
      '[aria-label="Nome da propriedade"]',
    )!;
    await act(async () => {
      input.focus();
      enter(input, "Destino");
    });
    await act(async () => input.blur());
    assert.deepEqual(writes, [{ before: field, label: "Destino" }]);
    const click = async (text: string) => {
      const b = [...container.querySelectorAll("button")].find((el) =>
        el.textContent?.includes(text),
      );
      assert.ok(b, text);
      await act(async () => b.click());
    };
    await click("Alterar tipo");
    await click("Número");
    assert.match(container.textContent!, /1 valor incompatível/);
    assert.doesNotMatch(container.textContent!, /Confirmar conversão/);
    assert.equal(writes.length, 1);
  } finally {
    await act(async () => root.unmount());
  }
});
test("Substituir uma opção mostra o impacto e só envia o destino confirmado", async () => {
  const { ChoiceEditor, PropertyScope } = await import("./PropertyEditor");
  const root = createRoot(container),
    writes: unknown[] = [];
  const field = {
    id: crypto.randomUUID(),
    label: "Canal",
    rank: 1,
    spec: { kind: "select" as const, options: ["Blog", "Site"] },
  };
  const row = {
    id: crypto.randomUUID(),
    name: "Pauta",
    rank: 1,
    status: "todo" as const,
    cells: { [field.id]: "0" },
  };
  try {
    await act(async () =>
      root.render(
        <PropertyScope.Provider
          value={{
            fields: [field],
            rows: [row],
            update: async (edit) => {
              writes.push(edit);
              return undefined;
            },
          }}
        >
          <ChoiceEditor
            field={field}
            value="0"
            label="Canal"
            manage
            save={() => {}}
          />
        </PropertyScope.Provider>,
      ),
    );
    const click = async (text: string) => {
      const b = [...container.querySelectorAll("button")].find((el) =>
        el.textContent?.includes(text),
      );
      assert.ok(b, text);
      await act(async () => b.click());
    };
    await click("Blog");
    await click("Substituir por");
    assert.match(container.textContent!, /1 item/);
    await click("Site");
    assert.equal(writes.length, 0);
    await click("Substituir por");
    assert.deepEqual(writes, [
      { before: field, replaceOption: { from: 0, to: 1 } },
    ]);
  } finally {
    await act(async () => root.unmount());
  }
});
test.after(() => dom.window.close());
