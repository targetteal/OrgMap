import * as Y from "yjs";
import { styleRoot } from "../../../../packages/contracts/page-studio";
import { previewDocument } from "./HtmlPreview";

// Build a standalone reading copy from the current document only. A DOM clone
// would include controls, open dialogs and possibly unrelated linked records.
export function readingCopy(
  doc: Y.Doc,
  title: string,
  cover?: HTMLElement | null,
) {
  const out = document.implementation.createHTMLDocument(title);
  out.documentElement.lang = "pt-BR";
  out.head.insertAdjacentHTML(
    "afterbegin",
    `<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; media-src data:; style-src 'unsafe-inline'; frame-src 'self' about:; base-uri 'none'; form-action 'none'"><style>
    body{margin:0;color:#193837;font:17px/1.65 system-ui}main{max-width:750px;margin:auto;padding:4vw}header{height:clamp(140px,24vw,330px);background-size:cover}
    h1,h2,h3,h4{line-height:1.2}blockquote{border-left:3px solid #368178;margin:1em 0;padding-left:1em}
    iframe{width:100%;height:420px;border:0;display:block;resize:vertical}body>iframe{height:100dvh;resize:none}
    pre,p{white-space:pre-wrap;overflow-wrap:anywhere}small{color:#526864}td,th{border:1px solid #ccd8d2;padding:.35em}
    </style>`,
  );
  function add(parent: HTMLElement, tag: string, text = "") {
    const el = out.createElement(tag);
    el.textContent = text;
    parent.append(el);
    return el;
  }
  function embed(parent: HTMLElement, source: string) {
    const frame = out.createElement("iframe");
    frame.title = "Conteúdo HTML";
    frame.setAttribute("sandbox", "");
    frame.srcdoc = previewDocument(source, false, crypto.randomUUID(), false);
    parent.append(frame);
  }
  const style = doc.getMap<string>(styleRoot);
  if (style.get("format") === "html") embed(out.body, style.get("code") ?? "");
  else {
    if (cover) {
      const banner = add(out.body, "header");
      banner.style.backgroundImage = getComputedStyle(cover).backgroundImage;
      banner.style.backgroundPosition =
        getComputedStyle(cover).backgroundPosition;
    }
    const main = add(out.body, "main");
    add(main, "h1", [style.get("icon"), title].filter(Boolean).join(" "));
    const types: Record<string, string> = {
      paragraph: "p",
      blockquote: "blockquote",
      bulletList: "ul",
      orderedList: "ol",
      listItem: "li",
      taskList: "ul",
      taskItem: "li",
      codeBlock: "pre",
      hardBreak: "br",
      horizontalRule: "hr",
      table: "table",
      tableRow: "tr",
      tableCell: "td",
      tableHeader: "th",
    };
    function render(parent: HTMLElement, node: Y.XmlFragment) {
      for (const child of node.toArray()) {
        if (child instanceof Y.XmlText) {
          for (const delta of child.toDelta()) {
            let span = parent;
            for (const [mark, tag] of Object.entries({
              bold: "strong",
              italic: "em",
              strike: "s",
              code: "code",
              underline: "u",
            }))
              if (delta.attributes?.[mark]) span = add(span, tag);
            span.append(String(delta.insert));
          }
        } else if (child instanceof Y.XmlElement) {
          const name = child.nodeName;
          if (name === "htmlEmbed") {
            embed(parent, String(child.getAttribute("code") ?? ""));
            continue;
          }
          const tag =
            name === "heading"
              ? "h" +
                Math.min(
                  4,
                  Math.max(1, Number(child.getAttribute("level")) || 2),
                )
              : types[name];
          if (!tag && !child.length) {
            add(parent, "small", "Conteúdo vinculado disponível no OrgMap");
            continue;
          }
          render(add(parent, tag || "div"), child);
        }
      }
    }
    render(main, doc.getXmlFragment("default"));
    add(
      main,
      "small",
      "Cópia para leitura · " +
        new Date().toLocaleString("pt-BR") +
        " · Consulte o OrgMap para ver propriedades, registros vinculados e revisões.",
    );
  }
  return "<!doctype html>" + out.documentElement.outerHTML;
}
