import * as Y from "yjs";
import {
  validSiteSettings,
  type BaseBlock,
  type BaseSnapshot,
  type SiteSettings,
} from "../../../../packages/content/base-site";
import {
  collectionLimits,
  collectionNode,
  collectionStore,
  fitsCollectionText,
  writeCollection,
  uuid,
} from "../../../../packages/content/collection-data";
import {
  statuses,
  isStatus,
  validStatusLabel,
  maxStatusOptions,
  type StatusOption,
} from "../../../../packages/contracts/collection-status";
import { validPageImageAttrs } from "../../../../packages/contracts/page-image";
import {
  validStyle,
  styleRoot,
} from "../../../../packages/contracts/page-studio";
import { maxUpdateBytes } from "../../../../packages/contracts/collaboration";
import type { FeatureContext } from "../../feature-contract";
import { encode } from "./model";

type Source = { snapshot: BaseSnapshot; settings: SiteSettings };
type Table = Extract<BaseBlock, { kind: "table" }>;
export const templateRoute = /^#base-template-([A-Za-z0-9_-]{43})$/;
export async function readTemplate(
  token: string,
  signal: AbortSignal,
): Promise<Source> {
  if (!templateRoute.test("#base-template-" + token)) throw Error();
  const res = await fetch("/api/v1/public/bases/" + token, {
    signal,
    credentials: "omit",
    cache: "no-store",
    referrerPolicy: "no-referrer",
    redirect: "error",
  });
  if (!res.ok) throw Error();
  const { data } = await res.json();
  if (
    !validSiteSettings(data?.settings) ||
    !data.settings.template ||
    !data.snapshot
  )
    throw Error();
  return { snapshot: data.snapshot, settings: data.settings };
}

function addBase(doc: Y.Doc, { title, rows, phases }: Table) {
  if (
    !Array.isArray(phases) ||
    phases.length !== rows.length - 1 ||
    phases.length > collectionLimits.rows ||
    title.length > collectionLimits.title ||
    rows[0].length !== 2 ||
    rows[0][0] !== "Nome" ||
    rows[0][1] !== "Status" ||
    collectionStore(doc).size >= collectionLimits.collections
  )
    throw Error();
  const statusOptions: StatusOption[] = [];
  const records = phases.map((status, rank) => {
    const [name, label] = rows[rank + 1];
    if (
      !isStatus(status) ||
      !validStatusLabel(label) ||
      rows[rank + 1].length !== 2 ||
      name.length > collectionLimits.value
    )
      throw Error();
    const row = { id: crypto.randomUUID(), name, status, rank, cells: {} };
    if (statuses.some((o) => o.id === status && o.label === label)) return row;
    let option = statusOptions.find(
      (o) => o.label === label && o.phase === status,
    );
    if (!option) {
      if (statusOptions.length >= maxStatusOptions) throw Error();
      option = {
        id: crypto.randomUUID(),
        phase: status,
        label,
        rank: statusOptions.length,
      };
      statusOptions.push(option);
    }
    return { ...row, stage: option.id };
  });
  const id = crypto.randomUUID();
  writeCollection(doc, id, { title, fields: [], rows: records, statusOptions });
  return id;
}

