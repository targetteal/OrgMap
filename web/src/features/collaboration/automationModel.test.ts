import assert from "node:assert/strict";
import test from "node:test";
import { groups, type Rule } from "./automationModel";

test("o histórico não apaga a seleção dos webhooks ao reabrir a regra agrupada", () => {
  const history: Rule = {
    id: "first",
    groupId: "group",
    ownerId: "owner",
    name: "Avisos",
    scope: "page",
    roomId: "page",
    targetId: "page",
    event: "page.updated",
    action: "history",
    condition: "any",
    state: "active",
    destinationId: null,
    payloadFields: [],
  };
  const hook: Rule = {
    ...history,
    id: "second",
    action: "webhook",
    destinationId: "destination",
    payloadFields: ["pageTitle"],
  };
  for (const rules of [
    [history, hook],
    [hook, history],
  ]) {
    const rule = groups(rules).get("group");
    assert.deepEqual(rule?.payloadFields, ["pageTitle"]);
    assert.deepEqual(rule?.triggers, ["page.updated"]);
    assert.equal(rule?.actions.length, 2);
  }
  assert.deepEqual(history.payloadFields, []);
});

test("reúne o gatilho parametrizado mesmo quando a primeira linha é legada", () => {
  const base: Rule = {
    id: "first",
    groupId: "group",
    ownerId: "owner",
    name: null,
    scope: "page",
    roomId: "page",
    targetId: "page",
    event: "page.updated",
    action: "history",
    condition: "any",
    state: "active",
    destinationId: null,
    payloadFields: [],
    propertyTrigger: null,
  };
  const trigger = {
    propertyId: "pageTitle",
    kind: "text",
    mode: "changed",
  } as const;
  const merged = groups([
    base,
    {
      ...base,
      id: "second",
      event: "property.changed",
      propertyTrigger: trigger,
    },
  ]).get("group");
  assert.deepEqual(merged?.propertyTrigger, trigger);
  assert.deepEqual(merged?.triggers, ["page.updated", "property.changed"]);
});
