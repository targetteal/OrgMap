import type { Editor } from "@tiptap/core";
import { Selection, type EditorState } from "@tiptap/pm/state";
import { StepMap } from "@tiptap/pm/transform";

export function activeColumnBlock({ selection }: EditorState) {
  const { $from, $to } = selection;
  for (let depth = $from.depth; depth >= 2; --depth) {
    if ($from.node(depth).type.name !== "pageColumn") continue;
    if (!$to.sameParent($from) && $to.pos > $from.end(depth)) return;
    const from = $from.posAtIndex($from.index(depth), depth);
    const node = $from.doc.nodeAt(from);
    if (
      !node ||
      $to.pos > from + node.nodeSize ||
      (node.type.name === "paragraph" && !node.content.size)
    )
      return;
    return {
      grid: $from.before(depth - 1),
      column: $from.index(depth - 1),
      from,
      node,
      alone: $from.node(depth).childCount === 1,
    };
  }
}

// A single transaction keeps marks, object references and the local cursor.
export function columnMove(state: EditorState, target: number) {
  const block = activeColumnBlock(state);
  if (!block || !Number.isInteger(target) || target === block.column) return;
  const grid = state.doc.nodeAt(block.grid)!;
  if (target < 0 || target >= grid.childCount) return;
  const column = grid.child(target);
  const start = state.doc.resolve(block.grid + 1).posAtIndex(target) + 1;
  const empty =
    column.childCount === 1 &&
    column.firstChild?.type.name === "paragraph" &&
    !column.firstChild.content.size;
  const tr = state.tr;
  const end = block.from + block.node.nodeSize;
  if (block.alone)
    tr.replaceWith(block.from, end, state.schema.nodes.paragraph.create());
  else tr.delete(block.from, end);
  const destination = tr.mapping.map(start + (empty ? 0 : column.content.size));
  tr.replaceWith(
    destination,
    destination + (empty ? column.content.size : 0),
    block.node,
  );
  const selection = state.selection.map(
    tr.doc,
    StepMap.offset(destination - block.from),
  );
  tr.setSelection(
    selection.from >= destination
      ? selection
      : Selection.near(tr.doc.resolve(destination)),
  );
  return tr.scrollIntoView();
}

export function moveToColumn(editor: Editor, target: number) {
  if (editor.isDestroyed || !editor.isEditable || editor.view.composing)
    return false;
  const tr = columnMove(editor.state, target);
  if (!tr) return false;
  editor.view.dispatch(tr);
  editor.view.focus();
  return true;
}
