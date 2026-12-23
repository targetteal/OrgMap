import * as Y from "yjs";
import { styleRoot, validStyle } from "../contracts/page-studio.js";
import { readPagePng } from "../contracts/page-image.js";
import {
  collectionStore,
  readCollection,
  statusChoices,
  statusValue,
  type Status,
} from "./collection-data.js";

export type SiteSettings = {
  theme: "light" | "dark" | "paper";
  font: "sans" | "serif" | "mono";
  wide: boolean;
  index: boolean;
  template: boolean;
  embed: boolean;
};
export const defaultSiteSettings: SiteSettings = {
  theme: "light",
  font: "sans",
  wide: false,
  index: false,
  template: false,
  embed: false,
};
export function validSiteSettings(v: unknown): v is SiteSettings {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const s = v as SiteSettings;
  return (
    Object.keys(s).length === 6 &&
    ["light", "dark", "paper"].includes(s.theme) &&
    ["sans", "serif", "mono"].includes(s.font) &&
    [s.wide, s.index, s.template, s.embed].every((x) => typeof x === "boolean")
  );
}
export type BaseBlock =
  | { kind: "text"; style: string; text: string }
  | { kind: "table"; title: string; rows: string[][]; phases?: Status[] }
  | {
      kind: "image";
      src: string;
      alt: string;
      caption: string;
      width: number;
      align: string;
    };
export type BaseSnapshot = {
  title: string;
  blocks: BaseBlock[];
  omitted: number;
  icon: string;
  cover: string;
};
export type SiteNavigation = {
  title: string;
  token: string;
  parent: boolean;
}[];
export type SiteTreePreview = {
  revision: string;
  items: {
    title: string;
    depth: number;
    status: "private" | "independent" | "included";
  }[];
};
export type BaseSite = {
  inherited?: boolean;

  version: number;
  token: string | null;
  snapshot: BaseSnapshot;
  settings: SiteSettings;
};

