import assert from "node:assert/strict";
import test from "node:test";
import {
  relationAddress,
  parseRelationAddress,
  validSpec,
  validPropertyCell,
} from "../../../../packages/contracts/collection-property";

const room = "abcdefab-1234-5678-90ab-abcdefabcdef";
const collection = "ABCDEFAB-2345-6789-01AB-ABCDEFABCDEF";
const field = "abcdefab-3456-7890-12ab-abcdefabcdef";
const target = `v1:${room}:${collection}`;

test("addresses canonicalize rooms and preserve exact collection keys", () => {
  assert.equal(relationAddress(room.toUpperCase(), collection), target);
  assert.deepEqual(parseRelationAddress(target), {
    roomId: room,
    collectionId: collection,
  });
  assert.equal(parseRelationAddress(collection), undefined);
  assert.throws(() => relationAddress("room", collection), RangeError);
  assert.throws(() => relationAddress(room, "collection"), RangeError);
});

test("relation and rollup specs accept legacy UUIDs and versioned addresses", () => {
  assert.ok(validSpec({ kind: "relation" }));
  for (const collectionId of [collection, target]) {
    assert.ok(validSpec({ kind: "relation", collectionId }));
    for (const operation of ["count", "done", "percent"])
      assert.ok(
        validSpec({
          kind: "rollup",
          collectionId,
          relationId: field,
          operation,
        }),
      );
    for (const operation of ["sum", "average", "min", "max"])
      assert.ok(
        validSpec({
          kind: "rollup",
          collectionId,
          relationId: field,
          operation,
          fieldId: field,
        }),
      );
  }
  // Addresses identify collections only; relation cell values remain row UUIDs.
  assert.ok(
    validPropertyCell({ kind: "relation", collectionId: target }, field),
  );
  assert.ok(
    !validPropertyCell({ kind: "relation", collectionId: target }, target),
  );
});

test("malformed addresses are neither parsed nor valid relation or rollup targets", () => {
  for (const value of [
    "",
    "v1:",
    `v2:${room}:${collection}`,
    `V1:${room}:${collection}`,
    `v1:${room.toUpperCase()}:${collection}`,
    `v1:${room}:collection`,
    `v1:room:${collection}`,
    `v1:${room}:${collection}:extra`,
    `${target}\n`,
    ` ${target}`,
    `${target} `,
    `${collection}\n`,
  ]) {
    assert.equal(parseRelationAddress(value), undefined, value);
    assert.ok(!validSpec({ kind: "relation", collectionId: value }), value);
    assert.ok(
      !validSpec({
        kind: "rollup",
        collectionId: value,
        relationId: field,
        operation: "count",
      }),
      value,
    );
  }
});

test("address support does not loosen spec shape or operand validation", () => {
  const relation = { kind: "relation", collectionId: target };
  const rollup = {
    kind: "rollup",
    collectionId: target,
    relationId: field,
    operation: "count",
  };
  for (const value of [
    { ...relation, roomId: room },
    { ...relation, [Symbol("extra")]: true },
    { ...relation, collectionId: null },
    { ...relation, collectionId: undefined },
    { ...rollup, extra: true },
    { ...rollup, fieldId: field },
    { ...rollup, relationId: target },
    { ...rollup, operation: "other" },
    { ...rollup, operation: "sum" },
    { ...rollup, operation: "sum", fieldId: target },
    Object.assign(Object.create({ extra: true }), relation),
  ])
    assert.ok(!validSpec(value));
});
