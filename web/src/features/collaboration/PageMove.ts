import { yUndoPluginKey } from "@tiptap/y-tiptap";
import type { Editor } from "@tiptap/core";
import { NodeSelection, Selection, type EditorState } from "@tiptap/pm/state";
import { collectionNode } from "./CollectionData";
import { Fragment } from "@tiptap/pm/model";
import { StepMap } from "@tiptap/pm/transform";

export function blockIndex(state: EditorState) {
  const { $from, $to } = state.selection;
  const index = $from.index(0);
  if (!(state.selection instanceof NodeSelection) && $to.index(0) !== index)
    return -1;
  return index < state.doc.childCount ? index : -1;
}

// A partial text selection acts on the complete top-level blocks it touches.
export function selectedBlocks(state: EditorState, hit?: number) {
  const { $from, $to } = state.selection;
  const first = $from.index(0);
  const last = Math.min(
    state.doc.childCount - 1,
    $to.index(0) - ($to.depth === 0 && $to.pos > $from.pos ? 1 : 0),
  );
  if (hit !== undefined && (hit < first || hit > last))
    return { index: hit, count: 1 };
  return { index: first, count: Math.max(1, last - first + 1) };
}

export function canDuplicate(
  doc: EditorState["doc"],
  index: number,
  count: number,
) {
  if (
    !Number.isInteger(index) ||
    !Number.isInteger(count) ||
    index < 0 ||
    count < 1 ||
    index + count > doc.childCount
  )
    return false;
  // Databases have their own transactional copy path. Reusing the node
  // would introduce two owners of the same collection ID.
  let safe = true;
  for (let i = index; i < index + count && safe; i++) {
    const node = doc.child(i);
    if (node.type.name === collectionNode) return false;
    node.descendants((child) => {
      if (child.type.name === collectionNode) safe = false;
      return safe;
    });
  }
  return safe;
}

export function duplicatePageBlocks(editor: Editor, index: number, count = 1) {
  if (editor.isDestroyed || !editor.isEditable || editor.view.composing)
    return false;
  const { state } = editor;
  const { doc } = state;
  if (!canDuplicate(doc, index, count)) return false;
  const start = doc.resolve(0).posAtIndex(index);
  const end = doc.resolve(0).posAtIndex(index + count);
  // A duplicate needs new node objects. The Yjs binding associates each
  // existing ProseMirror node with its own position in the shared document.
  const copy = Fragment.fromJSON(
    state.schema,
    doc.content.cut(start, end).toJSON(),
  );
  const tr = state.tr.insert(end, copy);
  copy.descendants((node,pos)=>{
    if(node.type.name==="pageImage")tr.setNodeMarkup(end+pos,undefined,{...node.attrs,imageId:crypto.randomUUID()});
  });
  return commit(editor, tr, start, end, end);
}
function commit(
  editor: Editor,
  tr: EditorState["tr"],
  start: number,
  end: number,
  destination: number,
) {
  const { state, view } = editor;
  const { selection } = state;
  if (tr.doc.eq(state.doc)) return false;
  const local = selection.from >= start && selection.to <= end;
  tr.setSelection(
    local
      ? selection.map(tr.doc, StepMap.offset(destination - start))
      : Selection.near(tr.doc.resolve(destination)),
  );
  const undo = yUndoPluginKey.getState(state)?.undoManager;
  undo?.stopCapturing();
  view.dispatch(tr.scrollIntoView());
  const applied = editor.state.doc !== state.doc;
  if (applied) view.focus();
  undo?.stopCapturing();
  return applied;
}

export function moveBlock(editor: Editor, direction: -1 | 1) {
  const { index, count } = selectedBlocks(editor.state);
  return movePageBlock(editor, index, index + direction, count);
}

// Both indices refer to top-level blocks. toIndex is the final index after
// removal, so dropping the first block at the end means childCount - 1.
export function movePageBlock(
  editor: Editor,
  fromIndex: number,
  toIndex: number,
  count = 1,
): boolean {
  if (editor.isDestroyed || !editor.isEditable || editor.view.composing)
    return false;
  const { state } = editor;
  const { doc } = state;
  if (
    !Number.isInteger(count) ||
    count < 1 ||
    fromIndex === toIndex ||
    ![fromIndex, toIndex].every(
      (i) => Number.isInteger(i) && i >= 0 && i + count <= doc.childCount,
    )
  )
    return false;
  const start = doc.resolve(0).posAtIndex(fromIndex);
  const end = doc.resolve(0).posAtIndex(fromIndex + count);
  const tr = state.tr.delete(start, end);
  const destination = tr.doc.resolve(0).posAtIndex(toIndex);
  tr.insert(destination, doc.content.cut(start, end));
  return commit(editor, tr, start, end, destination);
}
