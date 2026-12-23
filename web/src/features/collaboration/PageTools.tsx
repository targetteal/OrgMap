import { usePagePalette } from "./PagePalette";
import { Extension, getMarkRange, type Editor } from "@tiptap/core";
import Link from "@tiptap/extension-link";
import { NodeSelection } from "@tiptap/pm/state";
import { selectedBlocks, moveBlock } from "./PageMove";
import { useEditorState } from "@tiptap/react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  Bold,
  CodeXml,
  Italic,
  Link2,
  MessageSquareText,
  PencilLine,
  Plus,
  Strikethrough,
  Underline,
  X,
} from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
const BlockKeyboard = Extension.create({
  name: "pageBlockKeyboard",
  addKeyboardShortcuts() {
    return {
      "Alt-Shift-ArrowUp": () => moveBlock(this.editor, -1),
      "Alt-Shift-ArrowDown": () => moveBlock(this.editor, 1),
    };
  },
});

const inlineMarks = [
  {
    id: "bold",
    label: "Negrito",
    Icon: Bold,
    apply: (editor: Editor) => editor.chain().focus().toggleBold().run(),
  },
  {
    id: "italic",
    label: "Itálico",
    Icon: Italic,
    apply: (editor: Editor) => editor.chain().focus().toggleItalic().run(),
  },
  {
    id: "underline",
    label: "Sublinhado",
    Icon: Underline,
    apply: (editor: Editor) => editor.chain().focus().toggleUnderline().run(),
  },
  {
    id: "strike",
    label: "Tachado",
    Icon: Strikethrough,
    apply: (editor: Editor) => editor.chain().focus().toggleStrike().run(),
  },
  {
    id: "code",
    label: "Código em linha",
    Icon: CodeXml,
    apply: (editor: Editor) => editor.chain().focus().toggleCode().run(),
  },
];

function webLink(raw: unknown) {
  if (typeof raw !== "string" || !/^https?:\/\//i.test(raw)) return null;
  try {
    const url = new URL(raw);
    return url.hostname && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

const PageLink = Link.extend({
  renderHTML({ HTMLAttributes }) {
    const href = webLink(HTMLAttributes.href);
    if (!href) return ["span", 0];
    return [
      "a",
      {
        href,
        target: "_blank",
        rel: "noopener noreferrer nofollow",
        title: HTMLAttributes.title,
      },
      0,
    ];
  },
}).configure({
  openOnClick: false,
  defaultProtocol: "https",
  isAllowedUri: (url) => webLink(url) !== null,
});

// Compare content rather than offsets so a remote insertion before the range
// does not invalidate a link draft. Include all link destinations in the range.
function linkTarget(editor: Editor) {
  const { doc, selection, schema } = editor.state;
  const range = getMarkRange(selection.$from, schema.marks.link);
  const { from, to } = range && range.to >= selection.to ? range : selection;
  const pieces: [string, string | null][] = [];
  doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isText) return;
    const text = node.text!.slice(Math.max(0, from - pos), to - pos);
    const href = schema.marks.link.isInSet(node.marks)?.attrs.href ?? null;
    const last = pieces.at(-1);
    if (last && last[1] === href) last[0] += text;
    else pieces.push([text, href]);
  });
  return JSON.stringify(pieces);
}

export function insertPageBlock(editor: Editor) {
  if (editor.isEmpty) {
    editor.chain().focus("end").insertContent("/").run();
    return;
  }
  const {index,count} = selectedBlocks(editor.state);
  const position =
    index < 0
      ? editor.state.doc.content.size
      : editor.state.doc.resolve(0).posAtIndex(index + count);
  editor
    .chain()
    .focus()
    .insertContentAt(position, {
      type: "paragraph",
      content: [{ type: "text", text: "/" }],
    })
    .run();
}

