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
  const click = (selector = 'button[type="submit"]') =>
    act(async () => target.querySelector<HTMLButtonElement>(selector)!.click());

  await render();
  await click();
  assert.match(target.textContent!, /Informe o título/);
  assert.equal(document.activeElement, control("Título"));
  await change("Título", "  Encontro  ");
  await change("Responsável", "Lúcia");
  await change("Local", "Sala 3");
  await click('button[aria-label="Status · A fazer"]');
  await act(async () =>
    [...target.querySelectorAll<HTMLButtonElement>(".status-popover button")]
      .find((button) => button.textContent === "Em andamento")!
      .click(),
  );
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
  assert.ok(
    target.textContent?.includes(`limite de ${collectionLimits.rows} itens`),
  );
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
  await click('button[type="button"]');
  assert.equal(control("Título").value, "");
  assert.ok(target.querySelector('button[aria-label="Status · A fazer"]'));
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

test("prévia aceita respostas sem gravar e a confirmação aplica o desenho à base", async (t) => {
  const { PropertyScope } = await import("./PropertyScope");
  const target = document.querySelector("main")!;
  const root = createRoot(target);
  t.after(async () => act(async () => root.unmount()));
  const mutations: unknown[] = [];
  await act(async () =>
    root.render(
      <PropertyScope.Provider
        value={{
          fields: [],
          update: async (edit) => {
            mutations.push(edit);
            return undefined;
          },
        }}
      >
        <CollectionForm
          data={{ title: "Pautas", fields: [], rows: [] }}
          full={false}
          submit={() => assert.fail("A prévia não deve enviar respostas")}
        />
      </PropertyScope.Provider>,
    ),
  );
  const click = (label: string) =>
    act(async () => {
      const button = [...target.querySelectorAll("button")].find(
        (el) => el.textContent?.trim() === label,
      );
      assert.ok(button, label);
      button.click();
    });
  const enter = (selector: string, value: string) =>
    act(async () => {
      const element = target.querySelector<HTMLInputElement>(selector)!;
      Object.getOwnPropertyDescriptor(
        dom.window.HTMLInputElement.prototype,
        "value",
      )!.set!.call(element, value);
      element.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    });
  await click("Editar formulário");
  await enter(".cfd-intro input", "Enviar pauta");
  await click("Prévia");
  assert.equal(target.querySelector("h4")?.textContent, "Enviar pauta");
  await enter('[data-form-field="name"] input', "Teste");
  await click("Adicionar item");
  assert.ok(target.querySelector('[role="status"]'));
  assert.equal(mutations.length, 0);
  await click("Voltar à edição");
  await click("Aplicar à base");
  assert.equal(mutations.length, 1);
  assert.equal(
    (mutations[0] as { formLayout: { title: string } }).formLayout.title,
    "Enviar pauta",
  );
});

test("só exige e envia respostas das perguntas que continuam visíveis", async (t) => {
  const target = document.querySelector("main")!;
  const root = createRoot(target);
  t.after(async () => act(async () => root.unmount()));
  const field = { id: crypto.randomUUID(), label: "Roteiro", rank: 0 };
  const saved: unknown[] = [];
  await act(async () =>
    root.render(
      <CollectionForm
        data={{
          title: "Pautas",
          fields: [field],
          rows: [],
          formLayout: {
            questions: [
              { id: "name" },
              {
                id: field.id,
                required: true,
                when: { field: "name", test: "contains", value: "vídeo" },
              },
            ],
            confirmation: "Recebemos sua pauta.",
          },
        }}
        full={false}
        submit={(input) => {
          saved.push(input);
          return true;
        }}
      />,
    ),
  );
  const type = (id: string, value: string) =>
    act(async () => {
      const input = target.querySelector<HTMLInputElement>(
        '[data-form-field="' + id + '"] input',
      )!;
      Object.getOwnPropertyDescriptor(
        dom.window.HTMLInputElement.prototype,
        "value",
      )!.set!.call(input, value);
      input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    });
  const send = () =>
    act(async () =>
      target.querySelector<HTMLButtonElement>('button[type="submit"]')!.click(),
    );
  await type("name", "Vídeo da semana");
  await send();
  assert.match(target.querySelector('[role="alert"]')!.textContent!, /Roteiro/);
  assert.equal(saved.length, 0);
  await type(field.id, "Uma ideia");
  await type("name", "Newsletter");
  assert.equal(
    target.querySelector('[data-form-field="' + field.id + '"]'),
    null,
  );
  await send();
  assert.deepEqual(saved, [{ name: "Newsletter", status: "todo", cells: {} }]);
  assert.match(target.textContent!, /Recebemos sua pauta/);
});

test("organizador mantém ajustes no item até a confirmação da aplicação na base", async (t) => {
  const { PropertyScope } = await import("./PropertyScope");
  const { ItemPropertyOrganizer } = await import("./ItemPropertyOrganizer");
  const { useState } = await import("react");
  const { Calendar } = await import("lucide-react");
  type Layout =
    import("../../../../packages/contracts/collection-layout").ItemLayout;
  const target = document.querySelector("main")!;
  const root = createRoot(target);
  t.after(async () => act(async () => root.unmount()));
  const mutations: Layout[] = [];
  let applied = false;
  function Harness() {
    const [layout, set] = useState<Layout>({ order: ["period"], hidden: [] });
    return (
      <PropertyScope.Provider
        value={{
          fields: [],
          update: async (edit) => {
            if ("itemLayout" in edit && edit.itemLayout)
              mutations.push(edit.itemLayout);
            return undefined;
          },
        }}
      >
        <ItemPropertyOrganizer
          label="Organizar"
          fields={[{ id: "period", label: "Período", Icon: Calendar }]}
          layout={layout}
          change={set}
          reset={() => {}}
          onApplied={() => {
            applied = true;
          }}
        />
      </PropertyScope.Provider>
    );
  }
  await act(async () => root.render(<Harness />));
  const click = (label: string) =>
    act(async () => {
      const el = [...target.querySelectorAll("button")].find(
        (b) =>
          b.getAttribute("aria-label") === label ||
          b.textContent?.trim() === label,
      );
      assert.ok(el, label);
      el.click();
    });
  await click("Fixar Período no início das propriedades");
  await click("Painel lateral");
  await click("Nova seção");
  await click("Aplicar a todos os itens");
  assert.equal(mutations.length, 0);
  await click("Aplicar layout à base");
  assert.equal(mutations.length, 1);
  assert.ok(applied);
  assert.ok(mutations[0].revision);
  assert.ok(mutations[0].panel);
  assert.deepEqual(mutations[0].pinned, ["period"]);
  assert.equal(mutations[0].sections?.length, 1);
});
