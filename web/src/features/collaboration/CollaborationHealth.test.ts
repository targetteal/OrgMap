import assert from "node:assert/strict";
import test from "node:test";
import type { FeatureContext } from "../../feature-contract";
import { inspectCollaboration } from "./CollaborationHealth";
function fixture(changed = false) {
  const paths: string[] = [];
  const context = {
    organizationId: "a",
    bootstrap: { membership: { id: "b" } },
    session: { account: { id: "c" } },
    api: async (path: string) => {
      paths.push(path);
      if (path === "/me") return { data: { account: { id: changed ? "d" : "c" }, organizations: [{id:"a", memberId:"b"}] } };
      if (path.endsWith("/plugins?diagnostics=1")) return { data: { enabled: ["pages", "boards"] } };
      if (path.endsWith("?scope=resources")) return { data: { rooms: [] } };
      throw Error("unavailable");
    },
  } as unknown as FeatureContext;
  return {context, paths};
}

test("diagnostics isolate library failures and never provision chat", async () => {
  const {context, paths} = fixture();
  const rows = await inspectCollaboration(context, new AbortController().signal);
  assert.deepEqual(rows.map(r => r.ok), [true, true, true, false, undefined]);
  assert.ok(paths.every(path => !path.endsWith("/collaboration")));
  assert.equal(paths.length, 4);
});

test("account mismatch prevents any workspace check", async () => {
  const {context, paths} = fixture(true);
  const rows = await inspectCollaboration(context, new AbortController().signal);
  assert.deepEqual(paths, ["/me"]);
  assert.equal(rows[0].ok, false);
});