function PageTools({ editor, helpId, review }: {
  editor: Editor;
  helpId: string;
  review?: (kind: "comment" | "suggest") => void;
}) {
  const status = useEditorState({
    editor,
    selector: ({ editor }) => {
      const {index,count} = selectedBlocks(editor.state);
      return {
        active: inlineMarks.map((mark) => editor.isActive(mark.id)),
        link: editor.getAttributes("link").href as string | undefined,
        canLink:
          editor.isActive("link") ||
          (!editor.state.selection.empty &&
            !(editor.state.selection instanceof NodeSelection)),
        canReview: !editor.state.selection.empty && !(editor.state.selection instanceof NodeSelection),
        canMoveUp: index > 0,
        canMoveDown: index >= 0 && index + count < editor.state.doc.childCount,
        inTable: editor.isActive("table"),
        addRow: editor.can().addRowAfter(),
        addColumn: editor.can().addColumnAfter(),
      };
    },
  });
  const inputId = useId();
  const [linkForm, setLinkForm] = useState<{
    value: string;
    original: string;
    changed?: boolean;
    invalid?: boolean;
  } | null>(null);
  const palette = usePagePalette(editor, !!linkForm, () => setLinkForm(null));
  const linkButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const dom = editor.view.dom;
    function shortcut(event: KeyboardEvent) {
      if (
        !(event.ctrlKey || event.metaKey) ||
        event.altKey ||
        event.key.toLowerCase() !== "k" ||
        !status.canLink
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      setLinkForm({ value: status.link ?? "", original: linkTarget(editor) });
    }
    dom.addEventListener("keydown", shortcut);
    return () => dom.removeEventListener("keydown", shortcut);
  }, [editor, status.canLink, status.link]);

  function confirmTarget() {
    if (!linkForm || linkForm.changed) return false;
    if (linkTarget(editor) === linkForm.original) return true;
    setLinkForm({ ...linkForm, changed: true, invalid: false });
    return false;
  }


  return (
    <>
      <header
        ref={palette.panel}
        id={inputId + "-tools"}
        hidden={!palette.open}
        data-manual={palette.manual || undefined}
        className="collab-page-commandbar"
        aria-label="Edição da página"
      >
        <div className="collab-page-tools">
          <button
            type="button"
            className="collab-page-insert"
            aria-label="Inserir bloco"
            title="Inserir bloco"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => insertPageBlock(editor)}
          >
            <Plus size={16} aria-hidden="true" />
            <span>Inserir bloco</span>
          </button>
          <div
            className="collab-page-toolgroup"
            role="group"
            aria-label="Formatar texto"
          >
            {inlineMarks.map(({ id, label, Icon, apply }, index) => (
              <button
                key={id}
                type="button"
                aria-label={label}
                title={label}
                aria-pressed={status.active[index]}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => apply(editor)}
              >
                <Icon size={17} aria-hidden="true" />
              </button>
            ))}
            <button
              type="button"
              ref={linkButton}
              aria-label="Editar link"
              title="Editar link (Ctrl ou ⌘ + K)"
              aria-expanded={!!linkForm}
              aria-keyshortcuts="Control+K Meta+K"
              disabled={!status.canLink}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() =>
                setLinkForm(
                  linkForm
                    ? null
                    : {
                        value: status.link ?? "",
                        original: linkTarget(editor),
                      },
                )
              }
            >
              <Link2 size={17} aria-hidden="true" />
            </button>
          </div>
          {review && status.canReview && (
            <div className="collab-page-toolgroup" role="group" aria-label="Revisar trecho">
              <button type="button" aria-label="Comentar trecho" title="Comentar trecho"
                onMouseDown={event => event.preventDefault()} onClick={() => review("comment")}>
                <MessageSquareText size={16} aria-hidden="true" />
              </button>
              <button type="button" aria-label="Sugerir edição no trecho" title="Sugerir edição no trecho"
                onMouseDown={event => event.preventDefault()} onClick={() => review("suggest")}>
                <PencilLine size={16} aria-hidden="true" />
              </button>
            </div>
          )}
          <div
            className="collab-page-toolgroup"
            role="group"
            aria-label="Organizar bloco"
          >
            <button
              type="button"
              aria-label="Mover bloco para cima"
              title="Mover bloco para cima (Alt + Shift + ↑)"
              aria-keyshortcuts="Alt+Shift+ArrowUp"
              disabled={!status.canMoveUp}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => moveBlock(editor, -1)}
            >
              <ArrowUp size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Mover bloco para baixo"
              title="Mover bloco para baixo (Alt + Shift + ↓)"
              aria-keyshortcuts="Alt+Shift+ArrowDown"
              disabled={!status.canMoveDown}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => moveBlock(editor, 1)}
            >
              <ArrowDown size={16} aria-hidden="true" />
            </button>
          </div>
        </div>
        {status.inTable && (
          <div
            className="collab-page-table-tools"
            role="group"
            aria-label="Editar tabela"
          >
            <button
              type="button"
              disabled={!status.addRow}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => editor.chain().focus().addRowAfter().run()}
            >
              Adicionar linha
            </button>
            <button
              type="button"
              disabled={!status.addColumn}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => editor.chain().focus().addColumnAfter().run()}
            >
              Adicionar coluna
            </button>
            <button
              type="button"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => editor.chain().focus().deleteRow().run()}
            >
              Remover linha
            </button>
            <button
              type="button"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => editor.chain().focus().deleteColumn().run()}
            >
              Remover coluna
            </button>
          </div>
        )}
        {linkForm && (
          <form
            className="collab-page-link"
            onKeyDown={(event) => {
              if (event.key !== "Escape") return;
              event.stopPropagation();
              setLinkForm(null);
              editor.commands.focus();
            }}
            onSubmit={(event) => {
              event.preventDefault();
              if (!confirmTarget()) return;
              const href = webLink(linkForm.value.trim());
              if (!href || !status.canLink) {
                setLinkForm({ ...linkForm, invalid: true });
                return;
              }
              editor
                .chain()
                .focus()
                .extendMarkRange("link")
                .setLink({ href })
                .run();
              setLinkForm(null);
            }}
          >
            <label htmlFor={inputId}>Endereço do link</label>
            <div className="collab-page-link-controls">
              <input
                id={inputId}
                type="text"
                inputMode="url"
                placeholder="https://exemplo.com"
                autoFocus
                value={linkForm.value}
                aria-invalid={linkForm.invalid || undefined}
                aria-describedby={
                  linkForm.invalid ? `${inputId}-error` : undefined
                }
                onChange={(event) =>
                  setLinkForm({
                    ...linkForm,
                    invalid: false,
                    value: event.target.value,
                  })
                }
              />
              <button type="submit" disabled={linkForm.changed}>
                Aplicar
              </button>
              {status.link && (
                <button
                  type="button"
                  disabled={linkForm.changed}
                  onClick={() => {
                    if (!confirmTarget()) return;
                    editor
                      .chain()
                      .focus()
                      .extendMarkRange("link")
                      .unsetLink()
                      .run();
                    setLinkForm(null);
                  }}
                >
                  Remover link
                </button>
              )}
              <button
                type="button"
                aria-label="Fechar edição de link"
                onClick={() => {
                  setLinkForm(null);
                  linkButton.current?.focus();
                }}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
            {linkForm.changed && (
              <small role="alert">
                O texto ou o destino mudou. Copie o endereço e selecione o
                trecho novamente.
              </small>
            )}
            {linkForm.invalid && (
              <small id={`${inputId}-error`} role="alert">
                {status.canLink
                  ? "Informe um endereço completo começando com https:// ou http://."
                  : "Selecione o texto para aplicar o link."}
              </small>
            )}
            {webLink(status.link) && (
              <a
                href={webLink(status.link)!}
                target="_blank"
                rel="noopener noreferrer"
              >
                Abrir link <ArrowUpRight size={13} aria-hidden="true" />
              </a>
            )}
          </form>
        )}
      </header>
      <span className="collab-page-help" id={helpId}>
        Digite / no início da linha para inserir um bloco, @ para mencionar ou
        Alt + F10 para abrir as ferramentas.
      </span>
    </>
  );
}

export { BlockKeyboard, PageLink, PageTools, inlineMarks };
