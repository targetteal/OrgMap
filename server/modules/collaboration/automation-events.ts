import { isDeepStrictEqual } from "node:util";
import * as Y from "yjs";
import { collectionNode, collectionRoot } from "../../../packages/content/collection-data.js";

export type RecordAddress = { databaseId: string; recordId: string; nested: boolean };

export type AutomationButtonEvent = { event: "button.clicked" } & RecordAddress;

export type AutomationEvent =
  | { event: "page.updated" }
  | ({ event: "record.created" | "record.updated" | "record.deleted" } & RecordAddress);

export function visibleDatabases(snapshot: Buffer | null, includeTrash = false) {
  const databases = new Map<string, Map<string, Record<string, unknown>>>();
  if (!snapshot) return databases;
  const doc = new Y.Doc();
  try {
    Y.applyUpdate(doc, snapshot);
    const collections = doc.getMap(collectionRoot);
    const attached = new Map<string, string | null>();
    for (const node of doc.getXmlFragment("default").createTreeWalker(() => true)) {
      if (!(node instanceof Y.XmlElement) || node.nodeName !== collectionNode) continue;
      const key = node.getAttribute("id");
      if (typeof key !== "string") continue;
      const canonical = key.toLowerCase();
      if (!attached.has(canonical)) attached.set(canonical, key);
      else if (attached.get(canonical) !== key) attached.set(canonical, null);
    }
    for (const [databaseId, key] of attached) {
      if (!key) continue;
      const data = collections.get(key);
      const rows = data instanceof Y.Map && data.get("rows");
      if (!(rows instanceof Y.Map)) continue;
      const canonicalRows = new Map<string, Record<string, unknown>>();
      const seen = new Set<string>();
      for (const [id, row] of rows) {
        const canonical = id.toLowerCase();
        if (seen.has(canonical)) { canonicalRows.delete(canonical); continue; }
        seen.add(canonical);
        if (row instanceof Y.Map && (includeTrash || !row.has("trashed"))) canonicalRows.set(canonical, row.toJSON());
      }
      databases.set(databaseId, canonicalRows);
    }
    return databases;
  } finally {
    doc.destroy();
  }
}

export function hasAutomationDatabase(snapshot: Buffer | null, databaseId: string) {
  return visibleDatabases(snapshot).has(databaseId);
}

// Both snapshots come from the same locked, server-validated document write.
export function automationEvents(before: Buffer | null, after: Buffer, record?: RecordAddress): AutomationEvent[] {
  if (before?.equals(after) || (!before && after.equals(Buffer.from([0, 0])))) return [];
  const previous = visibleDatabases(before);
  const current = visibleDatabases(after);
  const events: AutomationEvent[] = [{ event: "page.updated" }];
  if (record) events.push({ ...record, event: "record.updated" });
  const nested = !!record;
  for (const databaseId of new Set([...previous.keys(), ...current.keys()])) {
    const oldRows = previous.get(databaseId) ?? new Map();
    const newRows = current.get(databaseId) ?? new Map();
    for (const [recordId, record] of oldRows) {
      if (!newRows.has(recordId)) events.push({ event: "record.deleted", databaseId, recordId, nested });
      else if (!isDeepStrictEqual(record, newRows.get(recordId)))
        events.push({ event: "record.updated", databaseId, recordId, nested });
    }
    for (const recordId of newRows.keys()) {
      if (!oldRows.has(recordId)) events.push({ event: "record.created", databaseId, recordId, nested });
    }
  }
  return events;
}
