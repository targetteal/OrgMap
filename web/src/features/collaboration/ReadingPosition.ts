import * as Y from "yjs";
import type { MutableRefObject } from "react";
export type ReadingPosition = {
  top: number;
  anchor?: Y.RelativePosition;
  offset?: number;
};
export type ReadingPort = {
  saved?: ReadingPosition;
  capture: MutableRefObject<(() => ReadingPosition | undefined) | null>;
};
export function capturePosition(doc: Y.Doc, root: HTMLElement) {
  const view = root.closest<HTMLElement>(".co-scroll");
  if (!view) return;
  const top = view.scrollTop;
  if (!top) return { top };
  const boundary = view.getBoundingClientRect().top;
  const children = Array.from(root.children);
  const index = children.findIndex(
    (node) => node.getBoundingClientRect().bottom > boundary,
  );
  const fragment = doc.getXmlFragment("default");
  if (
    index < 0 ||
    index >= fragment.length ||
    fragment.length !== children.length
  )
    return { top };
  return {
    top,
    anchor: Y.createRelativePositionFromTypeIndex(fragment, index),
    offset: children[index].getBoundingClientRect().top - boundary,
  };
}
export function restorePosition(
  doc: Y.Doc,
  root: HTMLElement,
  saved: ReadingPosition,
) {
  const view = root.closest<HTMLElement>(".co-scroll");
  if (!view) return;
  const block =
    saved.anchor &&
    Y.createAbsolutePositionFromRelativePosition(saved.anchor, doc);
  const node =
    block &&
    block.type === doc.getXmlFragment("default") &&
    root.children.item(block.index);
  if (node && saved.offset !== undefined) {
    view.scrollTop +=
      node.getBoundingClientRect().top -
      view.getBoundingClientRect().top -
      saved.offset;
  } else view.scrollTop = saved.top;
}
