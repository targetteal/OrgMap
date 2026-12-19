import { Node } from "@tiptap/core";
import {
  NodeViewWrapper,
  ReactNodeViewRenderer,
  type NodeViewProps,
} from "@tiptap/react";
import { CodeXml, Eye, Maximize2, Minimize2, Sparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { htmlLimit } from "../../../../packages/contracts/page-studio";
import "./PageStudio.css";

import { previewDocument } from "./HtmlPreview";
import { useMemo } from "react";
import {
  PanelTopClose,
  PanelTopOpen,
  Ellipsis,
  Play,
  Square,
} from "lucide-react";
// A portable HTML comment also works on servers that only accept code and prompt.
const cleanMarker = "<!-- orgmap:frameless -->";
export function HtmlPanel({
  code,
  prompt,
  save,
  page = false,
  readOnly = false,
  bare = false,
  changeFrame,
  back,
}: {
  code: string;
  prompt?: string | null;
  save: (code: string, prompt?: string | null) => void;
  page?: boolean;
  readOnly?: boolean;
  bare?: boolean;
  changeFrame?: () => void;
  back?: () => void;
}) {
  const [draft, set] = useState<
    | {
        code: string;
        prompt?: string | null;
        original: string;
        request?: string | null;
      }
    | undefined
  >(() =>
    code || readOnly
      ? undefined
      : { code, prompt, original: code, request: prompt },
  );
  const [chrome, reveal] = useState(false);
  const [authorized, allow] = useState<string>();
  const frame = useRef<HTMLIFrameElement>(null);
  const source = draft?.code ?? code;
  const javascript = /<script\b|\son\w+\s*=/i.test(source);
  const run = javascript && authorized === source;
  const html = useMemo(
    () => previewDocument(source, run, crypto.randomUUID().replaceAll("-", "")),
    [source, run],
  );
  const clean = !draft && (bare || page);
  const [preview, show] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const [full, expand] = useState(false);
  useEffect(() => {
    const on = () => expand(document.fullscreenElement === panel.current);
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);
  useEffect(() => {
    function escape() {
      if (clean) reveal(true);
    }
    function receive(e: MessageEvent) {
      if (
        e.source === frame.current?.contentWindow &&
        e.data === "orgmap:embed-escape"
      )
        escape();
    }
    function key(e: KeyboardEvent) {
      if (
        e.key === "Escape" &&
        page &&
        clean &&
        !e.defaultPrevented &&
        !document.querySelector("dialog[open], :popover-open") &&
        !document.fullscreenElement
      ) {
        e.preventDefault();
        escape();
      }
    }
    window.addEventListener("message", receive);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("message", receive);
      window.removeEventListener("keydown", key);
    };
  }, [page, clean]);
  const conflict =
    draft && (draft.original !== code || draft.request !== prompt);
  const ai = prompt != null;
  function edit() {
    set({ code, prompt, original: code, request: prompt });
    show(false);
  }
  return (
    <div
      className="ps-html"
      data-page={page || undefined}
      data-clean={clean || undefined}
      data-tools={chrome || undefined}
      contentEditable={false}
      ref={panel}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape" && full) document.exitFullscreen();
      }}
    >
      {clean && (
        <button
          type="button"
          aria-label="Opções do HTML"
          className="ps-reveal"
          aria-expanded={chrome}
          onClick={() => reveal(!chrome)}
        >
          <Ellipsis size={18} />
        </button>
      )}
      {(!clean || chrome) && (
        <div className="ps-bar ps-toolbar">
          {page && back && !draft && (
            <button type="button" onClick={back}>
              Voltar aos blocos
            </button>
          )}
          {!page && changeFrame && !draft && (
            <button
              type="button"
              title={bare ? "Mostrar moldura" : "Ocultar moldura"}
              aria-label={bare ? "Mostrar moldura" : "Ocultar moldura"}
              onClick={() => {
                changeFrame();
                reveal(false);
              }}
            >
              {bare ? <PanelTopOpen size={16} /> : <PanelTopClose size={16} />}
            </button>
          )}
          {javascript && (
            <button
              type="button"
              aria-pressed={run}
              title="Apenas para este código nesta sessão. Execute somente código de confiança."
              onClick={() => {
                allow(run ? undefined : source);
                show(true);
                reveal(false);
              }}
            >
              {run ? <Square size={15} /> : <Play size={15} />}
              {run ? "Parar JavaScript" : "Executar JavaScript"}
            </button>
          )}
          {ai ? <Sparkles size={16} /> : <CodeXml size={16} />}
          {!clean && (
            <strong>
              {ai ? "Bloco de IA · rascunho" : page ? "Página HTML" : "HTML"}
            </strong>
          )}
          {draft ? (
            <button type="button" onClick={() => show(!preview)}>
              {preview ? <CodeXml size={15} /> : <Eye size={15} />}
              {preview ? "Código" : "Prévia"}
            </button>
          ) : (
            !readOnly && (
              <button type="button" onClick={edit}>
                Editar código
              </button>
            )
          )}
          {!page && (
            <button
              type="button"
              aria-label={full ? "Sair da tela inteira" : "Expandir HTML"}
              onClick={() =>
                full
                  ? document.exitFullscreen()
                  : panel.current?.requestFullscreen()
              }
            >
              {full ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
            </button>
          )}
        </div>
      )}
      {draft && !preview ? (
        <>
          {ai && (
            <label>
              Instrução para a IA
              <textarea
                rows={3}
                maxLength={1500}
                value={draft.prompt ?? ""}
                onChange={(e) => set({ ...draft, prompt: e.target.value })}
                placeholder="Descreva o que deseja construir…"
              />
              Geração ainda não conectada. Cole o HTML abaixo para experimentar.
            </label>
          )}
          <textarea
            aria-label="Código HTML"
            className="ps-source"
            spellCheck={false}
            maxLength={htmlLimit - (bare ? cleanMarker.length : 0)}
            value={draft.code}
            placeholder="Cole HTML, CSS e JavaScript aqui…"
            onChange={(e) => set({ ...draft, code: e.target.value })}
          />
        </>
      ) : (
        <iframe
          ref={frame}
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
          title="Resultado HTML"
          srcDoc={html}
        />
      )}
      {draft && (
        <>
          <small>
            HTML e CSS locais · JavaScript só com sua autorização para este
            código. {draft.code.length.toLocaleString("pt-BR")} / 60.000
          </small>
          <div className="ps-bar">
            {conflict ? (
              <>
                <span role="alert">
                  O conteúdo mudou. Copie seu rascunho antes de recarregar.
                </span>
                <button type="button" onClick={edit}>
                  Recarregar
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    set(undefined);
                    show(false);
                  }}
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  className="ps-apply"
                  onClick={() => {
                    save(draft.code, draft.prompt);
                    reveal(false);
                    set(undefined);
                    show(false);
                  }}
                >
                  Aplicar
                </button>
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}
function Embedded({ node, updateAttributes }: NodeViewProps) {
  const raw: string = node.attrs.code ?? "";
  const bare = raw.startsWith(cleanMarker);
  const source = bare ? raw.slice(cleanMarker.length) : raw;
  return (
    <NodeViewWrapper contentEditable={false}>
      <HtmlPanel
        code={source}
        bare={bare}
        changeFrame={
          source.length <= htmlLimit - cleanMarker.length
            ? () =>
                updateAttributes({ code: bare ? source : cleanMarker + source })
            : undefined
        }
        prompt={node.attrs.prompt}
        save={(code, prompt) =>
          updateAttributes({ code: (bare ? cleanMarker : "") + code, prompt })
        }
      />
    </NodeViewWrapper>
  );
}
export const HtmlEmbed = Node.create({
  name: "htmlEmbed",
  group: "block",
  atom: true,
  addAttributes: () => ({
    code: { default: "", rendered: false },
    prompt: { default: null, rendered: false },
  }),
  renderHTML: () => ["div", { "data-html-preview": "" }, "HTML incorporado"],
  addNodeView: () => ReactNodeViewRenderer(Embedded),
});
