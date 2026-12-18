import { useLayoutEffect, useRef, type RefObject } from "react";
import * as Y from "yjs";

export function anchorSelection(
  text: Y.Text,
  start: number,
  end: number,
  direction: HTMLTextAreaElement["selectionDirection"],
) {
  // Keep the selected characters, excluding text added at either boundary.
  // A collapsed caret needs the same side at both ends.
  const from = Y.createRelativePositionFromTypeIndex(text, start, 0);
  const to =
    start === end ? from : Y.createRelativePositionFromTypeIndex(text, end, -1);
  return () => {
    if (!text.doc) return;
    const a = Y.createAbsolutePositionFromRelativePosition(from, text.doc);
    const b = Y.createAbsolutePositionFromRelativePosition(to, text.doc);
    if (a?.type !== text || b?.type !== text) return;
    return { start: a.index, end: Math.max(a.index, b.index), direction };
  };
}

// One listener per board. React updates the controlled textarea after the
// Yjs transaction and the browser would normally move its caret to the end.
export function useBoardNoteSelection(
  doc: Y.Doc,
  viewport: RefObject<HTMLElement | null>,
  cards: Y.Map<Y.Map<unknown>>,
) {
  const pending = useRef<(() => void) | undefined>(undefined);
  useLayoutEffect(() => {
    function capture(transaction: Y.Transaction) {
      if (transaction.local) {
        pending.current = undefined;
        return;
      }
      const input = document.activeElement;
      if (
        !(input instanceof HTMLTextAreaElement) ||
        !viewport.current?.contains(input)
      )
        return;
      const id = input.closest<HTMLElement>("[data-connector-card]")?.dataset
        .connectorCard;
      const text = id && cards.get(id)?.get("body");
      if (!(text instanceof Y.Text) || !id || input.value !== text.toString())
        return;
      const previous = input.value;
      const restore = anchorSelection(
        text,
        input.selectionStart,
        input.selectionEnd,
        input.selectionDirection,
      );
      pending.current = () => {
        if (
          input !== document.activeElement ||
          cards.get(id)?.get("body") !== text ||
          input.value === previous ||
          input.value !== text.toString()
        )
          return;
        const next = restore();
        if (next) input.setSelectionRange(next.start, next.end, next.direction);
      };
    }
    doc.on("beforeTransaction", capture);
    return () => {
      pending.current = undefined;
      doc.off("beforeTransaction", capture);
    };
  }, [doc, viewport, cards]);
  useLayoutEffect(() => {
    pending.current?.();
    pending.current = undefined;
  });
}
