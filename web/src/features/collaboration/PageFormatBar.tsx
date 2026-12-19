import type { Editor } from "@tiptap/core";
import { useEditorState } from "@tiptap/react";
import {
  ChevronDown,
  Plus,
  Undo2,
  Redo2,
  List,
  ListOrdered,
  ListChecks,
  Quote,
} from "lucide-react";
import { inlineMarks, insertPageBlock } from "./PageTools";
import { selectedBlocks } from "./PageMove";
import { transformBlocks, transformOptions } from "./PageTransform";

const choices = [
  ["bullet", "Lista com marcadores", List],
  ["ordered", "Lista numerada", ListOrdered],
  ["task", "Lista de tarefas", ListChecks],
  ["quote", "Citação", Quote],
] as const;
const styles: Record<string, string> = {
  paragraph: "text",
  orderedList: "ordered",
  bulletList: "bullet",
  taskList: "task",
  blockquote: "quote",
  pageFold: "fold",
  pageCallout: "callout",
  codeBlock: "code",
};
function kind(editor: Editor, index: number) {
  const node = editor.state.doc.maybeChild(index);
  if (!node) return "";
  return node.type.name === "heading"
    ? String(node.attrs.level)
    : (styles[node.type.name] ?? "");
}

export function PageFormatBar({ editor }: { editor: Editor }) {
  const state = useEditorState({
    editor,
    selector: ({ editor }) => {
      const { index, count } = selectedBlocks(editor.state);
      const options = transformOptions({ doc: editor.state.doc, index, count });
      const first = kind(editor, index);
      const mixed =
        count > 1 &&
        Array.from({ length: count }, (_, i) => kind(editor, index + i)).some(
          (v) => v !== first,
        );
      return {
        options,
        current: mixed ? "" : first,
        mixed,
        marks: inlineMarks.map((m) => editor.isActive(m.id)),
        undo: editor.can().undo(),
        redo: editor.can().redo(),
      };
    },
  });
  function apply(value: string) {
    transformBlocks(
      editor,
      { doc: editor.state.doc, ...selectedBlocks(editor.state) },
      value,
    );
  }
  return (
    <div
      className="pd-format"
      role="group"
      aria-label="Formatação do documento"
      onMouseDown={(e) => {
        if ((e.target as Element).closest("button")) e.preventDefault();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          editor.view.focus();
        }
      }}
    >
      <button
        type="button"
        aria-label="Desfazer"
        title="Desfazer (Ctrl ou ⌘ + Z)"
        disabled={!state.undo}
        onClick={() => {
          editor.commands.undo();
          editor.view.focus();
        }}
      >
        <Undo2 />
      </button>
      <button
        type="button"
        aria-label="Refazer"
        title="Refazer (Ctrl ou ⌘ + Shift + Z)"
        disabled={!state.redo}
        onClick={() => {
          editor.commands.redo();
          editor.view.focus();
        }}
      >
        <Redo2 />
      </button>
      <i />
      <label>
        <select
          aria-label="Estilo do bloco"
          disabled={!state.options.length}
          value={
            state.options.some(([k]) => k === state.current)
              ? state.current
              : ""
          }
          onChange={(e) => apply(e.target.value)}
        >
          <option value="" disabled>
            {state.mixed ? "Vários estilos" : "Bloco"}
          </option>
          {state.options.map(([id, text]) => (
            <option key={id} value={id}>
              {text}
            </option>
          ))}
        </select>
        <ChevronDown />
      </label>
      <i />
      {inlineMarks.map(({ id, label, Icon, apply }, i) => (
        <button
          key={id}
          type="button"
          title={label}
          aria-label={label}
          aria-pressed={state.marks[i]}
          onClick={() => apply(editor)}
        >
          <Icon />
        </button>
      ))}
      <i />
      {choices.map(([id, label, Icon]) => (
        <button
          key={id}
          type="button"
          title={label}
          aria-label={label}
          aria-pressed={state.current === id}
          disabled={!state.options.some(([key]) => key === id)}
          onClick={() => apply(state.current === id ? "text" : id)}
        >
          <Icon />
        </button>
      ))}
      <i />
      <button
        className="pd-add"
        type="button"
        title="Inserir bloco abaixo (/)"
        onClick={() => insertPageBlock(editor)}
      >
        <Plus /> Inserir
      </button>
    </div>
  );
}
