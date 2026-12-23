import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { JSDOM } from "jsdom";
import { act, useState } from "react";
import type { FeatureContext } from "../../feature-contract";
import type { AutomationCatalog } from "../../../../packages/contracts/base-automation-data";

const dom = new JSDOM("<!doctype html><main></main>", {
  pretendToBeVisual: true,
});
for (const key of [
  "window",
  "document",
  "navigator",
  "HTMLElement",
  "HTMLInputElement",
  "Node",
] as const)
  Object.defineProperty(globalThis, key, {
    configurable: true,
    value: key === "window" ? dom.window : dom.window[key],
  });
Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", {
  configurable: true,
  value: true,
});

registerHooks({
  load(url, options, next) {
    if (url.endsWith(".css"))
      return { format: "module", source: "export {};", shortCircuit: true };
    return next(url, options);
  },
});

const { createRoot } = await import("react-dom/client");
const { AutomationEditor } = await import("./AutomationEditor");
const { AutomationPayload } = await import("./AutomationPayload");
const container = document.querySelector("main")!;
const budget = "f1a26443-e7e1-4bee-98cc-5632fb5e5996";
const total = "0dcb72fa-2e19-4267-ad37-fb8a776ef7f1";
const catalog: AutomationCatalog = {
  properties: [
    { id: "recordName", label: "Nome", source: "record", kind: "text" },
    { id: budget, label: "Orçamento", source: "record", kind: "number" },
    { id: total, label: "Total calculado", source: "record", kind: "formula" },
  ],
  records: [
    { id: "sample", label: "Projeto piloto" },
    { id: "other", label: "Projeto de expansão" },
  ],
};
function byLabel<T extends HTMLElement = HTMLButtonElement>(label: string) {
  const item = [...container.querySelectorAll<T>("[aria-label]")].find(
    (element) => element.getAttribute("aria-label") === label,
  );
  assert.ok(item, label);
  return item;
}

async function choose(label: string, value: string) {
  const panel = byLabel<HTMLDivElement>(label);
  const trigger = panel.parentElement!.querySelector("button")!;
  await act(async () => trigger.click());
  const option = [...panel.querySelectorAll("button")].find(
    (b) => b.value === value,
  );
  assert.ok(option && !option.disabled, label + " · " + value);
  await act(async () => option.click());
}

async function type(label: string, value: string) {
  await act(async () => {
    const field = byLabel<HTMLInputElement>(label);
    Object.getOwnPropertyDescriptor(
      dom.window.HTMLInputElement.prototype,
      "value",
    )!.set!.call(field, value);
    field.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  });
}

async function pick(label: string, value: string) {
  await act(async () => byLabel(label).click());
  await type("Buscar em " + label.toLocaleLowerCase("pt-BR"), value);
  await act(async () => {
    byLabel("Buscar em " + label.toLocaleLowerCase("pt-BR")).dispatchEvent(
      new dom.window.KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        cancelable: true,
      }),
    );
  });
}

