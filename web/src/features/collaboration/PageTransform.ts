import type { Editor } from "@tiptap/core";
import { Fragment, type Node } from "@tiptap/pm/model";
import { TextSelection } from "@tiptap/pm/state";
import { yUndoPluginKey } from "@tiptap/y-tiptap";

type Range = { doc: Node; index: number; count: number };
const types = [
  ["text", "Texto"],
  ["1", "Título 1"],
  ["2", "Título 2"],
  ["3", "Título 3"],
  ["4", "Título 4"],
  ["5", "Título 5"],
  ["6", "Título 6"],
  ["fold", "Seção recolhível"],
  ["code", "Código"],
  ["ordered", "Lista numerada"],
  ["quote", "Citação"],
  ["bullet", "Lista com marcadores"],
  ["task", "Lista de tarefas"],
  ["callout", "Destaque"],
] as const;
const lists = {
  ordered: "orderedList",
  bullet: "bulletList",
  task: "taskList",
};
const wrappers = {
  fold: "pageFold",
  quote: "blockquote",
  callout: "pageCallout",
};
const prose = (n: Node) =>
  n.type.name === "paragraph" || n.type.name === "heading";

// Flatten only structures that can be rebuilt without dropping nested blocks,
// completed tasks, custom numbering, or the tone of a callout.
function lines({ doc, index, count }: Range) {
  if (
    !Number.isInteger(index) ||
    !Number.isInteger(count) ||
    index < 0 ||
    count < 1 ||
    index + count > doc.childCount
  )
    return;
  const result: Node[] = [];
  for (let i = index; i < index + count; i++) {
    const block = doc.child(i);
    const name = block.type.name;
    if (prose(block)) result.push(block);
    else if (Object.values(wrappers).includes(name)) {
      if (name === "pageCallout" && block.attrs.tone !== "info") return;
      if (!block.content.content.every(prose)) return;
      result.push(...block.content.content);
    } else if (Object.values(lists).includes(name)) {
      if (
        name === "orderedList" &&
        (block.attrs.start !== 1 || block.attrs.type)
      )
        return;
      for (const item of block.content.content) {
        if (
          item.attrs.checked ||
          item.childCount !== 1 ||
          !prose(item.firstChild!)
        )
          return;
        result.push(item.firstChild!);
      }
    } else return;
  }
  return result.length ? result : undefined;
}
export function transformOptions(target: Range) {
  const source = lines(target);
  if (!source) return [];
  return types.filter(([kind]) => {
    if (kind === "code")
      return source.every((n) =>
        n.content.content.every((child) => child.isText && !child.marks.length),
      );
    if (kind === "fold") return source[0].type.name === "paragraph";
    return true;
  });
}

export function transformRestriction({ doc, index, count }: Range) {
  for (let i = index; i < index + count; i++) {
    const block = doc.child(i);
    if (
      block.type.name === "taskList" &&
      block.content.content.some((item) => item.attrs.checked)
    )
      return "A conversão apagaria o estado das tarefas concluídas.";
    if (
      block.type.name === "orderedList" &&
      (block.attrs.start !== 1 || block.attrs.type)
    )
      return "A conversão apagaria a numeração personalizada.";
    if (block.type.name === "pageCallout" && block.attrs.tone !== "info")
      return "A conversão apagaria o tipo de destaque.";
  }
  return count > 1
    ? "Esta seleção combina blocos que não podem ser transformados juntos."
    : undefined;
}

function positions(content: Fragment, start: number) {
  const offsets: number[] = [];
  content.descendants((node, pos) => {
    if (node.isTextblock) offsets.push(start + pos + 1);
    return !node.isTextblock;
  });
  return offsets;
}

export function transformBlocks(editor: Editor, target: Range, kind: string) {
  if (
    editor.isDestroyed ||
    !editor.isEditable ||
    editor.view.composing ||
    editor.state.doc !== target.doc
  )
    return false;
  const source = lines(target);
  if (!source || !transformOptions(target).some(([key]) => key === kind))
    return false;
  const { doc, index, count } = target;
  const { state, view } = editor;
  const { nodes } = state.schema;
  const paragraph = (line: Node) =>
    line.type === nodes.paragraph
      ? line
      : nodes.paragraph.createChecked(line.attrs, line.content);
  let result: Node[];
  if (Object.hasOwn(lists, kind)) {
    const item = kind === "task" ? nodes.taskItem : nodes.listItem;
    result = [
      nodes[lists[kind as keyof typeof lists]].createChecked(
        null,
        source.map((line) => item.createChecked(null, paragraph(line))),
      ),
    ];
  } else if (Object.hasOwn(wrappers, kind)) {
    result = [
      nodes[wrappers[kind as keyof typeof wrappers]].createChecked(
        null,
        source,
      ),
    ];
  } else if (kind === "text") result = source.map(paragraph);
  else if (kind === "code")
    result = source.map((line) =>
      nodes.codeBlock.createChecked(null, line.content),
    );
  else
    result = source.map((line) =>
      nodes.heading.createChecked({ ...line.attrs, level: Number(kind) }, line.content),
    );
  const start = doc.resolve(0).posAtIndex(index),
    end = doc.resolve(0).posAtIndex(index + count);
  const before = doc.content.cut(start, end),
    after = Fragment.fromArray(result);
  if (before.eq(after)) {
    view.focus();
    return true;
  }
  if (!doc.canReplace(index, index + count, after)) return false;
  const tr = state.tr.replaceWith(start, end, after);
  const old = positions(before, start),
    next = positions(after, start);
  if (!next.length || old.length !== next.length) return false;
  function map(pos: number) {
    const i = old.findIndex(
      (base, i) => pos >= base && pos <= base + source![i].content.size,
    );
    return i < 0 ? undefined : next[i] + pos - old[i];
  }
  const anchor = map(state.selection.anchor),
    head = map(state.selection.head);
  tr.setSelection(
    anchor === undefined || head === undefined
      ? TextSelection.create(tr.doc, next[0])
      : TextSelection.create(tr.doc, anchor, head),
  );
  const undo = yUndoPluginKey.getState(state)?.undoManager;
  undo?.stopCapturing();
  view.dispatch(tr.scrollIntoView());
  undo?.stopCapturing();
  view.focus();
  return editor.state.doc !== state.doc;
}
