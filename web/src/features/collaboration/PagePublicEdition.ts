import * as Y from "yjs";
import type { Room } from "./model";
import { styleRoot } from "../../../../packages/contracts/page-studio";
export type Edition = {
  title: string;
  slug: string;
  sections: { heading: string; text: string; link: null }[];
};
// Only literal prose from the current document. Never follow linked objects,
// resolve mentions, render HTML or serialize a Yjs update to the public API.
export function publicEdition(doc: Y.Doc, room: Room, slug: string) {
  return inspectEdition(doc, room, slug).edition;
}
export function inspectEdition(
  doc: Y.Doc,
  room: Room,
  slug: string,
): { edition?: Edition; issue?: string; omitted: number } {
  let omitted = 0;
  if (room.personal || doc.getMap(styleRoot).get("format") === "html")
    return {
      omitted,
      issue: "Somente páginas compartilhadas em blocos podem ser publicadas.",
    };
  const sections: Edition["sections"] = [];
  let heading = "Introdução",
    lines: string[] = [];
  function flush() {
    const text = lines.join("\n\n").trim();
    if (text) sections.push({ heading, text, link: null });
    lines = [];
  }
  for (const node of doc.getXmlFragment("default").toArray()) {
    if (
      !(node instanceof Y.XmlElement) ||
      !["heading", "paragraph"].includes(node.nodeName)
    ) {
      omitted++;
      continue;
    }
    omitted += node
      .toArray()
      .filter((child) => !(child instanceof Y.XmlText)).length;
    const literal = node
      .toArray()
      .map((child) =>
        child instanceof Y.XmlText
          ? child
              .toDelta()
              .map((run: { insert: unknown }) =>
                typeof run.insert === "string" ? run.insert : "",
              )
              .join("")
          : "",
      )
      .join("")
      .trim();
    if (!literal) continue;
    if (node.nodeName === "heading") {
      flush();
      heading = literal;
    } else lines.push(literal);
  }
  flush();
  if (!sections.length)
    return {
      omitted,
      issue: "Inclua um parágrafo de texto para criar a cópia pública.",
    };
  if (sections.length > 30)
    return {
      omitted,
      issue: "A cópia tem " + sections.length + " seções. O limite é 30.",
    };
  const long = sections.findIndex(
    (s) => s.text.length > 20000 || s.heading.length > 200,
  );
  if (long >= 0)
    return {
      omitted,
      issue:
        "Seção " +
        (long + 1) +
        " acima do limite de " +
        (sections[long].heading.length > 200
          ? "200 caracteres no título."
          : "20 mil caracteres no texto."),
    };
  return { omitted, edition: { slug, title: room.title, sections } };
}