test("configura gatilho, condição numérica e webhook com seleção por ID e prévia do registro escolhido", async () => {
  const requests: { path: string; body?: { recordId?: string } }[] = [];
  const saves: unknown[] = [];
  const c = {
    organizationId: "org",
    api: async (path: string, options: { body?: { recordId?: string } }) => {
      requests.push({ path, body: options.body });
      return {
        data: options.body
          ? {
              payload: {
                recordId: options.body.recordId,
                data: { [budget]: 8000 },
              },
            }
          : catalog,
      };
    },
  } as unknown as FeatureContext;
  const root = createRoot(container);
  try {
    await act(async () =>
      root.render(
        <AutomationEditor
          newHook
          c={c}
          roomId="page"
          title="Projetos"
          initial="db"
          busy={false}
          save={async (body) => {
            saves.push(body);
          }}
          active={[
            {
              id: "hook",
              label: "Operações",
              state: "active",
              managed: false,
              maskedUrl: null,
            },
          ]}
          add={() => undefined}
          collections={new Map([["db", { title: "Portfólio" }]]) as never}
        />,
      ),
    );
    await choose("Quando 1", "property.changed");
    await pick("Propriedade do gatilho", "orcamento");
    await choose("Mudança da propriedade", "changedTo");
    await type("Novo valor do gatilho", "8000");
    await act(async () => {
      [...container.querySelectorAll("button")]
        .find((b) => b.textContent?.includes("Adicionar condição"))
        ?.click();
    });
    await pick("Propriedade da condição 1", "total");
    await choose("Comparação da condição 1", "greaterThan");
    await type("Valor da condição 1", "5000");
    await pick("Destino 1", "operacoes");
    await pick("Selecionar propriedades", "orcamento");
    await act(async () => {
      const search = byLabel("Buscar em selecionar propriedades");
      search.dispatchEvent(
        new dom.window.KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
        }),
      );
    });
    await act(async () => {
      const details = container.querySelector("details")!;
      details.open = true;
      details.dispatchEvent(new dom.window.Event("toggle"));
    });
    await pick("Registro de exemplo", "expansao");
    const preview = requests.at(-1);
    assert.ok(preview);
    assert.ok(preview.path.endsWith("/automations/preview"));
    assert.deepEqual(preview.body, {
      scope: "database",
      pageId: "page",
      databaseId: "db",
      recordId: "other",
      event: "property.changed",
      propertyId: budget,
      payloadFields: [budget],
    });
    assert.match(byLabel("JSON do webhook").textContent ?? "", /"other"/);
    assert.equal(
      container.querySelector(".ba-preview-values dt")?.textContent,
      "Orçamento",
    );
    assert.equal(
      container.querySelector(".ba-preview-values dd")?.textContent,
      "8000",
    );
    let copied = "";
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (value: string) => {
          copied = value;
        },
      },
    });
    await act(async () => {
      [...container.querySelectorAll("button")]
        .find((button) => button.textContent === "Copiar JSON")
        ?.click();
    });
    assert.equal(copied, byLabel("JSON do webhook").textContent);
    assert.match(
      container.querySelector(".ba-preview-actions")?.textContent ?? "",
      /JSON copiado/,
    );
    assert.equal(saves.length, 0);
    await act(async () => {
      container
        .querySelector("form")!
        .dispatchEvent(
          new dom.window.Event("submit", { bubbles: true, cancelable: true }),
        );
    });
    assert.equal(saves.length, 1);
    assert.deepEqual(saves[0], {
      action: "create",
      ruleId: undefined,
      name: "",
      events: ["property.changed"],
      destinations: ["hook"],
      payloadFields: [budget],
      rule: {
        scope: "database",
        roomId: "page",
        targetId: "db",
        event: "property.changed",
        condition: "any",
        action: "webhook",
        destinationId: "hook",
        propertyTrigger: {
          propertyId: budget,
          kind: "number",
          mode: "changedTo",
          value: 8000,
        },
        propertyConditions: [
          {
            propertyId: total,
            kind: "formula",
            operator: "greaterThan",
            value: 5000,
          },
        ],
      },
    });
    await choose("Mudança da propriedade", "cleared");
    assert.equal(
      byLabel<HTMLDivElement>("Mudança da propriedade").querySelector(
        "[aria-pressed=true]",
      )?.textContent,
      "Foi limpa",
    );
    assert.equal(
      container.querySelector('[aria-label="Novo valor do gatilho"]'),
      null,
    );
    await act(async () => {
      container
        .querySelector("form")!
        .dispatchEvent(
          new dom.window.Event("submit", { bubbles: true, cancelable: true }),
        );
    });
    assert.equal(saves.length, 2);
    const cleared = saves[1] as { rule: { propertyTrigger: unknown } };
    assert.deepEqual(cleared.rule.propertyTrigger, {
      propertyId: budget,
      kind: "number",
      mode: "changedTo",
      value: null,
    });
  } finally {
    await act(async () => root.unmount());
  }
});

