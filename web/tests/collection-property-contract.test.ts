import assert from "node:assert/strict";
import test from "node:test";
import {
  validPropertyCell,
  validSpec,
  type RollupSpec,
} from "../../packages/contracts/collection-property.js";

const collectionId = "10000000-0000-4000-8000-000000000001";
const relationId = "10000000-0000-4000-8000-000000000002";
const fieldId = "10000000-0000-4000-8000-000000000003";
const base = { kind: "rollup" as const, collectionId, relationId };

test("rollup aceita só as operações do contrato e os IDs que cada uma exige", () => {
  for (const operation of ["count", "done", "percent"] as const) {
    const spec: RollupSpec = { ...base, operation };
    assert.ok(validSpec(spec));
    assert.equal(validSpec({ ...spec, fieldId }), false);
  }
  for (const operation of ["sum", "average", "min", "max"] as const) {
    const spec: RollupSpec = { ...base, operation, fieldId };
    assert.ok(validSpec(spec));
    assert.equal(validSpec({ ...base, operation }), false);
    assert.equal(validSpec({ ...spec, fieldId: "inválido" }), false);
  }
  assert.equal(validSpec({ ...base, operation: "median", fieldId }), false);
  assert.equal(
    validSpec({ ...base, operation: "count", collectionId: "inválido" }),
    false,
  );
  assert.equal(
    validSpec({ ...base, operation: "count", relationId: "inválido" }),
    false,
  );
  assert.equal(
    validSpec({ ...base, operation: "count", extra: undefined }),
    false,
  );
  assert.equal(
    validSpec({ ...base, operation: "count", [Symbol()]: true }),
    false,
  );
  assert.equal(
    validSpec(
      Object.assign(Object.create({ fieldId }), { ...base, operation: "sum" }),
    ),
    false,
  );
});

test("nenhum valor, nem vazio, pode ser gravado em célula de rollup", () => {
  assert.equal(validPropertyCell({ ...base, operation: "count" }, ""), false);
  assert.equal(validPropertyCell({ ...base, operation: "count" }, "0"), false);
  assert.equal(
    validPropertyCell({ ...base, operation: "sum", fieldId }, "10"),
    false,
  );
});
