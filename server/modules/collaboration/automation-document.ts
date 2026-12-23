import type { AutomationContent, AutomationContentBlock } from "../../../packages/contracts/base-automation-data.js";
import * as Y from "yjs";
import { childMap, collectionNode, collectionStatusOptions, collectionStore, parseCollection, rankOrder, uuid, type CollectionData } from "../../../packages/content/collection-data.js";
import { maxSnapshotBytes } from "../../../packages/contracts/collaboration.js";
import { pagePropertiesRoot, validPageProperty, type PageProperty } from "../../../packages/contracts/page-properties.js";

const pageContainers = new Set([
  "heading", "paragraph", "blockquote", "codeBlock", "bulletList", "orderedList",
  "listItem", "taskList", "taskItem", "table", "tableRow", "tableCell", "tableHeader",
  "pageCallout", "pageColumns", "pageColumn",
]);
const inlineContainers = new Set(["heading", "paragraph", "codeBlock"]);
const pageTextLimit = 4000;

type XmlNode = Y.XmlElement | Y.XmlText | Y.XmlHook;
function walkVisibleBody(
  fragment: Y.XmlFragment,
  seeText: (text: string) => void,
  seeCollection: (node: Y.XmlElement) => void,
) {
  let count = 0;
  function walk(node: XmlNode, depth: number) {
    if (++count > 10_000 || depth > 24) throw Error("Document traversal limit exceeded");
    if (node instanceof Y.XmlText) {
      for (const { insert } of node.toDelta()) if (typeof insert === "string") seeText(insert);
    } else if (node instanceof Y.XmlElement) {
      if (node.nodeName === collectionNode) seeCollection(node);
      if (pageContainers.has(node.nodeName)) {
        node.toArray().forEach((child, index) => {
          if (index && !inlineContainers.has(node.nodeName)) seeText(" ");
          walk(child, depth + 1);
        });
      } else {
        // Atomic references, embeds and folds are never traversed.
        seeText(" ");
      }
    }
  }
  fragment.toArray().forEach((child, index) => {
    if (index) seeText(" ");
    walk(child, 1);
  });
}

function readDocument<T>(snapshot: Buffer | null, read: (doc: Y.Doc) => T) {
  if (!snapshot?.byteLength || snapshot.byteLength > maxSnapshotBytes) return null;
  const doc = new Y.Doc();
  try {
    Y.applyUpdate(doc, snapshot);
    if (doc.store.pendingStructs || doc.store.pendingDs || doc.getSubdocs().size) return null;
    return read(doc);
  } catch {
    return null;
  } finally {
    doc.destroy();
  }
}

const formattingMarks = new Set(["bold", "italic", "strike", "code", "underline"]);

function blockAttributes(node: Y.XmlElement): AutomationContentBlock["attrs"] {
  const smallInteger = (value: unknown, min: number, max: number): value is number =>
    typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
  const attrs: NonNullable<AutomationContentBlock["attrs"]> = {};
  if (node.nodeName === "heading") {
    const level = node.getAttribute("level");
    if (smallInteger(level, 1, 6)) attrs.level = level;
  } else if (node.nodeName === "orderedList") {
    const start = node.getAttribute("start");
    if (smallInteger(start, 0, Number.MAX_SAFE_INTEGER)) attrs.start = start;
  } else if (node.nodeName === "taskItem") {
    const checked = node.getAttribute("checked");
    if (typeof checked === "boolean") attrs.checked = checked;
  } else if (node.nodeName === "pageCallout") {
    const tone = node.getAttribute("tone");
    if (tone === "info" || tone === "idea" || tone === "warning") attrs.tone = tone;
  } else if (node.nodeName === "tableCell" || node.nodeName === "tableHeader") {
    for (const name of ["colspan", "rowspan"]) {
      const value = node.getAttribute(name);
      if (smallInteger(value, 1, 100)) attrs[name] = value;
    }
    const align = node.getAttribute("align");
    if (align === "left" || align === "center" || align === "right" || align === "justify") attrs.align = align;
  }
  return Object.keys(attrs).length ? attrs : undefined;
}

function blockText(blocks: AutomationContentBlock[], separator = "\n"): string {
  return blocks.map(({ text, type, blocks, attrs }) => {
    if (type === "hardBreak") return "\n";
    if (type === "pageImage") return typeof attrs?.alt === "string" ? attrs.alt : "";
    if (text !== undefined) return text;
    const delimiter = inlineContainers.has(type) ? "" : type === "tableRow" ? "\t" : "\n";
    return blocks ? blockText(blocks, delimiter) : "";
  }).join(separator);
}

