import { Node, type Editor } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import {
  NodeViewContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  useEditorState,
  type NodeViewProps,
} from "@tiptap/react";
import {
  ChevronRight,
  Info,
  ListTree,
  Lightbulb,
  TriangleAlert,
} from "lucide-react";
import { useEffect, useState } from "react";
import "./page-sections.css";
// Exit only a direct paragraph. Nested lists and non-text selections keep their own keys.
export function exitPageSection(
  editor: Editor,
  sectionName: string,
  force = false,
) {
  const { state, view } = editor;
  if (!editor.isEditable || view.composing) return false;
  const { selection, schema } = state;
  if (!(selection instanceof TextSelection) || !selection.empty) return false;
  const { $from } = selection;
  const sectionDepth = $from.depth - 1;
  if (sectionDepth < 1 || $from.parent.type.name !== "paragraph") return false;
  const section = $from.node(sectionDepth);
  if (section.type.name !== sectionName) return false;
  if (!force) {
    if (
      $from.parent.content.size ||
      $from.index(sectionDepth) !== section.childCount - 1
    )
      return false;
    let hasPreviousContent = false;
    for (let index = 0; index < section.childCount - 1; index++) {
      const child = section.child(index);
      if (child.content.size || child.isAtom) hasPreviousContent = true;
    }
    if (!hasPreviousContent) return false;
  }
  const parent = $from.node(sectionDepth - 1);
  const afterIndex = $from.indexAfter(sectionDepth - 1);
  const paragraph = schema.nodes.paragraph;
  if (!paragraph || !parent.canReplaceWith(afterIndex, afterIndex, paragraph))
    return false;
  const after = $from.after(sectionDepth);
  const tr = state.tr;
  // The empty trailing paragraph is moved outside. Explicit exit keeps all content.
  if (!force) tr.delete($from.before($from.depth), $from.after($from.depth));
  const insertAt = tr.mapping.map(after);
  const outgoing = force ? paragraph.create() : $from.parent;
  const following = tr.doc.resolve(insertAt).nodeAfter;
  const plainOutgoing =
    JSON.stringify(outgoing.attrs) ===
      JSON.stringify(paragraph.create().attrs) && !outgoing.marks.length;
  if (
    following?.type !== paragraph ||
    following.content.size !== 0 ||
    !plainOutgoing
  )
    tr.insert(insertAt, outgoing);
  tr.setSelection(TextSelection.create(tr.doc, insertAt + 1)).scrollIntoView();
  view.dispatch(tr);
  return true;
}

const tones = {
  info: ["Informação", Info],
  idea: ["Ideia", Lightbulb],
  warning: ["Atenção", TriangleAlert],
} as const;
function CalloutBlock({ node, updateAttributes }: NodeViewProps) {
  const tone = Object.hasOwn(tones, node.attrs.tone)
      ? (node.attrs.tone as keyof typeof tones)
      : "info",
    [name, Icon] = tones[tone];
  return (
    <NodeViewWrapper className="co-callout" data-tone={tone}>
      <label contentEditable={false} title={name}>
        <Icon size={19} />
        <select
          aria-label="Tipo de destaque"
          value={tone}
          onChange={(e) => updateAttributes({ tone: e.target.value })}
        >
          {Object.entries(tones).map(([id, [label]]) => (
            <option value={id} key={id}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <NodeViewContent className="co-section-body" />
    </NodeViewWrapper>
  );
}
function FoldBlock({ editor, getPos }: NodeViewProps) {
  const [open, expand] = useState(true);
  useEffect(() => {
    if (open) return;
    const reveal = () => {
      if (!editor.isFocused) return;
      const pos = getPos();
      if (pos == null) return;
      const block = editor.state.doc.nodeAt(pos);
      const current = editor.state.selection.from;
      if (
        block &&
        current > pos + 1 + (block.firstChild?.nodeSize ?? 0) &&
        current < pos + block.nodeSize
      )
        expand(true);
    };
    editor.on("selectionUpdate", reveal);
    return () => {
      editor.off("selectionUpdate", reveal);
    };
  }, [editor, getPos, open]);
  return (
    <NodeViewWrapper className="co-fold-block" data-expanded={open}>
      <button
        type="button"
        contentEditable={false}
        aria-expanded={open}
        aria-label={open ? "Recolher seção" : "Expandir seção"}
        onClick={() => expand(!open)}
      >
        <ChevronRight size={16} />
      </button>
      <NodeViewContent className="co-section-body" />
    </NodeViewWrapper>
  );
}
function OutlineBlock({ editor }: NodeViewProps) {
  const titles = useEditorState({
    editor,
    selector: ({ editor }) => {
      const list: { level: number; pos: number; title: string }[] = [];
      editor.state.doc.descendants((node, pos) => {
        if (node.type.name === "heading" && node.textContent.trim())
          list.push({ level: node.attrs.level, pos, title: node.textContent });
      });
      return list;
    },
  });
  return (
    <NodeViewWrapper contentEditable={false} className="co-page-outline">
      <strong>
        <ListTree size={16} /> Nesta página
      </strong>
      {!titles.length && <small>Os títulos da página vão aparecer aqui.</small>}
      {titles.map((t) => (
        <button
          key={t.pos}
          style={{ paddingLeft: (t.level - 1) * 15 + 4 }}
          onClick={() => {
            editor
              .chain()
              .focus()
              .setTextSelection(t.pos + 1)
              .run();
            requestAnimationFrame(() => {
              if (!editor.isDestroyed) {
                const target = editor.view.nodeDOM(t.pos);
                if (target instanceof HTMLElement)
                  target.scrollIntoView({ block: "center" });
              }
            });
          }}
        >
          {t.title}
        </button>
      ))}
    </NodeViewWrapper>
  );
}
export const Callout = Node.create({
  name: "pageCallout",
  priority: 110,
  addKeyboardShortcuts() {
    return {
      Enter: () => exitPageSection(this.editor, this.name),
      "Mod-Enter": () => exitPageSection(this.editor, this.name, true),
    };
  },
  group: "block",
  content: "block+",
  defining: true,
  addAttributes() {
    return {
      tone: {
        default: "info",
        parseHTML: (el) =>
          Object.hasOwn(tones, el.dataset.tone ?? "")
            ? el.dataset.tone
            : "info",
      },
    };
  },
  parseHTML() {
    return [{ tag: "aside[data-orgmap-callout]" }];
  },
  renderHTML({ node }) {
    return [
      "aside",
      { "data-orgmap-callout": "", "data-tone": node.attrs.tone },
      0,
    ];
  },
  addNodeView() {
    return ReactNodeViewRenderer(CalloutBlock);
  },
});
export const Fold = Node.create({
  name: "pageFold",
  priority: 110,
  addKeyboardShortcuts() {
    return {
      Enter: () => exitPageSection(this.editor, this.name),
      "Mod-Enter": () => exitPageSection(this.editor, this.name, true),
    };
  },
  group: "block",
  content: "paragraph block*",
  defining: true,
  parseHTML() {
    return [{ tag: "section[data-orgmap-fold]" }];
  },
  renderHTML() {
    return ["section", { "data-orgmap-fold": "" }, 0];
  },
  addNodeView() {
    return ReactNodeViewRenderer(FoldBlock);
  },
});
export const Outline = Node.create({
  name: "pageOutline",
  group: "block",
  atom: true,
  parseHTML() {
    return [{ tag: "nav[data-orgmap-outline]" }];
  },
  renderHTML() {
    return ["nav", { "data-orgmap-outline": "" }];
  },
  addNodeView() {
    return ReactNodeViewRenderer(OutlineBlock);
  },
});
