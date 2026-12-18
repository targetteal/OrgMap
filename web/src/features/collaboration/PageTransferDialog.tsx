import type { Editor } from "@tiptap/core";
import type { Doc } from "yjs";
import { useEffect, useRef, useState } from "react";
import {
  openTransfer,
  blocks,
  pageLines,
  markdown,
  readWord,
  wordFile,
  parseMarkdown,
  type Line,
} from "./PageTransfer";
import "./PageTransfer.css";

export function PageTransferDialog({
  doc,
  editor,
  canEdit,
  title,
}: {
  doc: Doc;
  editor: Editor;
  canEdit: boolean;
  title: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const seq = useRef(0);
  const [preview, set] = useState<Line[]>();
  const [error, report] = useState("");
  useEffect(() => {
    openTransfer.set(doc, () => dialog.current?.showModal());
    return () => {
      ++seq.current;
      openTransfer.delete(doc);
    };
  }, [doc]);
  async function read(file?: File) {
    set(undefined);
    report("");
    const current = ++seq.current;
    if (!file) return;
    try {
      if (file.size > 256000) throw Error();
      const bytes = new Uint8Array(await file.arrayBuffer());
      const lines = /\.docx$/i.test(file.name)
        ? await readWord(bytes)
        : /\.(md|markdown)$/i.test(file.name)
          ? parseMarkdown(
              new TextDecoder("utf8", { fatal: true }).decode(bytes),
            )
          : [];
      if (current !== seq.current) return;
      if (
        !lines.length ||
        lines.length > 1000 ||
        !lines.some((l) => l.image || l.spans.some((s) => s.text.trim())) ||
        JSON.stringify(lines).length > 400000 ||
        lines.some((l) => l.spans.some((s) => s.text.includes("\0")))
      )
        throw Error();
      set(lines);
    } catch {
      if (current === seq.current)
        report(
          "Arquivo inválido ou incompatível. Confira o formato e o limite de 256 KB.",
        );
    }
  }
  async function download(format: "md" | "docx") {
    const lines = pageLines(editor.getJSON());
    const a = document.createElement("a");
    try {
      const data =
        format === "md"
          ? markdown(lines)
          : new Uint8Array(await wordFile(lines));
      if (editor.isDestroyed) return;
      a.href = URL.createObjectURL(
        new Blob([data], {
          type:
            format === "md"
              ? "text/markdown;charset=utf-8"
              : "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        }),
      );
      a.download = "documento." + format;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    } catch {
      report("Não foi possível preparar o arquivo.");
    }
  }
  async function print() {
    const w = window.open("", "_blank");
    if (!w)
      return report("Permita a janela de impressão para salvar como PDF.");
    w.opener = null;
    const out = w.document;
    out.title = title;
    const style = out.createElement("style");
    style.textContent =
      "body{max-width:46rem;margin:3rem auto;font:16px/1.55 system-ui;color:#193837;overflow-wrap:anywhere}h1,h2,h3{break-after:avoid;line-height:1.2}img{max-width:100%;height:auto;break-inside:avoid}";
    out.head.append(style);
    const heading = out.createElement("h1");
    heading.textContent = title;
    out.body.append(heading);
    const images: HTMLImageElement[] = [];
    for (const line of pageLines(editor.getJSON())) {
      if (line.image) {
        const img = out.createElement("img");
        img.src = line.image.src;
        img.alt = line.image.alt;
        images.push(img);
        out.body.append(img);
        continue;
      }
      const p = out.createElement(line.level ? "h" + line.level : "p");
      if (line.bullet) p.append("• ");
      for (const s of line.spans) {
        if (!s.href) p.append(s.text);
        else {
          const a = out.createElement("a");
          a.textContent = s.text;
          a.href = s.href;
          p.append(a);
        }
      }
      out.body.append(p);
    }
    await Promise.allSettled(images.map(img => img.decode()));
    if (w.closed) return;
    w.focus();
    w.print();
  }
  function append() {
    if (!preview || !canEdit || editor.isDestroyed || !editor.isEditable)
      return;
    const content = blocks(preview);
    try {
      for (const block of content) editor.schema.nodeFromJSON(block).check();
      if (
        !editor.commands.insertContentAt(editor.state.doc.content.size, content)
      )
        throw Error();
      dialog.current?.close();
    } catch {
      report("Conteúdo incompatível com o editor.");
    }
  }
  return (
    <dialog
      ref={dialog}
      className="ps-transfer"
      aria-label="Importar ou exportar"
      onKeyDown={(e) => e.stopPropagation()}
      onClose={() => {
        ++seq.current;
        set(undefined);
        report("");
        const input = dialog.current?.querySelector("input");
        if (input) input.value = "";
      }}
    >
      <h2>Importar ou exportar</h2>
      <p>
        Texto, títulos, listas simples, links e PNG incorporado de até 96 KB.
        Estilos, tabelas, comentários, propriedades e incorporações ficam de fora. Numeração vira
        marcador. A cópia baixada independe das permissões da página.
      </p>
      <div>
        <button type="button" onClick={() => void download("md")}>
          Markdown
        </button>
        <button type="button" onClick={() => void download("docx")}>
          DOCX
        </button>
        <button type="button" onClick={print}>
          Imprimir ou salvar PDF
        </button>
      </div>
      {canEdit && (
        <label>
          Acrescentar arquivo ao fim da página
          <input
            type="file"
            accept=".md,.markdown,.docx"
            onChange={(e) => void read(e.target.files?.[0])}
          />
        </label>
      )}
      {error && <p role="alert">{error}</p>}
      {preview && canEdit && (
        <>
          <pre>{markdown(preview.map(line => line.image ? {
            spans: [{ text: "[Imagem: " + (line.image.alt || "PNG") + "]" }],
          } : line))}</pre>
          {preview.flatMap((line, index) => line.image
            ? [<img key={index} src={line.image.src} alt={line.image.alt} style={{ maxWidth: "100%" }} />]
            : [])}
          <button type="button" onClick={append}>
            Inserir no final
          </button>
        </>
      )}
      <button type="button" onClick={() => dialog.current?.close()}>
        Fechar
      </button>
    </dialog>
  );
}
