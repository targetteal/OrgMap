import assert from "node:assert/strict";
import test from "node:test";
import { memberChoices, memberKeys, resolveMember } from "./import-members";

test("homonyms keep distinct local IDs and only active members are assignable", () => {
  const members = ["José Melo", "jose  melo", "Ana"].map((displayName, i) => ({
    displayName,
    id: String(i),
    status: "ACTIVE",
  }));
  const options = memberChoices([
    ...members,
    { ...members[0], id: "3", status: "SUSPENDED" },
    { ...members[0], id: "4", memberType: "GUEST" },
  ]);
  assert.deepEqual(options, [
    ["0", "José Melo · ID 0"],
    ["1", "jose  melo · ID 1"],
    ["2", "Ana"],
  ]);
});
test("employee keys preserve leading zeroes, group repeated lines, and require an explicit active identity", () => {
  const ids = new Set(["local1", "local2"]);
  const rows = [[" 007 "], ["007"], ["7"], ["local1"], [""], ["__proto__"]];
  assert.deepEqual(
    [...memberKeys(rows, "0", ids)],
    [
      ["007", [2, 3]],
      ["7", [4]],
      ["__proto__", [7]],
    ],
  );
  const matches = new Map([
    ["007", "local1"],
    ["7", "local2"],
    ["deprecated", "removed"],
  ]);
  assert.equal(resolveMember("007", ids, matches), "local1");
  assert.equal(resolveMember("7", ids, matches), "local2");
  assert.equal(resolveMember("local2", ids, matches), "local2");
  assert.equal(resolveMember("", ids, matches), null);
  assert.throws(() => resolveMember("deprecated", ids, matches));
  assert.throws(() => resolveMember("__proto__", ids, matches));
});
