import test from "node:test";
import assert from "node:assert/strict";
import {
  columns,
  partition,
  queryRows,
  dateProjection,
  restoreHours,
  aggregate,
} from "./ViewEngine";
import {
  readQuery,
  type Query,
} from "../../../../packages/contracts/collection-query";
import type { CollectionData, Row } from "./CollectionData";
const data: CollectionData = {
  title: "Pautas",
  fields: [
    {
      id: "channel",
      label: "Canal",
      rank: 1,
      spec: { kind: "multiSelect", options: ["Blog", "Newsletter", "Site"] },
    },
    { id: "cost", label: "Custo", rank: 2, spec: { kind: "number" } },
    { id: "date", label: "Publicação", rank: 3, spec: { kind: "date" } },
  ],
  rows: [],
};
const cols = columns(data, (r, f) => r.cells[f.id] ?? "", new Map());
function row(name: string, channel: string, cost: string, date: string): Row {
  return {
    id: name,
    name,
    rank: 1,
    cells: { channel, cost, date },
    status: "doing",
  };
}
const rows = [
  row("Ação", "0,1", "125", "2026-12-22T18:40"),
  row("Revisão", "1", "125", "2026-12-28"),
  row("Capa", "0", "9", "2026-12-29"),
  row("Externa", "", "", ""),
];
test("filtro composto, datas relativas e desempate por nome preservam ordem original", () => {
  const q: Query = {
    filter: {
      join: "all",
      rules: [
        { field: "date", op: "next", value: "7" },
        {
          join: "any",
          rules: [
            { field: "channel", op: "is", value: "1" },
            { field: "name", op: "contains", value: "acao" },
          ],
        },
      ],
    },
    order: [
      { field: "cost", desc: true },
      { field: "name", desc: true },
    ],
  };
  assert.deepEqual(readQuery(JSON.stringify(q)), q);
  assert.deepEqual(
    queryRows(rows, q, cols, "2026-12-22", "").map((r) => r.name),
    ["Revisão", "Ação"],
  );
  assert.equal(rows[0].name, "Ação");
  assert.equal(
    queryRows(
      rows,
      {
        filter: {
          join: "any",
          rules: [{ field: "name", op: "contains", value: "acao" }],
        },
      },
      cols,
      "",
      "",
    ).length,
    1,
  );
  assert.equal(
    readQuery(JSON.stringify({ ...q, order: Array(13).fill(q.order![0]) })),
    undefined,
  );
  assert.equal(
    readQuery(
      '{"filter":{"join":"any","rules":[{"field":"cost","op":"constructor","value":""}]}}',
    ),
    undefined,
  );
});
test("grupos multivalorados, média sem ausentes e ordem customizada", () => {
  assert.deepEqual(
    partition(rows, cols.get("channel")!, true, ["1", "0"]).map((g) => [
      g.label,
      g.rows.length,
    ]),
    [
      ["Newsletter", 2],
      ["Blog", 2],
      ["Sem canal", 1],
    ],
  );
  assert.equal(aggregate(rows, { measure: "avg" }, cols.get("cost")), 259 / 3);
  assert.equal(aggregate(rows, { measure: "min" }, cols.get("cost")), 9);
});
test("calendário por data customizada conserva horário e não altera Período", () => {
  const r = { ...rows[0], period: "2026-12-01" };
  assert.equal(dateProjection(r, "date").period, "2026-12-22");
  assert.equal(restoreHours(r.cells.date, "2026-12-26"), "2026-12-26T18:40");
  assert.equal(r.period, "2026-12-01");
});

import { personalViewStore } from "./BaseItemRoute";
import type { FeatureContext } from "../../feature-contract";
import { validView } from "../../../../packages/contracts/collection-views";
test("vistas privadas separam membros, revisão de acesso, base e layout na mesma aba", () => {
  const prior = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  const memory = new Map<string, string>();
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => memory.get(key),
      setItem: (key: string, value: string) => memory.set(key, value),
      removeItem: (key: string) => memory.delete(key),
    },
  });
  try {
    const store = (id = "a", revision = 1, path = "base") =>
      personalViewStore(
        {
          organizationId: "o",
          bootstrap: { membership: { id }, authorizationRevision: revision },
        } as unknown as FeatureContext,
        "r",
        path,
      );
    store().write({ board: { group: "channel" }, calendar: { date: "date" } });
    assert.equal(store().read().board.group, "channel");
    assert.equal(store().read().calendar.date, "date");
    assert.deepEqual(store("b").read(), {});
    assert.deepEqual(store("a", 2).read(), {});
    assert.deepEqual(store("a", 1, "outra").read(), {});
    store().write({});
    assert.equal(memory.size, 0);
  } finally {
    if (prior) Object.defineProperty(globalThis, "sessionStorage", prior);
    else Reflect.deleteProperty(globalThis, "sessionStorage");
  }
});
test("vista compartilhada aceita consulta validada e continua lendo documentos anteriores", () => {
  const saved = {
    collectionId: crypto.randomUUID(),
    name: "Custo por canal",
    layout: "chart",
    sort: "rank",
    status: "",
  };
  assert.ok(validView(saved));
  assert.ok(
    validView({
      ...saved,
      queryConfig: JSON.stringify({
        dimension: "channel",
        chart: "line",
        measure: "avg",
        metric: "cost",
      }),
    }),
  );
  assert.equal(
    validView({
      ...saved,
      queryConfig: '{"order":[{"field":"status","desc":42}]}',
    }),
    false,
  );
});
