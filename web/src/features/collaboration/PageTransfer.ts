import { maxPagePngBytes, readPagePng } from "../../../../packages/contracts/page-image";
import type { JSONContent } from "@tiptap/core";
import type { Doc } from "yjs";

export const openTransfer = new WeakMap<Doc, () => void>();
type Span = { text: string; href?: string };
type InlineImage = { src: string; alt: string };
export type Line = { level?: number; bullet?: boolean; spans: Span[]; image?: InlineImage };

function imageLine(src: unknown, alt: string): Line {
  if (!readPagePng(src) || typeof src !== "string") throw Error("PNG incompatível.");
  return { spans: [], image: { src, alt: alt.replace(/[\x00-\x1f]/g, " ").slice(0, 240) } };
}
const safe = (s?: string) => {
  if (!s || s.length > 2000) return;
  try {
    if (["http:", "https:", "mailto:", "tel:"].includes(new URL(s).protocol))
      return s;
  } catch {
    /* Keep link text. */
  }
};

export function pageLines(doc: JSONContent) {
  const lines: Line[] = [];
  function walk(node: JSONContent, bullet = false) {
    const children = node.content ?? [];
    switch (node.type) {
      case "pageImage":
        if (readPagePng(node.attrs?.src))
          lines.push(imageLine(node.attrs?.src, node.attrs?.alt ?? ""));
        break;
      case "heading":
      case "paragraph":
      case "codeBlock":
        lines.push({
          level: node.type === "heading" ? node.attrs?.level : undefined,
          bullet,
          spans: children.flatMap((n) =>
            n.text
              ? [
                  {
                    text: n.text,
                    href: safe(
                      n.marks?.find((m) => m.type === "link")?.attrs?.href,
                    ),
                  },
                ]
              : n.type === "hardBreak"
                ? [{ text: "\n" }]
                : [],
          ),
        });
        break;
      case "doc":
      case "bulletList":
      case "orderedList":
      case "taskList":
      case "blockquote":
      case "pageColumn":
      case "pageColumns":
      case "pageCallout":
        children.forEach((child) => walk(child));
        break;
      case "listItem":
      case "taskItem":
        children.forEach((child) => walk(child, true));
    }
  }
  walk(doc);
  return lines;
}

