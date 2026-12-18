import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateRollup,
  sources,
  needsField,
  type Calculation,
} from "./CollectionRollup";
import type { CollectionData, Row } from "./CollectionData";
import type { RollupSpec } from "../../../../packages/contracts/collection-property";

const row = (name: string, amount?: string, target = "a"): Row => ({
  id: name,
  name,
  rank: 1,
  status: name === "one" ? "done" : "doing",
  cells: {
    project: target,
    ...(amount === undefined ? {} : { hours: amount }),
  },
});
function page(rows: Row[]) {
  const data: CollectionData = {
    title: "Oficinas",
    fields: [
      {
        id: "project",
        rank: 1,
        label: "Projeto",
        spec: { kind: "relation", collectionId: "projects" },
      },
      { id: "hours", rank: 2, label: "Horas", spec: { kind: "number" } },
    ],
    rows,
  };
  return new Map([["workshops", data]]);
}
function spec(op: Calculation): RollupSpec {
  return {
    kind: "rollup",
    collectionId: "workshops",
    relationId: "project",
    ...(needsField(op)
      ? { operation: op, fieldId: "hours" }
      : { operation: op }),
  };
}
test("aggregates incoming links only, respecting zero, missing values, status and negative amounts", () => {
  const index = page([
    row("one", "2.5"),
    row("two", "0"),
    row("three"),
    row("four", "-1"),
    row("five", "900", "b"),
  ]);
  const calc = (op: Calculation) =>
    calculateRollup(spec(op), index, "projects", "a")!;
  assert.equal(calc("count").text, "4");
  assert.equal(calc("done").text, "1");
  assert.equal(calc("percent").text, "25%");
  assert.equal(calc("sum").text, "1,5");
  assert.equal(calc("average").text, "0,5");
  assert.equal(calc("min").text, "-1");
  assert.equal(calc("max").text, "2,5");
  assert.equal(calc("average").used, 3);
  assert.equal(calc("average").rows.length, 4);
  assert.equal(sources(index, "projects").length, 1);
  assert.equal(sources(index, "other").length, 0);
});
test("removed, redirected and retyped sources never fall back to rows with matching IDs", () => {
  const index = page([row("one", "4")]);
  const next = page([row("one", "8")]);
  const read = (target = "projects") =>
    calculateRollup(spec("sum"), index, target, "a");
  assert.equal(read()?.text, "4");
  assert.equal(calculateRollup(spec("sum"), next, "projects", "a")?.text, "8");
  assert.equal(read("other"), undefined);
  index.get("workshops")!.fields[1].spec = { kind: "checkbox" };
  assert.equal(read(), undefined);
  index.delete("workshops");
  assert.equal(read(), undefined);
});
test("no linked rows is distinct from linked zero or absent numeric inputs", () => {
  const index = page([row("one")]);
  assert.equal(
    calculateRollup(spec("count"), index, "projects", "b")?.text,
    "0",
  );
  assert.equal(
    calculateRollup(spec("percent"), index, "projects", "b")?.text,
    "—",
  );
  assert.equal(calculateRollup(spec("sum"), index, "projects", "a")?.text, "—");
  assert.equal(
    calculateRollup(spec("sum"), page([row("one", "0")]), "projects", "a")
      ?.text,
    "0",
  );
});
test("only complete collections announce 100 percent", () => {
  const rows = Array.from({ length: 200 }, (_, i) => ({
    ...row(String(i)),
    status: i === 199 ? ("doing" as const) : ("done" as const),
  }));
  assert.equal(
    calculateRollup(spec("percent"), page(rows), "projects", "a")?.text,
    "99,5%",
  );
  assert.equal(
    calculateRollup(spec("percent"), page(rows.slice(0, 199)), "projects", "a")
      ?.text,
    "100%",
  );
});
test("homonymous links have distinct labels and stable references", () => {
  const index = page([]);
  index.set("copy", index.get("workshops")!);
  const choices = sources(index, "projects");
  assert.notEqual(choices[0].label, choices[1].label);
  assert.equal(choices[1].collectionId, "copy");
});

test("formula operands follow authorized relations, source edits and removals", async () => {
  const { formulaOperand } = await import("./CollectionRollup");
  const project = row("a");
  const projects: CollectionData = { title: "Projetos", rows: [project], fields: [
    {id: "total", rank: 1, label: "Total", spec: spec("sum")},
    {id: "loop", rank: 2, label: "Ciclo", spec: {kind:"formula",left:"loop",right:"loop",operator:"+"}},
  ] };
  for (const [hours, target, sum, count] of [["3","a",5,2],["4","a",6,2],["4","b",2,1]] as const) {
    const index = page([row("one","2"),row("two",hours,target)]);
    index.set("projects",projects);
    assert.equal(formulaOperand(index,"projects",project,"total"),sum);
    assert.equal(calculateRollup(spec("count"),index,"projects","a")?.numeric,count);
    assert.match(String(formulaOperand(index,"projects",project,"loop")),/circular/);
    index.delete("workshops");
    assert.equal(formulaOperand(index,"projects",project,"total"),"Origem indisponível");
  }
});

test("an optional remote source contributes only while present in the authorized index", () => {
  const index = page([row("aberta", "2")]);
  const privateKey = "página privada";
  index.set(privateKey, { ...index.get("workshops")!, rows: [row("pessoal", "3")] });
  const calculation: RollupSpec = {
    ...spec("sum"),
    additional: [{ collectionId: privateKey, relationId: "project", fieldId: "hours" }],
  };
  const owner = calculateRollup(calculation, index, "projects", "a");
  assert.equal(owner?.numeric, 5);
  assert.deepEqual(owner?.contributions.map(item => item.collectionId), ["workshops", privateKey]);

  const reader = calculateRollup(calculation, page([row("aberta", "2")]), "projects", "a");
  assert.equal(reader?.numeric, 2);
  assert.deepEqual(reader?.rows.map(task => task.name), ["aberta"]);
});
