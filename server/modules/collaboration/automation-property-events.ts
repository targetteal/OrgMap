import type { AutomationScope } from "../../../packages/contracts/base-automation-data.js";
import type { Ctx } from "../../src/runtime.js";
import { isComputedAutomationProperty } from "./automation-dependencies.js";
import type { AutomationButtonEvent, AutomationEvent, RecordAddress } from "./automation-events.js";
import { createAutomationReader } from "./automation-projection.js";
import {
  matchesAutomationPropertyConditions, matchesAutomationPropertyTrigger, type AutomationPropertyRules,
} from "./automation-properties.js";

export type AutomationChange =
  | { before: Buffer | null; after: Buffer; record?: RecordAddress }
  | { title: { before: string; after: string } };

export type AutomationPropertyEvent = { event: "property.changed" } & (RecordAddress | Record<never, never>);

type Rule = {
  scope: AutomationScope;
  target_id: string | null;
  property_trigger: AutomationPropertyRules["propertyTrigger"];
  property_conditions: AutomationPropertyRules["propertyConditions"];
};

export function automationPropertyState(
  ctx: Ctx,
  pageId: string,
  change: AutomationChange,
  rules: Rule[],
  external?: { pageId: string; protectedRows: Record<string, string> },
) {
  const fields = [...new Set(rules.flatMap(rule => [
    ...rule.property_conditions.map(condition => condition.propertyId),
    ...(rule.property_trigger ? [rule.property_trigger.propertyId] : []),
  ]))];
  if (!fields.length) return;
  const isTitle = "title" in change;
  const isRecordPage = !isTitle && !!change.record;
  const reader = (version: "before" | "after") => createAutomationReader(ctx, pageId,
    isTitle ? { title: change.title[version] } : isRecordPage || external ? undefined : { snapshot: change[version] },
    !isTitle && external ? { ...external, snapshot: change[version] } : undefined,
  );
  let before: ReturnType<typeof reader> | undefined;
  let after: ReturnType<typeof reader> | undefined;
  const cache = new Map<string, ReturnType<NonNullable<Awaited<ReturnType<typeof reader>>>["project"]>>();
  function project(version: "before" | "after", rule: Rule, recordId?: string) {
    const scope = rule.scope;
    const databaseId = scope === "database" ? rule.target_id ?? undefined : undefined;
    const key = [version, scope, databaseId, recordId].join("/");
    let result = cache.get(key);
    if (!result) {
      const source = version === "before" ? (before ??= reader("before")) : (after ??= reader("after"));
      result = source.then(snapshot => snapshot?.project({ scope, databaseId, recordId }, fields) ?? null);
      cache.set(key, result);
    }
    return result;
  }

  async function matchConditions(rule: Rule, event: AutomationEvent | AutomationButtonEvent) {
    const recordId = "recordId" in event ? event.recordId : undefined;
    const state = await project(event.event === "record.deleted" ? "before" : "after", rule, recordId);
    return !!state && matchesAutomationPropertyConditions(rule.property_conditions, state);
  }

  async function matchChanges(rule: Rule, events: AutomationEvent[]): Promise<AutomationPropertyEvent[]> {
    const trigger = rule.property_trigger;
    if (!trigger || isRecordPage) return [];
    const match = async (recordId?: string) => {
      const previous = await project("before", rule, recordId);
      const current = await project("after", rule, recordId);
      return !!previous && !!current && matchesAutomationPropertyTrigger(trigger, previous, current) &&
        matchesAutomationPropertyConditions(rule.property_conditions, current);
    };
    if (rule.scope === "page") return await match() ? [{ event: "property.changed" }] : [];
    if (isTitle || rule.scope !== "database" || !rule.target_id) return [];
    const databaseId = rule.target_id;
    let candidates: string[];
    if (isComputedAutomationProperty(trigger.kind)) {
      // Either page can affect these records. Both projections resolve the
      // changed source in the appropriate version and share the current target.
      const previous = await project("before", rule);
      const current = await project("after", rule);
      const previousIds = new Set(previous?.records.map(record => record.id));
      candidates = current?.records.filter(record => previousIds.has(record.id)).map(record => record.id) ?? [];
    } else {
      if (external) return [];
      candidates = events.flatMap(event => event.event === "record.updated" &&
        !event.nested && event.databaseId === databaseId ? [event.recordId] : []);
    }
    const result: AutomationPropertyEvent[] = [];
    for (const recordId of candidates)
      if (await match(recordId)) result.push({ event: "property.changed", databaseId, recordId, nested: false });
    return result;
  }

  return { matchConditions, matchChanges };
}
