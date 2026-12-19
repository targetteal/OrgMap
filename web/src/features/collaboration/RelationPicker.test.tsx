import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { JSDOM } from "jsdom";
import { act } from "react";
import type { Field, Row } from "./CollectionData";

const dom = new JSDOM("<!doctype html><main class='co-shell'></main>", {
  pretendToBeVisual: true,
});
for (const key of ["window", "document", "navigator", "HTMLElement"] as const) {
  Object.defineProperty(globalThis, key, {
    configurable: true,
    value: key === "window" ? dom.window : dom.window[key],
  });
}
Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", {
  configurable: true,
  value: true,
});
registerHooks({
  load(url, options, next) {
    if (url.endsWith(".css")) {
      return { format: "module", source: "export {};", shortCircuit: true };
    }
    return next(url, options);
  },
});
const { createRoot } = await import("react-dom/client");
const { PropertyCell } = await import("./CollectionProperty");
const rows: Row[] = Array.from({ length: 200 }, (_, i) => ({
  id: String(i),
  name: i === 54 ? "Revisão editorial" : "Item " + i,
  status: "todo",
  rank: i,
  cells: {},
}));
const field: Field = {
  id: "relation",
  label: "Dependência",
  spec: { kind: "relation" },
  rank: 0,
};
const container = document.querySelector("main")!;
const options = () => [
  ...container.querySelectorAll<HTMLElement>('[role="option"]'),
];
const pickers = () => [
  ...container.querySelectorAll<HTMLButtonElement>(".collab-relation-trigger"),
];

function type(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(
    dom.window.HTMLInputElement.prototype,
    "value",
  )!.set!.call(input, value);
  input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
}

function press(target: HTMLElement, key: string) {
  const event = new dom.window.KeyboardEvent("keydown", {
    key,
    bubbles: true,
    cancelable: true,
  });
  target.dispatchEvent(event);
  return event;
}

test("duzentas células só montam as opções da relação aberta, com busca e teclado", async () => {
  const root = createRoot(container);
  const saved: [string, string][] = [];
  let submitted = 0;
  try {
    await act(async () =>
      root.render(
        <form
          onSubmit={(event) => {
            event.preventDefault();
            submitted++;
          }}
        >
          {rows.map((row) => (
            <PropertyCell
              key={row.id}
              {...{ field, rows }}
              label={field.label}
              row={{ ...row }}
              value=""
              save={(value) => {
                saved.push([row.id, value]);
              }}
            />
          ))}
        </form>,
      ),
    );
    assert.equal(pickers().length, 200);
    assert.equal(options().length, 0);

    const target = pickers()[0];
    await act(async () => {
      press(target, "ArrowDown");
    });
    assert.equal(options().length, 199);
    assert.ok(!options().some((option) => option.textContent === "Item 0"));
    const search =
      container.querySelector<HTMLInputElement>('[role="combobox"]')!;
    assert.equal(document.activeElement, search);
    assert.equal(search.closest("form"), null);
    await act(async () => type(search, "revisao"));
    assert.deepEqual(
      options().map((option) => option.textContent),
      ["Revisão editorial"],
    );
    await act(async () => {
      press(search, "Enter");
    });
    assert.deepEqual(saved, [["0", "54"]]);
    assert.equal(submitted, 0);
    assert.equal(options().length, 0);
    assert.equal(document.activeElement, target);
  } finally {
    await act(async () => root.unmount());
  }
});

