import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { JSDOM } from "jsdom";
import { act } from "react";
import type { Row } from "./CollectionData";

registerHooks({
  load(url, options, next) {
    if (url.endsWith(".css")) {
      return { format: "module", source: "export {};", shortCircuit: true };
    }
    return next(url, options);
  },
});

const dom = new JSDOM(
  "<!doctype html><button>Editar data</button><main></main>",
  {
    pretendToBeVisual: true,
  },
);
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
dom.window.HTMLDialogElement.prototype.showModal = function () {
  this.open = true;
};
dom.window.HTMLDialogElement.prototype.close = function () {
  this.open = false;
};

const { createRoot } = await import("react-dom/client");
const { CalendarMove, movePeriodTo } = await import("./CalendarMove");
const container = document.querySelector("main")!;
const row: Row = {
  id: "item",
  name: "Entrega",
  status: "todo",
  rank: 0,
  cells: {},
  period: "2026-12-30/2027-01-02",
};

test("reagenda pela data exata e preserva dias civis em meses, anos e DST", () => {
  assert.equal(movePeriodTo(row.period, "2028-02-28"), "2028-02-28/2028-03-02");
  assert.equal(movePeriodTo(row.period, "2024-03-09"), "2024-03-09/2024-03-12");
  assert.equal(
    movePeriodTo("1000-01-01/1000-01-02", "9999-12-30"),
    "9999-12-30/9999-12-31",
  );
  assert.equal(
    movePeriodTo("2026-01-01/2026-01-01", "2028-02-29"),
    "2028-02-29/2028-02-29",
  );
  assert.equal(movePeriodTo("2026-01-01", "9999-12-31"), "9999-12-31");
  assert.equal(movePeriodTo(undefined, "1000-01-01"), "1000-01-01");
  assert.equal(movePeriodTo(row.period, "9999-12-29"), null);
  assert.equal(movePeriodTo(row.period, "2027-02-29"), null);
  assert.equal(movePeriodTo(row.period, "0999-12-31"), null);
  assert.equal(movePeriodTo("2026-01-31/2026-01-01", "2028-02-29"), null);
});

test("prévia acompanha a data editada e confirmação nativa envia o intervalo válido", async () => {
  const root = createRoot(container);
  const sent: (string | undefined)[] = [];
  const trigger = document.querySelector<HTMLButtonElement>("body > button")!;
  trigger.focus();
  try {
    await act(async () =>
      root.render(
        <CalendarMove
          {...{ row }}
          initialDate="9999-12-29"
          close={() => {}}
          apply={(period) => {
            sent.push(period);
          }}
        />,
      ),
    );
    const dialog = container.querySelector("dialog")!;
    const input = container.querySelector("input")!;
    const form = container.querySelector("form")!;
    assert.equal(dialog.open, true);
    assert.equal(document.activeElement, input);
    await act(async () => {
      form.requestSubmit();
    });
    assert.deepEqual(sent, []);
    assert.match(
      container.querySelector("[role='alert']")!.textContent!,
      /ultrapassa o limite/,
    );

    const setValue = Object.getOwnPropertyDescriptor(
      dom.window.HTMLInputElement.prototype,
      "value",
    )!.set!;
    await act(async () => {
      setValue.call(input, "2028-02-28");
      input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    });
    assert.deepEqual(
      [...container.querySelectorAll("time")].map((time) => time.dateTime),
      ["2028-02-28", "2028-03-02"],
    );
    await act(async () => {
      form.requestSubmit();
    });
    assert.deepEqual(sent, ["2028-02-28/2028-03-02"]);
  } finally {
    await act(async () => root.unmount());
  }
  assert.equal(document.activeElement, trigger);
});

test("remover a data envia undefined e o evento nativo de Escape apenas cancela", async () => {
  const root = createRoot(container);
  const sent: (string | undefined)[] = [];
  let cancelled = 0;
  try {
    await act(async () =>
      root.render(
        <CalendarMove
          {...{ row }}
          initialDate="2027-01-05"
          close={() => {
            cancelled++;
          }}
          apply={(period) => {
            sent.push(period);
          }}
        />,
      ),
    );
    const dialog = container.querySelector("dialog")!;
    const escape = new dom.window.Event("cancel", { cancelable: true });
    await act(async () => {
      dialog.dispatchEvent(escape);
    });
    assert.equal(cancelled, 1);
    assert.equal(escape.defaultPrevented, true);
    assert.deepEqual(sent, []);
    const remove = [...dialog.querySelectorAll("button")].find(
      (button) => button.textContent === "Remover data",
    )!;
    await act(async () => remove.click());
    assert.deepEqual(sent, [undefined]);
  } finally {
    await act(async () => root.unmount());
  }
});

test("calendário revalida a data no desfazer mesmo depois de navegar entre semanas", async () => {
  const { CollectionCalendar } = await import("./CollectionCalendar");
  const root = createRoot(container);
  const attempts: unknown[] = [];
  let actual: string | undefined = row.period;
  const render = async () =>
    act(async () =>
      root.render(
        <CollectionCalendar
          rows={[{ ...row, period: actual }]}
          anchor="2026-12-31"
          today="2026-12-31"
          move={() => {}}
          full={false}
          create={() => {}}
          edit={() => {}}
          reschedule={(id, expected, next) => {
            attempts.push([id, expected, next]);
            if (expected !== actual) return false;
            actual = next;
            return true;
          }}
        />,
      ),
    );
  const click = async (selector: string) =>
    act(async () => {
      const btn = container.querySelector<HTMLButtonElement>(selector);
      assert.ok(btn, selector);
      btn.click();
    });
  try {
    await render();
    await click(".cc-segment .cc-pick");
    await click(".collab-calendar-move-remove");
    assert.equal(actual, undefined);
    actual = "2027-01-01";
    await render();
    await click(".cc-scale button:last-child");
    await click(".cc-nav button:last-child");
    await click(".cc-feedback button");
    assert.deepEqual(attempts, [
      [row.id, row.period, undefined],
      [row.id, undefined, row.period],
    ]);
    assert.equal(actual, "2027-01-01");
    assert.match(
      container.querySelector(".cc-feedback")!.textContent!,
      /mudou em outra sessão/,
    );
  } finally {
    await act(async () => root.unmount());
  }
});
