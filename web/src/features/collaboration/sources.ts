import * as Y from "yjs";
import type { FeatureContext } from "../../feature-contract";
import { service, type Detail, type Room } from "./model";

// Share a read only for requests made in the same mount pass. Never cache author or text between sessions.
export function sourceResolver(
  context: FeatureContext,
  allowed: Room[],
  live?: { id: string; messages: Detail["messages"] },
) {
  const current = new Map(live?.messages.map((m) => [m.id, m]));
  const reads = new Map<string, Promise<Detail>>();
  return async (roomId: string, messageId: string, signal: AbortSignal) => {
    if (
      signal.aborted ||
      !allowed.some((r) => r.id === roomId && r.kind === "channel")
    )
      return null;
    let item = current.get(messageId);
    if (roomId !== live?.id) {
      let read = reads.get(roomId);
      if (!read) {
        read = service(context).get<Detail>("/rooms/" + roomId);
        reads.set(roomId, read);
        const clear = () => reads.delete(roomId);
        read.then(clear, clear);
      }
      item = (await read).messages.find((m) => m.id === messageId);
    }
    if (signal.aborted || !item || item.removed) return null;
    const author =
      item.assistantLabel ??
      context.members.find((m) => m.id === item.authorId)?.displayName ??
      "Membro";
    const time = new Date(item.createdAt).toLocaleString("pt-BR", {
      dateStyle: "short",
      timeStyle: "short",
    });
    return {author,time,text:item.text};
  };
}

type RecordEntry = { ids: string[]; fingerprint: string };
const records = new Map<string, RecordEntry>();
const identity = (n: Y.XmlElement | Y.XmlText | Y.XmlHook) =>
  n._item?.id.client + "/" + n._item?.id.clock;
export function markBatch(doc: Y.Doc, from: number) {
  const nodes = doc.getXmlFragment("default").toArray().slice(from);
  return {
    ids: nodes.map(identity),
    fingerprint: JSON.stringify(nodes.map((n) => n.toString())),
  };
}
export function rememberBatch(scope: string, batch: RecordEntry) {
  if (records.size >= 32) records.delete(records.keys().next().value!);
  records.set(scope, batch);
}
export function canUndoBatch(scope: string) {
  return records.has(scope);
}
export function undoBatch(scope: string, doc: Y.Doc) {
  const batch = records.get(scope);
  if (!batch) return false;
  const root = doc.getXmlFragment("default");
  const nodes = root.toArray();
  const indices = batch.ids.map((id) =>
    nodes.findIndex((n) => identity(n) === id),
  );
  if (
    indices.includes(-1) ||
    JSON.stringify(indices.map((i) => nodes[i].toString())) !==
      batch.fingerprint
  )
    return false;
  doc.transact(() => {
    for (const i of indices.sort((a, b) => b - a)) root.delete(i, 1);
  });
  records.delete(scope);
  return true;
}
export const batchScope = (c: FeatureContext, page: string) =>
  [c.organizationId, c.bootstrap.membership.id, page].join("/");