test("vínculo indisponível permanece até seleção explícita e o painel pertence ao diálogo", async () => {
  const root = createRoot(container);
  const saved: string[] = [];
  try {
    await act(async () =>
      root.render(
        <dialog open>
          <PropertyCell
            {...{ field, rows }}
            row={rows[3]}
            label={field.label}
            value="antigo"
            save={(value) => {
              saved.push(value);
            }}
          />
        </dialog>,
      ),
    );
    const target = pickers()[0];
    assert.match(target.textContent ?? "", /Item indisponível/);
    await act(async () => target.click());
    const search =
      container.querySelector<HTMLInputElement>('[role="combobox"]')!;
    assert.ok(search.closest("dialog"));
    await act(async () => {
      press(search, "Enter");
    });
    assert.deepEqual(saved, []);
    await act(async () => {
      const event = press(search, "Escape");
      assert.equal(event.defaultPrevented, true);
    });
    assert.equal(document.activeElement, target);
    assert.equal(options().length, 0);
    assert.match(target.textContent ?? "", /Item indisponível/);

    await act(async () => target.click());
    await act(async () =>
      options()
        .find((option) => option.textContent === "Sem vínculo")!
        .click(),
    );
    assert.deepEqual(saved, [""]);
  } finally {
    await act(async () => root.unmount());
  }
});

test("preserva a opção destacada por ID quando outra linha some ou muda de posição", async () => {
  const root = createRoot(container);
  const saved: string[] = [];
  const [alpha, beta, gamma] = ["Alfa", "Beta", "Gama"].map((name, index) => ({
    ...rows[index],
    name,
  }));
  const render = (items: Row[]) =>
    root.render(
      <PropertyCell
        field={field}
        rows={items}
        label={field.label}
        value=""
        save={(value) => {
          saved.push(value);
        }}
      />,
    );
  try {
    await act(async () => render([alpha, beta, gamma]));
    await act(async () => pickers()[0].click());
    const search =
      container.querySelector<HTMLInputElement>('[role="combobox"]')!;
    await act(async () => {
      press(search, "ArrowDown");
      press(search, "ArrowDown");
    });
    const original = search.getAttribute("aria-activedescendant")!;
    assert.equal(document.getElementById(original)?.textContent, "Beta");

    await act(async () => render([beta, gamma]));
    assert.equal(search.getAttribute("aria-activedescendant"), original);
    await act(async () => render([gamma, beta]));
    assert.equal(search.getAttribute("aria-activedescendant"), original);
    await act(async () => {
      press(search, "Enter");
    });
    assert.deepEqual(saved, [beta.id]);
  } finally {
    await act(async () => root.unmount());
  }
});

test("se o destaque sumir, Enter não salva outra linha e o seletor exige nova escolha", async () => {
  const root = createRoot(container);
  const saved: string[] = [];
  const [alpha, beta, gamma] = ["Alfa", "Beta", "Gama"].map((name, index) => ({
    ...rows[index],
    name,
  }));
  const render = (items: Row[]) =>
    root.render(
      <PropertyCell
        field={field}
        rows={items}
        label={field.label}
        value=""
        save={(value) => {
          saved.push(value);
        }}
      />,
    );
  try {
    await act(async () => render([alpha, beta, gamma]));
    await act(async () => pickers()[0].click());
    const search =
      container.querySelector<HTMLInputElement>('[role="combobox"]')!;
    await act(async () => {
      press(search, "ArrowDown");
      press(search, "ArrowDown");
    });
    assert.equal(
      options().find((option) => option.dataset.active)?.textContent,
      "Beta",
    );

    await act(async () => render([alpha, gamma]));
    assert.equal(search.hasAttribute("aria-activedescendant"), false);
    assert.match(
      container.querySelector('[role="status"]')!.textContent!,
      /Escolha outro item/,
    );
    await act(async () => type(search, ""));
    await act(async () => {
      press(search, "Enter");
    });
    assert.deepEqual(saved, []);
    assert.equal(document.activeElement, search);

    await act(async () => {
      press(search, "ArrowUp");
    });
    assert.equal(
      options().find((option) => option.dataset.active)?.textContent,
      "Gama",
    );
    await act(async () => {
      press(search, "Enter");
    });
    assert.deepEqual(saved, [gamma.id]);
  } finally {
    await act(async () => root.unmount());
  }
});