/** Export only document-owned, visible content. No Yjs metadata, link targets or embed sources. */
export function automationContent(snapshot: Buffer | null): AutomationContent | null {
  // An empty accessible document clears the downstream copy. Invalid or
  // inaccessible data is omitted instead of being interpreted as deletion.
  if (snapshot === null) return { text: "", blocks: [] };
  return readDocument(snapshot, doc => {
    let count = 0;
    function project(node: XmlNode, depth: number): AutomationContentBlock[] {
      if (++count > 10_000 || depth > 24) throw Error("Document traversal limit exceeded");
      if (node instanceof Y.XmlText) {
        const parts: AutomationContentBlock[] = [];
        for (const delta of node.toDelta()) {
          if (typeof delta.insert !== "string" || !delta.insert) continue;
          const marks = [...new Set(Object.keys(delta.attributes ?? {})
            .map(key => key.replace(/--[a-zA-Z0-9+/=]{8}$/, ""))
            .filter(mark => formattingMarks.has(mark)))].sort();
          parts.push({ type: "text", text: delta.insert, ...(marks.length ? { marks } : {}) });
        }
        return parts;
      }
      if (!(node instanceof Y.XmlElement)) return [];
      const type = node.nodeName;
      if (type === "hardBreak" || type === "horizontalRule") return [{ type }];
      if (type === "pageImage") {
        const alt = node.getAttribute("alt");
        return [{ type, ...(typeof alt === "string" ? { attrs: { alt } } : {}) }];
      }
      if (!pageContainers.has(type) && type !== "pageFold") return [];
      const attrs = blockAttributes(node);
      const blocks = node.toArray().flatMap(child => project(child, depth + 1));
      return [{ type, ...(attrs ? { attrs } : {}), ...(blocks.length ? { blocks } : {}) }];
    }
    const blocks = doc.getXmlFragment("default").toArray().flatMap(node => project(node, 1));
    return { text: blockText(blocks), blocks };
  });
}

export function automationDocument(snapshot: Buffer | null, protectedRows: Record<string, string>) {
  const collections = new Map<string, CollectionData>();
  const keys = new Map<string, string>();
  const properties = new Map<string, PageProperty>();
  return readDocument(snapshot, doc => {
    let text = "";
    const attached = new Map<string, string | null>();
    walkVisibleBody(doc.getXmlFragment("default"), part => {
      if (text.length < pageTextLimit + 1) text += part.slice(0, pageTextLimit + 1 - text.length);
    }, node => {
      const key = node.getAttribute("id");
      if (typeof key !== "string" || !uuid.test(key)) return;
      const canonical = key.toLowerCase();
      attached.set(canonical, attached.has(canonical) ? null : key);
    });
    for (const [canonical, key] of attached) {
      if (!key) continue;
      const store = collectionStore(doc).get(key);
      const storedRows = childMap(store, "rows");
      const fields = childMap(store, "fields");
      if (!store || !storedRows || !fields) continue;
      const rowCounts = new Map<string, number>();
      for (const id of storedRows.keys()) {
        const canonicalId = id.toLowerCase();
        rowCounts.set(canonicalId, (rowCounts.get(canonicalId) ?? 0) + 1);
      }
      const rows = [...storedRows].flatMap(([id, row]) => {
        const canonicalId = id.toLowerCase();
        if (!(row instanceof Y.Map) || rowCounts.get(canonicalId) !== 1 ||
          row.has("trashed") || row.has("pageId") || row.has("protectedRoomId") ||
          Object.hasOwn(protectedRows, canonical + "/" + canonicalId)) return [];
        const { name, status, stage, rank, period, location, ...cells } = row.toJSON();
        return [{ id, name, status, stage, rank, period, location, cells }];
      });
      const data = parseCollection({
        title: store.get("title"),
        statusOptions: collectionStatusOptions(store),
        fields: [...fields].map(([id, field]) => ({ ...field.toJSON(), id })),
        rows,
      });
      if (!data) continue;
      keys.set(canonical, key);
      collections.set(canonical, { ...data, fields: data.fields.sort(rankOrder), rows: data.rows.sort(rankOrder) });
    }
    for (const [key, value] of doc.getMap(pagePropertiesRoot)) {
      if (!uuid.test(key) || !(value instanceof Y.Map)) continue;
      const property: unknown = value.toJSON();
      if (validPageProperty(property)) properties.set(key, property);
    }
    return {
      collections, keys, properties,
      text: text.replace(/\s+/gu, " ").slice(0, pageTextLimit).replace(/[\uD800-\uDBFF]$/u, "").trim(),
    };
  }) ?? { collections: new Map(), keys: new Map(), properties: new Map(), text: "" };
}
