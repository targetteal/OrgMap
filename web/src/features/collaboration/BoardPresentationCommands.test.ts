import test from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import type { FeatureContext } from "../../feature-contract";
import { encode } from "./model";
import { presentationCommands } from "./BoardPresentationCommands";
test("commands serialize, carry session id, and only hydrate server-confirmed updates as remote", async () => {
  const server = new Y.Doc(),
    doc = new Y.Doc();
  server.getMap("workshop").set("presenting", true);
  server.getMap("workshop").set("sessionId", "session");
  let resolve!: (value: { data: { update: string } }) => void;
  const calls: { path: string; options: any }[] = [];
  const context = {
    organizationId: "org",
    api: async (path: string, options: unknown) => {
      calls.push({ path, options });
      return await new Promise((r) => {
        resolve = r;
      });
    },
  } as unknown as FeatureContext;
  const commands = presentationCommands(),
    origins: unknown[] = [];
  doc.on("update", (_u, origin) => origins.push(origin));
  const first = commands.run(context, doc, "room", "start", {
    frameId: "frame",
  });
  assert.equal(doc.getMap("workshop").get("presenting"), undefined);
  assert.equal(await commands.run(context, doc, "room", "start"), false);
  assert.equal(calls.length, 1);
  assert.equal(
    calls[0].path,
    "/organizations/org/collaboration/rooms/room/presentation",
  );
  assert.deepEqual(calls[0].options.body, {
    action: "start",
    frameId: "frame",
  });
  assert.ok(calls[0].options.key);
  resolve({ data: { update: encode(Y.encodeStateAsUpdate(server)) } });
  assert.equal(await first, true);
  assert.equal(doc.getMap("workshop").get("presenting"), true);
  assert.deepEqual(origins, ["remote"]);
  const stop = commands.run(context, doc, "room", "stop");
  assert.deepEqual(calls[1].options.body, {
    action: "stop",
    sessionId: "session",
  });
  resolve({ data: { update: encode(Y.encodeStateAsUpdate(server)) } });
  await stop;
  server.destroy();
  doc.destroy();
});
test("legacy recovery omits missing session and late replies never enter a replaced document scope", async () => {
  const doc = new Y.Doc(),
    server = new Y.Doc();
  server.getMap("workshop").set("presenting", true);
  let resolve!: (value: { data: { update: string } }) => void, body: unknown;
  const c = {
    organizationId: "org",
    api: async (_p: string, o: { body: unknown }) => {
      body = o.body;
      return await new Promise((r) => {
        resolve = r;
      });
    },
  } as unknown as FeatureContext;
  const commands = presentationCommands();
  await assert.rejects(() => commands.run(c, doc, "room", "stop"));
  const recover = commands.run(c, doc, "room", "recover");
  assert.deepEqual(body, { action: "recover" });
  commands.invalidate();
  resolve({ data: { update: encode(Y.encodeStateAsUpdate(server)) } });
  assert.equal(await recover, false);
  assert.equal(doc.getMap("workshop").size, 0);
  server.destroy();
  doc.destroy();
});

test("failed authorization leaves presentation untouched and releases command lock", async () => {
  const doc = new Y.Doc();
  doc.getMap("workshop").set("sessionId", "old");
  doc.getMap("workshop").set("presenting", true);
  let calls = 0;
  const context = {
    organizationId: "org",
    api: async () => {
      calls++;
      throw new Error("FORBIDDEN");
    },
  } as unknown as FeatureContext;
  const commands = presentationCommands();
  await assert.rejects(
    () => commands.run(context, doc, "room", "stop"),
    /FORBIDDEN/,
  );
  assert.equal(commands.busy, false);
  assert.equal(doc.getMap("workshop").get("presenting"), true);
  assert.equal(doc.getMap("workshop").get("sessionId"), "old");
  await assert.rejects(
    () => commands.run(context, doc, "room", "go", { frameId: "frame" }),
    /FORBIDDEN/,
  );
  assert.equal(calls, 2);
  doc.destroy();
});
