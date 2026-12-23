import assert from "node:assert/strict";
import test from "node:test";
import {
  validPropertyCell,
  validSpec,
} from "../../../../packages/contracts/collection-property";
import {
  evaluateExpression,
  validExpression,
} from "../../../../packages/contracts/property-expression";
import {
  compileRowExpression,
  editExpression,
  rowExpression,
} from "../../../../packages/content/row-expression";
import type {
  CollectionData,
  Row,
} from "../../../../packages/content/collection-data";
const n = crypto.randomUUID(),
  tags = crypto.randomUUID(),
  formula = crypto.randomUUID(),
  relation = crypto.randomUUID();
const sample: Row = {
  id: crypto.randomUUID(),
  name: "Pauta",
  rank: 1,
  status: "doing",
  period: "2026-11-02/2026-11-07",
  cells: { [n]: "2.5", [tags]: "1,0" },
};
const data: CollectionData = {
  title: "Roteiro",
  fields: [
    { id: n, label: "Preço unitário", rank: 0, spec: { kind: "number" } },
    {
      id: tags,
      label: "Temas",
      rank: 1,
      spec: { kind: "multiSelect", options: ["Arte", "Filosofia"] },
    },
    {
      id: formula,
      label: "Total",
      rank: 2,
      spec: { kind: "formula", expression: "[" + n + "] * 2" },
    },
    { id: relation, label: "Edições", rank: 3, spec: { kind: "relation" } },
  ],
  rows: [sample],
};
const now = new Date(2026, 11, 22, 15, 30);
function run(source: string) {
  return rowExpression(
    compileRowExpression(source, data.fields),
    sample,
    data,
    { now },
  );
}
test("Fórmulas localizam propriedades por nome e persistem referências por ID", () => {
  const expr = compileRowExpression(
    'if(Status == "Concluído", "Publicado", if(Período < now(), "Atrasado", "Em produção"))',
    data.fields,
  );
  assert.equal(rowExpression(expr, sample, data, { now }), "Atrasado");
  assert.equal(
    rowExpression(expr, { ...sample, status: "done" }, data, { now }),
    "Publicado",
  );
  assert.equal(run('prop("Preço unitário") + [Preço unitário] * 2'), 7.5);
  assert.equal(run("Total * 2"), 10);
  const stored = compileRowExpression("[Preço unitário] + 1", data.fields);
  assert.ok(validSpec({ kind: "formula", expression: stored }));
  assert.equal(
    editExpression(stored, [{ ...data.fields[0], label: "Valor" }]),
    "[Valor] + 1",
  );
  assert.equal(run('if(false, 1/0, "sem divisão")'), "sem divisão");
  assert.equal(run('join(Temas, " • ")'), "Filosofia • Arte");
  assert.equal(run('dateBetween(today(), Período, "days")'), 50);
  assert.equal(run("formatDate(dateAdd(Período, 4))"), "06/11/2026");
  assert.equal(run('contains(Temas, "Arte") && length(Temas)==2'), true);
  assert.equal(
    rowExpression(
      compileRowExpression('join(Edições, " / ")', data.fields),
      sample,
      data,
      { resolve: () => ["Dezembro", "Janeiro"] },
    ),
    "Dezembro / Janeiro",
  );
});
test("Fórmulas rejeitam código, referências desconhecidas, ciclos e resultados excessivos", () => {
  for (const expr of [
    "constructor(1)",
    "globalThis.process",
    "[name].length",
    "[foo]",
    "eval(1)",
    "1;2",
    "if(true,1)",
    "prop(null)",
    "1".repeat(3000),
    "(".repeat(26) + "1" + ")".repeat(26),
  ])
    assert.equal(validExpression(expr), false, expr);
  assert.throws(() => run('dateAdd("2026-02-31",1)'), /data/);
  assert.throws(() => run("1 / 0"), /zero/);
  assert.throws(() => run("Valor + 1"), /desconhecida/);
  assert.throws(() => run("Edições"), /indisponíveis/);
  assert.throws(
    () =>
      evaluateExpression("join([name], [status])", (id) =>
        id === "name" ? Array(80).fill("a") : "b".repeat(200),
      ),
    /longo/,
  );
  assert.throws(
    () =>
      rowExpression("[" + formula + "]", sample, {
        ...data,
        fields: [
          {
            ...data.fields[2],
            spec: { kind: "formula", expression: "[" + formula + "]" },
          },
        ],
      }),
    /circular/,
  );
});
test("Botões só aceitam ações conhecidas, em ordem válida e com variáveis já declaradas", () => {
  const spec = {
    kind: "button",
    action: "sequence",
    caption: "Entregar",
    icon: "send",
  };
  const define = {
    action: "variable",
    name: "$total",
    expression: "[" + formula + "]",
  };
  const assign = { action: "set", fieldId: n, expression: "[$total] + 2" };
  const open = { action: "open" };
  assert.equal(validSpec({ ...spec, steps: [define, assign, open] }), true);
  for (const steps of [
    [],
    [assign, define],
    [open, define],
    [define, define],
    [{ ...open, url: "foo" }],
    [{ action: "notify", memberId: "x" }],
    Array(13).fill({ action: "notify", memberId: n }),
  ])
    assert.equal(validSpec({ ...spec, steps }), false);
  assert.equal(validSpec({ kind: "formula", expression: "[$total]" }), false);
  assert.equal(
    rowExpression(assign.expression, sample, data, {
      variables: new Map([["$total", 4]]),
    }),
    6,
  );
});
test("100 opções e textos de até dois mil caracteres são aceitos sem enfraquecer tipos restritos", () => {
  const options = Array.from({ length: 100 }, (_, i) => "Tema " + i);
  const spec = { kind: "multiSelect" as const, options };
  assert.ok(validSpec(spec));
  assert.ok(!validSpec({ ...spec, options: [...options, "101"] }));
  assert.ok(validPropertyCell(spec, options.map((_, i) => i).join(",")));
  assert.ok(!validPropertyCell(spec, "0,99,0"));
  assert.ok(!validPropertyCell(spec, "100"));
  assert.ok(validPropertyCell(undefined, "a".repeat(2000)));
  assert.ok(!validPropertyCell(undefined, "a".repeat(2001)));
});