export function markdown(lines: Line[]) {
  return lines
    .map(
      ({ level, bullet, spans, image }) => image
        ? "![" + image.alt.replace(/[\\[\]]/g, "\\$&") + "](" + image.src + ")"
        : (level ? "#".repeat(level) + " " : bullet ? "- " : "") +
        spans
          .map(({ text, href }) => {
            const plain = text.replace(/[\\\[\]<>!*_`#]/g, "\\$&");
            return href
              ? "[" + plain + "](" + href.replace(/\)/g, "%29") + ")"
              : plain;
          })
          .join(""),
    )
    .join("\n");
}
export function parseMarkdown(text: string): Line[] {
  return text.split(/\r?\n/).map((line) => {
    const picture = /^!\[((?:\\.|[^\]\\])*)\]\(([^)]+)\)$/.exec(line.trim());
    if (picture) return imageLine(picture[2], picture[1].replace(/\\([\\[\]])/g, "$1"));
    if (/(?<!\\)!\[[^\]]*\]\(/.test(line)) throw Error("Use PNG incorporado em linha própria.");
    const prefix = /^(#{1,6}|[-+*]|\d+\.) +/.exec(line);
    const spans: Span[] = [];
    const unescape = (s: string) => s.replace(/\\([\\\[\]<>!*_`#])/g, "$1");
    let tail = line.slice(prefix?.[0].length ?? 0);
    if (tail.length > 12000) throw Error("Parágrafo longo demais.");
    const links = /(?<!\\)\[([^\[\]]+)\]\(([^)]+)\)/g;
    let pos = 0;
    for (const m of tail.matchAll(links)) {
      if (m.index! > pos)
        spans.push({ text: unescape(tail.slice(pos, m.index)) });
      spans.push({ text: unescape(m[1]), href: safe(m[2]) });
      pos = m.index! + m[0].length;
    }
    if (pos < tail.length) spans.push({ text: unescape(tail.slice(pos)) });
    return {
      level: prefix?.[1].startsWith("#") ? prefix[1].length : undefined,
      bullet: !!prefix && !prefix[1].startsWith("#"),
      spans,
    };
  });
}
export function blocks(lines: Line[]): JSONContent[] {
  const result: JSONContent[] = [];
  for (const line of lines) {
    if (line.image) {
      result.push({ type: "pageImage", attrs: line.image });
      continue;
    }
    const paragraph: JSONContent = {
      type: line.level ? "heading" : "paragraph",
      ...(line.level ? { attrs: { level: line.level } } : {}),
      content: line.spans
        .filter((s) => s.text)
        .map(({ text, href }) => ({
          type: "text",
          text,
          ...(href ? { marks: [{ type: "link", attrs: { href } }] } : {}),
        })),
    };
    if (line.bullet) {
      if (result.at(-1)?.type !== "bulletList")
        result.push({ type: "bulletList", content: [] });
      result.at(-1)!.content!.push({ type: "listItem", content: [paragraph] });
    } else result.push(paragraph);
  }
  return result;
}

const word = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const drawing = "http://schemas.openxmlformats.org/drawingml/2006/main";
const picture = "http://schemas.openxmlformats.org/drawingml/2006/picture";
const placement = "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing";
const rel =
  "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const xml = (s: string) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
export async function wordFile(lines: Line[]) {
  const { zipSync, strToU8 } = await import("fflate");
  const urls: string[] = [];
  const media: Uint8Array[] = [];
  function drawingParagraph(image: InlineImage) {
    const parsed = readPagePng(image.src);
    if (!parsed) throw Error("PNG incompatível.");
    const id = media.push(Uint8Array.from(parsed.bytes, byte => byte.charCodeAt(0)));
    const scale = Math.min(1, 540 / parsed.width, 680 / parsed.height);
    const cx = Math.round(parsed.width * scale * 9525);
    const cy = Math.round(parsed.height * scale * 9525);
    const alt = xml(image.alt);
    return `<w:p><w:r><w:drawing><wp:inline>
      <wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${id}" name="Imagem ${id}" descr="${alt}"/>
      <a:graphic><a:graphicData uri="${picture}"><pic:pic>
      <pic:nvPicPr><pic:cNvPr id="${id}" name="Imagem ${id}" descr="${alt}"/><pic:cNvPicPr/></pic:nvPicPr>
      <pic:blipFill><a:blip r:embed="png${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>
      <pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>
      <a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>
      </pic:pic></a:graphicData></a:graphic>
      </wp:inline></w:drawing></w:r></w:p>`;
  }
  const body = lines
    .map(({ level, bullet, spans, image }) => {
      if (image) return drawingParagraph(image);
      const props = level
        ? '<w:pStyle w:val="Heading' +
          level +
          '"/><w:outlineLvl w:val="' +
          (level - 1) +
          '"/>'
        : "";
      const chunks = spans
        .map(({ text, href }) => {
          const run =
            "<w:r><w:rPr>" +
            (level ? '<w:b/><w:sz w:val="' + (40 - level * 3) + '"/>' : "") +
            (href ? '<w:u w:val="single"/>' : "") +
            '</w:rPr><w:t xml:space="preserve">' +
            xml(text) +
            "</w:t></w:r>";
          return href
            ? '<w:hyperlink r:id="l' +
                urls.push(href) +
                '">' +
                run +
                "</w:hyperlink>"
            : run;
        })
        .join("");
      return (
        "<w:p><w:pPr>" +
        props +
        "</w:pPr>" +
        (bullet ? '<w:r><w:t xml:space="preserve">• </w:t></w:r>' : "") +
        chunks +
        "</w:p>"
      );
    })
    .join("");
  const relations = (items: string) =>
    strToU8(
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        items +
        "</Relationships>",
    );
  return zipSync({
    "[Content_Types].xml": strToU8(
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="png" ContentType="image/png"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    ),
    "_rels/.rels": relations(
      '<Relationship Id="doc" Type="' +
        rel +
        '/officeDocument" Target="word/document.xml"/>',
    ),
    "word/document.xml": strToU8(
      '<w:document xmlns:w="' +
        word +
        '" xmlns:r="' +
        rel +
        `" xmlns:a="${drawing}" xmlns:pic="${picture}" xmlns:wp="${placement}"><w:body>` +
        body +
        "</w:body></w:document>",
    ),
    ...Object.fromEntries(media.map((bytes, i) => ["word/media/" + (i + 1) + ".png", bytes])),
    "word/_rels/document.xml.rels": relations(
      urls
        .map(
          (url, i) =>
            '<Relationship Id="l' +
            (i + 1) +
            '" Type="' +
            rel +
            '/hyperlink" TargetMode="External" Target="' +
            xml(url) +
            '"/>',
        )
        .join("") + media.map((_, i) =>
          `<Relationship Id="png${i + 1}" Type="${rel}/image" Target="media/${i + 1}.png"/>`,
        ).join(""),
    ),
  });
}
export async function readWord(bytes: Uint8Array): Promise<Line[]> {
  const { unzipSync } = await import("fflate");
  let budget = 1_000_000;
  const files = unzipSync(bytes, {
    filter: (entry) => {
      const isMedia = /^word\/media\/[a-z0-9_.-]+\.png$/i.test(entry.name);
      if (isMedia && entry.originalSize > maxPagePngBytes) throw Error("PNG grande demais.");
      if (!isMedia &&
        !["word/document.xml", "word/_rels/document.xml.rels"].includes(
          entry.name,
        )
      )
        return false;
      if ((budget -= entry.originalSize) < 0)
        throw Error("Arquivo descompactado grande demais.");
      return true;
    },
  });
  function parse(raw: Uint8Array) {
    const text = new TextDecoder("utf8", { fatal: true }).decode(raw);
    if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw Error("XML inválido.");
    const doc = new DOMParser().parseFromString(text, "application/xml");
    if (doc.querySelector("parsererror")) throw Error("Documento inválido.");
    return doc;
  }
  const doc = parse(files["word/document.xml"]);
  if (
    doc.documentElement.namespaceURI !== word ||
    doc.documentElement.localName !== "document"
  )
    throw Error("DOCX inválido.");
  const links = new Map<string, string>();
  const images = new Map<string, string>();
  const relations = files["word/_rels/document.xml.rels"];
  if (relations)
    for (const r of parse(relations).getElementsByTagNameNS(
      "*",
      "Relationship",
    )) {
      const target = r.getAttribute("Target") ?? "";
      if (r.getAttribute("Type") === rel + "/image" &&
          r.getAttribute("TargetMode") !== "External" &&
          /^media\/[a-z0-9_.-]+\.png$/i.test(target))
        images.set(r.getAttribute("Id") ?? "", "word/" + target);
      const url = safe(target);
      if (url && r.getAttribute("Type") === rel + "/hyperlink")
        links.set(r.getAttribute("Id") ?? "", url);
    }
  const lines: Line[] = [];
  for (const p of doc.getElementsByTagNameNS(word, "p")) {
    const tags = (name: string) => p.getElementsByTagNameNS(word, name);
    const level =
      Number(tags("outlineLvl")[0]?.getAttributeNS(word, "val") ?? -1) + 1;
    const spans: Span[] = [];
    let bullet = !!tags("numPr").length;
    for (const t of tags("t")) {
      let text = t.textContent ?? "";
      if (!spans.length && text.startsWith("• ")) {
        bullet = true;
        text = text.slice(2);
      }
      const parent = t.parentElement?.parentElement;
      if (text)
        spans.push({
          text,
          href: links.get(parent?.getAttributeNS(rel, "id") ?? ""),
        });
    }
    if (spans.length || !tags("drawing").length) lines.push({
      level: level >= 1 && level <= 6 && !bullet ? level : undefined,
      bullet,
      spans,
    });
    for (const item of tags("drawing")) {
      const reference = item.getElementsByTagNameNS(drawing, "blip")[0]?.getAttributeNS(rel, "embed") ?? "";
      const path = images.get(reference);
      const raw = path ? files[path] : undefined;
      if (!raw) throw Error("Apenas PNG incorporado é aceito.");
      const alt = item.getElementsByTagNameNS(placement, "docPr")[0]?.getAttribute("descr") ?? "";
      const encoded = btoa(Array.from(raw, byte => String.fromCharCode(byte)).join(""));
      lines.push(imageLine("data:image/png;base64," + encoded, alt));
    }
  }
  return lines;
}
