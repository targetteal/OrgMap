import {
  collectionStore,
  readCollection,
  collectionNode,
  type Status,
} from "./collection-data.js";
import * as Y from "yjs";

export type PageHeading = { anchor: string; title: string };
export const pageHeadingAnchor = /^[a-f0-9]{4,64}$/;

export function headingAnchor(node: Y.XmlElement) {
  const relative = Y.createRelativePositionFromTypeIndex(node, 0);
  return Array.from(Y.encodeRelativePosition(relative), b =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

export type PagePreview = {
  headings?: PageHeading[];
  state: "loading" | "ready" | "unavailable";
  text?: string;
  messageReferences?: number;
  tasks?: { done: number; total: number };
  taskRows?: { name: string; complete: boolean }[];
  collection?: { count: number; entries: { name: string; status: Status }[] };
};
export function summarizePage(snapshot: Uint8Array | null): PagePreview {
  const doc = new Y.Doc();
  try {
    if (snapshot) Y.applyUpdate(doc, snapshot);
    return summarizeDocument(doc);
  } finally {
    doc.destroy();
  }
}

export function summarizeDocument(doc: Y.Doc): PagePreview {
  const headings: PageHeading[] = [];
  let messageReferences = 0;
  let total = 0,
    done = 0;
  const taskRows: NonNullable<PagePreview["taskRows"]> = [];
  function text(
    node: Y.XmlFragment | Y.XmlElement | Y.XmlText | Y.XmlHook,
  ): string {
    if (node instanceof Y.XmlHook) return "";
    if (node instanceof Y.XmlText)
      return node
        .toDelta()
        .map((part: { insert: unknown }) =>
          typeof part.insert === "string" ? part.insert : "",
        )
        .join("");
    // References may point to restricted conversations. Never materialize
    // their labels, source IDs or contents in the page preview.
    if (node instanceof Y.XmlElement && node.nodeName === "roomReference") {
      if (node.getAttribute("messageId") && node.getAttribute("roomId"))
        messageReferences++;
      return "";
    }
    const children = node.toArray();
    let task: { name: string; complete: boolean } | undefined;
    if (node instanceof Y.XmlElement && node.nodeName === "taskItem") {
      total++;
      const checked: unknown = node.getAttribute("checked");
      const complete = checked === true || checked === "true";
      if (complete) done++;
      if (taskRows.length < 3) {
        task = { name: "", complete };
        taskRows.push(task);
      }
    }
    const parts = children.map((child) => text(child));
    if (node instanceof Y.XmlElement && node.nodeName === "heading" && headings.length < 80) {
      const title = parts.join("").trim().slice(0, 160);
      if (title) headings.push({ anchor: headingAnchor(node), title });
    }
    if (task) {
      const i = children.findIndex(
        (child) =>
          child instanceof Y.XmlElement && child.nodeName === "paragraph",
      );
      task.name = parts[i]?.trim().slice(0, 240) || "Sem título";
    }
    return parts.join(
      node instanceof Y.XmlElement &&
        ["paragraph", "heading"].includes(node.nodeName)
        ? ""
        : "\n",
    );
  }
  const fragment = doc.getXmlFragment("default");
  const node = fragment
    .toArray()
    .find((n) => n instanceof Y.XmlElement && n.nodeName === collectionNode);
  const id = node instanceof Y.XmlElement ? node.getAttribute("id") : undefined;
  const collection =
    typeof id === "string"
      ? readCollection(collectionStore(doc).get(id))
      : null;
  const excerpt = text(fragment)
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, 700);
  const first = fragment
    .toArray()
    .find(
      (child) =>
        child instanceof Y.XmlElement &&
        (child.nodeName !== "paragraph" || child.length),
    );
  return {
    state: "ready",
    ...(first instanceof Y.XmlElement &&
    first.nodeName === "taskList" &&
    taskRows.length
      ? { taskRows }
      : {}),
    text: excerpt,
    ...(headings.length ? { headings } : {}),
    ...(messageReferences ? { messageReferences } : {}),
    ...(total ? { tasks: { done, total } } : {}),
    ...(!excerpt && collection
      ? {
          collection: {
            count: collection.rows.length,
            entries: collection.rows
              .slice(0, 3)
              .map(({ name, status }) => ({ name, status })),
          },
        }
      : {}),
  };
}

export type PreviewItem = {
  id: string;
  revision: string;
  preview?: PagePreview;
};
export type PreviewResult = { items: PreviewItem[]; deferred: string[] };
export const previewBatchSize = 24;
