import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { JSDOM } from "jsdom";
import { act } from "react";
import type { Field } from "./CollectionData";
import type { PropertySpec } from "../../../../packages/contracts/collection-property";
registerHooks({
  load(url, options, next) {
    return url.endsWith(".css")
      ? { format: "module", source: "export {};", shortCircuit: true }
      : next(url, options);
  },
});
const dom = new JSDOM("<main></main>");
const { window } = dom;
Object.assign(globalThis, {
  window,
  document: window.document,
  Node: window.Node,
  HTMLInputElement: window.HTMLInputElement,
  HTMLButtonElement: window.HTMLButtonElement,
  IS_REACT_ACT_ENVIRONMENT: true,
});
const { createRoot } = await import("react-dom/client");
const { PropertyScope, PropertyMenu } = await import("./PropertyEditor");
const { PropertyCell, labels } = await import("./CollectionProperty");
const { CollectionForm } = await import("./CollectionForm");
test.after(() => window.close());
const key = () => crypto.randomUUID();
const specs: Record<keyof typeof labels, PropertySpec | undefined> = {
  text: undefined,
  select: { kind: "select", options: ["A"] },
  multiSelect: { kind: "multiSelect", options: ["A", "B"] },
  status: { kind: "status" },
  button: { kind: "button", action: "doing" },
  date: { kind: "date" },
  number: { kind: "number" },
  person: { kind: "person" },
  place: { kind: "place" },
  duration: { kind: "duration" },
  checkbox: { kind: "checkbox" },
  phone: { kind: "phone" },
  email: { kind: "email" },
  url: { kind: "url" },
  relation: { kind: "relation" },
  lookup: { kind: "lookup", relationId: key(), fieldId: "name" },
  rollup: {
    kind: "rollup",
    relationId: key(),
    collectionId: key(),
    operation: "count",
  },
  formula: { kind: "formula", left: key(), right: key(), operator: "+" },
  files: { kind: "files" },
  sequence: { kind: "sequence" },
  createdBy: { kind: "createdBy" },
  editedBy: { kind: "editedBy" },
  createdAt: { kind: "createdAt" },
  editedAt: { kind: "editedAt" },
};
test("Todos os tipos abrem a definição pelo nome sem executar o valor", async (t) => {
  const host = document.querySelector("main")!,
    root = createRoot(host);
  t.after(async () => act(async () => root.unmount()));
  const row = {
    id: key(),
    name: "Exemplo",
    rank: 0,
    cells: {},
    status: "todo" as const,
  };
  let writes = 0;
  for (const [kind, spec] of Object.entries(specs)) {
    const field: Field = { id: key(), rank: 0, label: kind, spec };
    await act(async () =>
      root.render(
        <PropertyScope.Provider
          key={kind}
          value={{
            fields: [field],
            update: async () => {
              writes++;
              return undefined;
            },
          }}
        >
          <PropertyMenu field={field} />
          <PropertyCell
            field={field}
            rows={[row]}
            row={row}
            label={kind}
            value=""
            save={() => writes++}
            onAction={() => {
              writes++;
            }}
          />
        </PropertyScope.Provider>,
      ),
    );
    const trigger = host.querySelector<HTMLButtonElement>(".prop-label")!;
    assert.equal(trigger.getAttribute("aria-label"), "Configurar " + kind);
    await act(async () => trigger.click());
    assert.match(
      host.querySelector(".prop-anchor")!.textContent!,
      /Alterar tipo/,
      kind,
    );
    assert.equal(writes, 0);
  }
});
test("Formulário cria opção e seleciona no rascunho sem gravar item", async (t) => {
  const host = document.querySelector("main")!,
    root = createRoot(host);
  t.after(async () => act(async () => root.unmount()));
  const field = { id: key(), rank: 0, label: "Canal", spec: specs.select };
  const commands: unknown[] = [];
  let submitted = false;
  await act(async () =>
    root.render(
      <PropertyScope.Provider
        value={{
          fields: [field],
          update: async (edit) => {
            commands.push(edit);
            return undefined;
          },
        }}
      >
        <CollectionForm
          full={false}
          data={{ title: "Base", fields: [field], rows: [] }}
          submit={() => {
            submitted = true;
            return true;
          }}
        />
      </PropertyScope.Provider>,
    ),
  );
  const click = async (selector: string) =>
    act(async () => host.querySelector<HTMLButtonElement>(selector)!.click());
  await click(".cv-choice > button");
  const input = host.querySelector<HTMLInputElement>(".cv-choice input")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      "value",
    )!.set!.call(input, "Blog");
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
  await act(async () =>
    input.dispatchEvent(
      new window.KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        cancelable: true,
      }),
    ),
  );
  assert.deepEqual(commands, [
    {
      before: field,
      spec: { kind: "select", options: ["A", "Blog"] },
      presentation: { hidden: [] },
    },
  ]);
  assert.ok(!submitted);
});