test("migra texto legado por escolha explícita e copia conteúdo integral com prévia limitada", async () => {
  const text = "Uma página extensa. ".repeat(1200) + "Marcador final.";
  const rich = {
    text,
    blocks: [
      { type: "paragraph", blocks: [{ type: "text", text, marks: ["bold"] }] },
    ],
  };
  const sent: string[][] = [];
  const c = {
    organizationId: "org",
    api: async (_: string, options: { body: { payloadFields: string[] } }) => {
      const { payloadFields } = options.body;
      sent.push(payloadFields);
      return {
        data: {
          payload: {
            data: payloadFields.includes("pageContent")
              ? { pageContent: rich }
              : { pageText: text.slice(0, 4000) },
          },
        },
      };
    },
  } as unknown as FeatureContext;
  function Example({ legacy }: { legacy: boolean }) {
    const [fields, setFields] = useState(legacy ? ["pageText"] : []);
    return (
      <AutomationPayload
        c={c}
        target={{ scope: "page", pageId: "page" }}
        catalog={{
          records: [],
          properties: [
            {
              id: "pageText",
              label: "Corpo da página",
              kind: "text",
              source: "page",
            },
            {
              id: "pageContent",
              label: "Conteúdo completo da página",
              kind: "content",
              source: "page",
            },
          ],
        }}
        triggers={["page.updated"]}
        fields={fields}
        setFields={setFields}
        destinations={1}
        confirmFields={false}
        legacyPageText={legacy}
      />
    );
  }
  const root = createRoot(container);
  try {
    await act(async () => root.render(<Example key="new" legacy={false} />));
    assert.doesNotMatch(container.textContent ?? "", /4.000 caracteres/);
    assert.equal(
      container.querySelector<HTMLInputElement>('input[type="checkbox"]')
        ?.checked,
      false,
    );
    await act(async () => root.render(<Example key="old" legacy />));
    assert.match(container.textContent ?? "", /4.000 caracteres/);
    assert.equal(
      container.querySelector<HTMLInputElement>('input[type="checkbox"]')
        ?.checked,
      true,
    );
    await act(async () => {
      const details = container.querySelector("details")!;
      details.open = true;
      details.dispatchEvent(new dom.window.Event("toggle"));
    });
    assert.deepEqual(sent.at(-1), ["pageText"]);
    await act(async () => {
      const migrate = [...container.querySelectorAll("button")].find(
        (button) => button.textContent === "Substituir por conteúdo completo",
      );
      assert.ok(migrate);
      migrate.click();
    });
    assert.deepEqual(sent.at(-1), ["pageContent"]);
    assert.doesNotMatch(container.textContent ?? "", /4.000 caracteres/);
    assert.match(
      container.querySelector(".ba-preview-values")?.textContent ?? "",
      /1 bloco · Uma página extensa/,
    );
    assert.match(
      container.textContent ?? "",
      /Copiar JSON inclui o conteúdo integral/,
    );
    assert.doesNotMatch(
      byLabel("JSON do webhook").textContent ?? "",
      /Marcador final/,
    );
    let copied = "";
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (value: string) => {
          copied = value;
        },
      },
    });
    await act(async () => {
      [...container.querySelectorAll("button")]
        .find((button) => button.textContent === "Copiar JSON")
        ?.click();
    });
    assert.deepEqual(JSON.parse(copied).data.pageContent, rich);
  } finally {
    await act(async () => root.unmount());
  }
});

test("a prévia de exclusão não oferece um registro nem seu conteúdo", async () => {
  const bodies: unknown[] = [];
  const c = {
    organizationId: "org",
    api: async (_: string, options: { body: unknown }) => {
      bodies.push(options.body);
      return { data: { payload: { event: "record.deleted" } } };
    },
  } as unknown as FeatureContext;
  const root = createRoot(container);
  try {
    await act(async () =>
      root.render(
        <AutomationPayload
          c={c}
          target={{ scope: "database", pageId: "page", databaseId: "db" }}
          catalog={{
            properties: [
              {
                id: "recordContent",
                label: "Conteúdo completo do registro",
                kind: "content",
                source: "record",
              },
            ],
            records: [{ id: "sample", label: "Projeto piloto" }],
          }}
          triggers={["record.deleted"]}
          fields={[]}
          setFields={() => undefined}
          destinations={1}
          confirmFields={false}
          legacyPageText={false}
        />,
      ),
    );
    assert.doesNotMatch(
      container.textContent ?? "",
      /Incluir conteúdo completo do registro/,
    );
    await act(async () => {
      const details = container.querySelector("details")!;
      details.open = true;
      details.dispatchEvent(new dom.window.Event("toggle"));
    });
    assert.equal(
      container.querySelector('[aria-label="Registro de exemplo"]'),
      null,
    );
    assert.deepEqual(bodies.at(-1), {
      scope: "database",
      pageId: "page",
      databaseId: "db",
      event: "record.deleted",
      payloadFields: [],
    });
  } finally {
    await act(async () => root.unmount());
  }
});