// The published document never contains the live CRDT, private object identifiers,
// review threads, attachment handles, linked pages, executable HTML or prompts.
export function baseSnapshot(doc: Y.Doc, title: string): BaseSnapshot {
  const appearance = doc.getMap(styleRoot);
  const style = (key: string) => {
    const value = appearance.get(key);
    return typeof value === "string" && validStyle(key, value) ? value : "";
  };
  const result: BaseSnapshot = {
    title,
    blocks: [],
    omitted: 0,
    icon: style("icon"),
    cover: style("cover"),
  };
  if (style("format") === "html") return { ...result, omitted: 1 };
  function visit(node: Y.XmlElement, parent = "") {
    const tag = node.nodeName;
    const attrs = node.getAttributes();
    if (tag === "pageImage") {
      // A rectangular mask still carries the hidden pixels in its source.
      const visible = attrs.crop ? attrs.cropPng : attrs.src;
      if (!readPagePng(visible)) {
        result.omitted++;
        return;
      }
      result.blocks.push({
        kind: "image",
        src: String(visible),
        alt: String(attrs.alt ?? ""),
        caption: String(attrs.caption ?? ""),
        width: Math.min(100, Math.max(10, Number(attrs.widthPct) || 100)),
        align: ["left", "right"].includes(String(attrs.align))
          ? String(attrs.align)
          : "center",
      });
    } else if (tag === "knowledgeCollection") {
      const base = readCollection(collectionStore(doc).get(String(attrs.id)));
      if (!base) {
        result.omitted++;
        return;
      }
      const choices = statusChoices(base.statusOptions);
      const rows = [["Nome", "Status"]];
      const phases: Status[] = [];
      for (const row of base.rows) {
        if (row.protectedRoomId) {
          result.omitted++;
          continue;
        }
        phases.push(row.status);
        rows.push([
          row.name,
          choices.find((o) => o.id === statusValue(row, base.statusOptions))
            ?.label ?? "",
        ]);
      }
      result.blocks.push({ kind: "table", title: base.title, rows, phases });
    } else if (tag === "table") {
      const rows: string[][] = [];
      for (const row of node.toArray()) {
        if (!(row instanceof Y.XmlElement) || row.nodeName !== "tableRow")
          continue;
        const cells: string[] = [];
        for (const cell of row.toArray())
          if (cell instanceof Y.XmlElement)
            cells.push(
              cell
                .toArray()
                .filter(
                  (n): n is Y.XmlElement =>
                    n instanceof Y.XmlElement && n.nodeName === "paragraph",
                )
                .map(literal)
                .join("\n"),
            );
        rows.push(cells);
      }
      result.blocks.push({ kind: "table", title: "", rows });
    } else if (
      ["heading", "paragraph", "codeBlock", "horizontalRule"].includes(tag)
    ) {
      const text = literal(node);
      const format =
        tag === "heading"
          ? "h" + Math.min(6, Math.max(2, Number(attrs.level) + 1 || 2))
          : tag === "codeBlock"
            ? "pre"
            : tag === "horizontalRule"
              ? "hr"
              : parent === "blockquote"
                ? "blockquote"
                : "p";
      if (text || format === "hr")
        result.blocks.push({
          kind: "text",
          style: format,
          text:
            (parent === "listItem" ? "• " : parent === "taskItem" ? "☐ " : "") +
            text,
        });
    } else if (
      [
        "bulletList",
        "orderedList",
        "listItem",
        "taskList",
        "taskItem",
        "blockquote",
        "pageColumns",
        "pageColumn",
        "pageCallout",
      ].includes(tag)
    ) {
      for (const child of node.toArray())
        if (child instanceof Y.XmlElement) visit(child, tag);
    } else result.omitted++;
  }
  function literal(node: Y.XmlElement) {
    return node
      .toArray()
      .map((child) => {
        if (child instanceof Y.XmlText)
          return child
            .toDelta()
            .map((run: { insert: unknown }) =>
              typeof run.insert === "string" ? run.insert : "",
            )
            .join("");
        if (child instanceof Y.XmlElement && child.nodeName === "hardBreak")
          return "\n";
        result.omitted++;
        return "";
      })
      .join("");
  }
  for (const node of doc.getXmlFragment("default").toArray())
    if (node instanceof Y.XmlElement) visit(node);
  return result;
}
const esc = (s: string) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
export function renderBaseSite(
  snapshot: BaseSnapshot,
  settings: SiteSettings,
  token: string,
  navigation: SiteNavigation = [],
): string {
  if (!validSiteSettings(settings))
    throw Error("Configuração de site inválida");
  const { title, blocks, icon, cover } = snapshot;
  const font =
    settings.font === "serif"
      ? "Georgia,serif"
      : settings.font === "mono"
        ? "ui-monospace,monospace"
        : "system-ui,sans-serif";
  const [bg, fg] =
    settings.theme === "dark"
      ? ["#191b1d", "#efefee"]
      : settings.theme === "paper"
        ? ["#faf6ec", "#39342b"]
        : ["white", "#202528"];
  const html = blocks
    .map((b) => {
      if (b.kind === "image") {
        if (!readPagePng(b.src)) return "";
        const margin =
          b.align === "left"
            ? "0 auto 0 0"
            : b.align === "right"
              ? "0 0 0 auto"
              : "auto";
        return (
          '<figure style="margin:' +
          margin +
          ";width:" +
          Math.min(100, Math.max(10, +b.width)) +
          '%"><img src="' +
          esc(b.src) +
          '" alt="' +
          esc(b.alt) +
          '"><figcaption>' +
          esc(b.caption) +
          "</figcaption></figure>"
        );
      }
      if (b.kind === "table")
        return (
          (b.title ? "<h2>" + esc(b.title) + "</h2>" : "") +
          '<div class="grid"><table>' +
          b.rows
            .map(
              (r, i) =>
                "<tr>" +
                r
                  .map((c) =>
                    i ? "<td>" + esc(c) + "</td>" : "<th>" + esc(c) + "</th>",
                  )
                  .join("") +
                "</tr>",
            )
            .join("") +
          "</table></div>"
        );
      const tag = /^(p|h[2-6]|pre|blockquote|hr)$/.test(b.style)
        ? b.style
        : "p";
      return tag === "hr"
        ? "<hr>"
        : "<" + tag + ">" + esc(b.text) + "</" + tag + ">";
    })
    .join("");
  const links = navigation.filter((n) => /^[A-Za-z0-9_-]{43}$/.test(n.token));
  const link = (n: SiteNavigation[number]) =>
    '<a href="/public/bases/' +
    n.token +
    '"><span aria-hidden="true">' +
    (n.parent ? "←" : "↳") +
    "</span>" +
    esc(n.title) +
    "</a>";
  const back = links
    .filter((n) => n.parent)
    .map(link)
    .join("");
  const children = links
    .filter((n) => !n.parent)
    .map(link)
    .join("");
  const banner =
    cover && validStyle("cover", cover)
      ? cover.startsWith("data:")
        ? '<img class="cover" alt="" src="' + esc(cover) + '">'
        : '<div class="cover ' + esc(cover) + '"></div>'
      : "";
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="${settings.index ? "index,follow" : "noindex,nofollow"}"><meta name="referrer" content="no-referrer"><title>${esc(title)}</title><style>
 *{box-sizing:border-box}body{margin:0;background:${bg};color:${fg};font:17px/1.64 ${font};overflow-wrap:anywhere}main{max-width:${settings.wide ? 1140 : 788}px;margin:auto;padding:clamp(22px,5vw,56px) 6% 12vh;box-sizing:content-box}h1,h2,h3,h4,h5,h6{letter-spacing:-.035em;line-height:1.18;margin:1.35em 0 .45em}h1{margin:.15em 0 .8em;font-size:clamp(32px,5vw,52px)}p,pre,blockquote,td{white-space:pre-wrap}pre,blockquote{padding:1em;margin:1em 0;background:color-mix(in srgb,currentColor 6%,transparent);border-radius:8px}figure{padding:1em 0}img{display:block;width:100%;height:auto}figcaption{font-size:.85em;opacity:.75;margin-top:6px}.cover{height:clamp(96px,24vh,300px);object-fit:cover;background:#397c88}.mata{background:#466957}.noite{background:#233453}.sol{background:#ebb668}.icon{font-size:48px}.grid{overflow:auto}table{width:100%;border-collapse:collapse;font-size:.9em}td,th{text-align:left;min-width:120px;padding:8px;border-bottom:1px solid color-mix(in srgb,currentColor 15%,transparent)}th{opacity:.75;font-size:.9em}a{float:right;font:500 14px system-ui;color:inherit;text-decoration:none;border:1px solid currentColor;border-radius:7px;padding:7px 12px;margin:0 0 12px 12px}nav{font-size:15px;line-height:1.45}nav a{float:none;display:flex;gap:.65em;align-items:baseline;border:none;padding:7px;margin:0;text-decoration:underline;text-underline-offset:3px;text-decoration-color:color-mix(in srgb,currentColor 25%,transparent)}nav a:hover{background:color-mix(in srgb,currentColor 6%,transparent)}nav span{opacity:.6}nav.pages{margin-top:2em;padding-top:1em;border-top:1px solid color-mix(in srgb,currentColor 14%,transparent)}nav strong{font-size:13px;opacity:.7;padding:7px}nav.back{margin:0 0 1.5em -7px}</style></head><body>${banner}<main>${settings.template && token ? '<a target="_blank" rel="noopener noreferrer" href="/knowledge#base-template-' + encodeURIComponent(token) + '">Duplicar como modelo</a>' : ""}${back ? '<nav class="back" aria-label="Página superior">' + back + "</nav>" : ""}${icon ? '<div class="icon">' + esc(icon) + "</div>" : ""}<h1>${esc(title)}</h1>${html}${children ? '<nav class="pages" aria-label="Subpáginas"><strong>Subpáginas</strong>' + children + "</nav>" : ""}</main></body></html>`;
}
