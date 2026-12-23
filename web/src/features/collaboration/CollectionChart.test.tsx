import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { CollectionChart } from "./CollectionChart";
import { columns } from "./ViewEngine";
import type { CollectionData, Row } from "./CollectionData";

test("gráfico editorial soma por canal, segmenta por status e abre a pauta da barra", async (t) => {
  const { window } = new JSDOM("<main/>");
  Object.assign(globalThis, {
    window,
    document: window.document,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const target = window.document.querySelector("main")!;
  const root = createRoot(target);
  t.after(async () => {
    await act(async () => root.unmount());
    window.close();
  });
  const row = (
    id: string,
    channel: string,
    cost: string,
    status: Row["status"],
  ): Row => ({ id, name: id, status, cells: { channel, cost }, rank: 0 });
  const data: CollectionData = {
    title: "Pautas",
    rows: [
      row("Entrevista", "0", "320", "todo"),
      row("Ensaio", "0", "680", "doing"),
      row("Edição", "1", "490", "done"),
    ],
    fields: [
      {
        id: "channel",
        label: "Canal",
        rank: 1,
        spec: { kind: "select", options: ["Blog", "Newsletter"] },
      },
      { id: "cost", label: "Custo", rank: 2, spec: { kind: "number" } },
    ],
  };
  const cols = columns(data, (r, f) => r.cells[f.id] ?? "", new Map());
  let destination = "";
  for (const mode of [
    "horizontal",
    "vertical",
    "line",
    "donut",
    "number",
  ] as const) {
    await act(async () =>
      root.render(
        <CollectionChart
          columns={cols}
          config={{ dimension: "channel", measure: "sum", metric: "cost" }}
          rows={data.rows}
          mode={mode}
          edit={(id) => {
            destination = id;
          }}
          setMode={() => {}}
        />,
      ),
    );
    assert.match(target.textContent!, /Soma de Custo/);
    if (mode === "number")
      assert.equal(target.querySelector("output")!.textContent, "1.490");
    else assert.match(target.textContent!, /1\.000/);
    if (mode === "horizontal") {
      await act(async () =>
        target
          .querySelector<HTMLButtonElement>(".cv-chart-groups button")!
          .click(),
      );
      assert.equal(target.querySelectorAll("li").length, 2);
      await act(async () =>
        target.querySelector<HTMLButtonElement>("li button")!.click(),
      );
      assert.equal(destination, "Entrevista");
    }
  }
  await act(async () =>
    root.render(
      <CollectionChart
        columns={cols}
        config={{
          dimension: "channel",
          series: "status",
          measure: "sum",
          metric: "cost",
        }}
        rows={data.rows}
        mode="horizontal"
        edit={() => {}}
        setMode={() => {}}
      />,
    ),
  );
  assert.equal(target.querySelectorAll(".vq-plot").length, 3);
  assert.match(target.textContent!, /320/);
});