// Rebuild only the public projection. Never hydrate a submitted Y.Doc or copy IDs.
export function prepareTemplate(source: Source) {
  const { snapshot, settings } = source;
  const { title, blocks, icon, cover } = snapshot;
  if (
    !validSiteSettings(settings) ||
    !settings.template ||
    typeof title !== "string" ||
    !title.trim() ||
    title.includes("\0") ||
    Array.from(title).length > 200 ||
    !Array.isArray(blocks) ||
    !validStyle("icon", icon) ||
    (cover !== "" && !validStyle("cover", cover))
  )
    throw Error();
  const doc = new Y.Doc();
  let count = 0;
  function node(
    tag: string,
    attrs: Record<string, string | number> = {},
    text = "",
  ) {
    if (++count > 10000) throw Error();
    const el = new Y.XmlElement<Record<string, string | number>>(tag);
    for (const [key, value] of Object.entries(attrs))
      el.setAttribute(key, value);
    if (text) {
      if (++count > 10000) throw Error();
      el.insert(0, [new Y.XmlText(text)]);
    }
    return el as Y.XmlElement;
  }
  try {
    const style = doc.getMap(styleRoot);
    if (cover) style.set("cover", cover);
    if (icon) style.set("icon", icon);
    style.set("font", settings.font);
    style.set("width", settings.wide ? "wide" : "normal");
    const root = doc.getXmlFragment("default");
    for (const b of blocks) {
      if (b.kind === "image") {
        const attrs = {
          src: b.src,
          alt: b.alt,
          caption: b.caption,
          widthPct: b.width,
          align: b.align,
          imageId: crypto.randomUUID(),
        };
        if (
          !validPageImageAttrs(attrs) ||
          typeof b.caption !== "string" ||
          typeof b.width !== "number" ||
          typeof b.align !== "string"
        )
          throw Error();
        root.push([node("pageImage", attrs)]);
      } else if (b.kind === "text") {
        if (
          typeof b.style !== "string" ||
          typeof b.text !== "string" ||
          !/^(p|h[2-6]|pre|blockquote|hr)$/.test(b.style)
        )
          throw Error();
        if (b.style === "blockquote") {
          const quote = node("blockquote");
          quote.insert(0, [node("paragraph", {}, b.text)]);
          root.push([quote]);
        } else if (b.style === "hr") root.push([node("horizontalRule")]);
        else if (b.style.startsWith("h"))
          root.push([
            node("heading", { level: Number(b.style[1]) - 1 }, b.text),
          ]);
        else
          root.push([
            node(b.style === "pre" ? "codeBlock" : "paragraph", {}, b.text),
          ]);
      } else if (b.kind === "table") {
        if (
          typeof b.title !== "string" ||
          !Array.isArray(b.rows) ||
          !b.rows.length ||
          b.rows.length > 10000 ||
          !b.rows.every(
            (row) =>
              Array.isArray(row) &&
              row.every((cell) => typeof cell === "string"),
          )
        )
          throw Error();
        if (b.phases !== undefined) {
          root.push([node(collectionNode, { id: addBase(doc, b) })]);
          continue;
        }
        if (b.title) root.push([node("heading", { level: 1 }, b.title)]);
        const table = node("table");
        const cols = Math.max(...b.rows.map((row) => row.length));
        if (!cols || cols * b.rows.length > 5000) throw Error();
        b.rows.forEach((values, index) => {
          const row = node("tableRow");
          for (let i = 0; i < cols; i++) {
            const cell = node(index ? "tableCell" : "tableHeader");
            cell.insert(0, [node("paragraph", {}, values[i] ?? "")]);
            row.insert(i, [cell]);
          }
          table.insert(index, [row]);
        });
        root.push([table]);
      } else throw Error();
    }
    if (!blocks.length) root.push([node("paragraph")]);
    const bytes = Y.encodeStateAsUpdate(doc);
    if (bytes.length > maxUpdateBytes || !fitsCollectionText(doc, 0))
      throw Error();
    return {
      source,
      update: encode(bytes),
      createKey: crypto.randomUUID(),
      updateKey: crypto.randomUUID(),
      roomId: undefined as string | undefined,
    };
  } finally {
    doc.destroy();
  }
}

// SHA-256 of the empty snapshot. A partial copy edited elsewhere must never be overwritten.
const emptyRevision =
  "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
export async function copyTemplate(
  c: FeatureContext,
  plan: ReturnType<typeof prepareTemplate>,
  signal: AbortSignal,
) {
  const rooms = "/organizations/" + c.organizationId + "/collaboration/rooms";
  const options = {
    method: "POST",
    expectedSessionCsrf: c.session.csrfToken,
    signal,
  };
  signal.throwIfAborted();
  if (!plan.roomId) {
    const { data } = await c.api<{ id: string }>(rooms, {
      ...options,
      key: plan.createKey,
      body: {
        kind: "page",
        title: plan.source.snapshot.title,
        personal: true,
        parentId: null,
        circleId: null,
      },
    });
    if (!uuid.test(data.id)) throw Error();
    plan.roomId = data.id;
  }
  signal.throwIfAborted();
  await c.api(rooms + "/" + plan.roomId + "/updates", {
    ...options,
    key: plan.updateKey,
    body: {
      update: plan.update,
      memberId: c.bootstrap.membership.id,
      expectedRevision: emptyRevision,
    },
  });
  return plan.roomId;
}
