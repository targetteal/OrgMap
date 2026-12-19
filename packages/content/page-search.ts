import * as Y from "yjs";
import { maxSnapshotBytes } from "../contracts/collaboration.js";
import {
  collectionNode,
  collectionStore,
  readCollection,
  uuid,
  type CollectionData,
  type Row,
} from "./collection-data.js";

type XmlNode = Y.XmlElement | Y.XmlText | Y.XmlHook;
const excerptLimit = 200;
const contentLimit = maxSnapshotBytes;
const containers = new Set([
  "heading",
  "paragraph",
  "blockquote",
  "codeBlock",
  "bulletList",
  "orderedList",
  "listItem",
  "taskList",
  "taskItem",
  "table",
  "tableRow",
  "tableCell",
  "tableHeader",
  "pageCallout",
  "pageFold",
]);
const inlineText = new Set(["heading", "paragraph", "codeBlock"]);
const identifier = /[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}/gi;
const fold = (value: string) =>
  value.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("pt-BR");
const clean = (value: string) =>
  value.replace(identifier, " ").replace(/\s+/gu, " ").trim();
const textFieldIds = (data: CollectionData) =>
  data.fields.filter(({ spec }) => !spec).map(({ id }) => id);
const rowText = (row: Row, fieldIds: string[]) =>
  [row.name, ...fieldIds.map((id) => row.cells[id] ?? "")].join(" ");

function searchTerms(query: string) {
  if (query.length > 320) return undefined;
  const terms = [...new Set(fold(query).trim().split(/\s+/u).filter(Boolean))];
  return terms.length ? terms : undefined;
}

export function matchingRow(
  data: CollectionData,
  query: string,
  includeTitle = false,
): string | undefined {
  const terms = searchTerms(query);
  if (!terms) return;
  const fields = textFieldIds(data);
  const title = includeTitle ? fold(clean(data.title)) : "";
  const required = terms.filter((t) => !title.includes(t));
  if (!required.length) return;
  return data.rows.find((row) => {
    const contents = fold(clean(rowText(row, fields)));
    return required.every((term) => contents.includes(term));
  })?.id;
}

function visibleText(doc: Y.Doc) {
  const parts: string[] = [];
  const store = collectionStore(doc);
  const seen = new Set<string>();
  let length = 0;
  let nodes = 0;
  function add(value: string) {
    if (!value) return;
    length += value.length;
    if (length > contentLimit) throw new Error("Page text limit exceeded");
    parts.push(value);
  }
  function collection(id: string) {
    if (seen.has(id) || !uuid.test(id)) return;
    seen.add(id);
    const data = readCollection(store.get(id));
    if (!data) return;
    add(data.title);
    for (const { label } of data.fields) {
      add(" ");
      add(label);
    }
    const fields = textFieldIds(data);
    for (const row of data.rows) {
      add(" ");
      add(rowText(row, fields));
    }
  }
  function walk(node: XmlNode, depth: number) {
    if (++nodes > 10_000 || depth > 24)
      throw new Error("Page structure limit exceeded");
    if (node instanceof Y.XmlText) {
      for (const { insert } of node.toDelta())
        if (typeof insert === "string") add(insert);
      return;
    }
    if (!(node instanceof Y.XmlElement)) return;
    if (node.nodeName === collectionNode) {
      const id = node.getAttribute("id");
      if (typeof id === "string") collection(id);
    } else if (containers.has(node.nodeName)) {
      const children = node.toArray();
      children.forEach((child, index) => {
        if (index && !inlineText.has(node.nodeName)) add(" ");
        walk(child, depth + 1);
      });
    } else if (
      ["hardBreak", "orgMention", "roomReference"].includes(node.nodeName)
    ) {
      add(" ");
    }
  }
  doc
    .getXmlFragment("default")
    .toArray()
    .forEach((child, index) => {
      if (index) add(" ");
      walk(child, 1);
    });
  return clean(parts.join(""));
}

function matchingRange(text: string, terms: string[]) {
  const positions = terms.map((term) => text.indexOf(term));
  if (positions.includes(-1)) return undefined;
  const first = Math.min(...positions);
  const fallback = {
    start: first,
    end: first + terms[positions.indexOf(first)].length,
  };
  const limit = excerptLimit - 2;
  for (;;) {
    const start = Math.min(...positions);
    const end = Math.max(
      ...positions.map((position, i) => position + terms[i].length),
    );
    if (end - start <= limit) return { start, end };
    const i = positions.indexOf(start);
    // A match before this point cannot share a snippet with the current latest term.
    positions[i] = text.indexOf(terms[i], end - limit);
    if (positions[i] < 0) return fallback;
  }
}

function originalRange(text: string, range: { start: number; end: number }) {
  let offset = 0;
  let start = 0;
  for (const match of text.matchAll(/[\x00-\x7f]+|[^\x00-\x7f]\p{M}*/gu)) {
    const piece = match[0];
    const index = match.index;
    const ascii = piece.charCodeAt(0) <= 127;
    const length = ascii ? piece.length : fold(piece).length;
    if (range.start >= offset && range.start < offset + length)
      start = ascii ? index + range.start - offset : index;
    if (range.end > offset && range.end <= offset + length) {
      let end = ascii ? index + range.end - offset : index + piece.length;
      while (/\p{M}/u.test(text[end] ?? "")) end++;
      return { start, end };
    }
    offset += length;
  }
  return { start, end: text.length };
}

function excerpt(text: string, range: { start: number; end: number }) {
  if (text.length <= excerptLimit) return text;
  const limit = excerptLimit - 2;
  const match = originalRange(text, range);
  const padding = Math.max(
    0,
    Math.floor((limit - match.end + match.start) / 2),
  );
  let start = Math.max(0, Math.min(match.start - padding, text.length - limit));
  let end = Math.min(start + limit, text.length);
  if (/[\uDC00-\uDFFF]|\p{M}/u.test(text[start])) start++;
  if (/[\uDC00-\uDFFF]/u.test(text[end] ?? "")) end--;
  return (
    (start ? "…" : "") +
    text.slice(start, end).trim() +
    (end < text.length ? "…" : "")
  );
}

export function searchPage(
  snapshot: Uint8Array | null,
  query: string,
): string | undefined {
  if (!snapshot?.byteLength || snapshot.byteLength > maxSnapshotBytes) return;
  const terms = searchTerms(query);
  if (!terms) return;
  const doc = new Y.Doc();
  try {
    Y.applyUpdate(doc, snapshot);
    if (
      doc.store.pendingStructs ||
      doc.store.pendingDs ||
      doc.getSubdocs().size
    )
      return;
    const text = visibleText(doc);
    const range = matchingRange(fold(text), terms);
    return range ? excerpt(text, range) : undefined;
  } catch {
    return undefined;
  } finally {
    doc.destroy();
  }
}
