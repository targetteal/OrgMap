import { useLayoutEffect, useState } from "react";
import type { Editor } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import type { Doc, Transaction, XmlFragment } from "yjs";
import "./PageRecovery.css";

// A Yjs move removes the old XML element. Concurrent edits to that element
// may merge into a tombstone. Keep the local rich block until explicit review.
export function watchPageEdits(
  doc: Doc,
  editor: Editor,
  recover: (blocks: Node[]) => void,
) {
  const fragment = doc.getXmlFragment("default");
  type Element = ReturnType<XmlFragment["toArray"]>[number];
  const edited = new WeakSet<Element>();
  let order = fragment.toArray();
  let previous: Node | undefined;
  let disposed = false;
  const record: Parameters<XmlFragment["observeDeep"]>[0] = (
    events,
    transaction,
  ) => {
    if (!transaction.local || transaction.origin === "remote") return;
    for (const e of events) {
      const index = e.path[0];
      if (typeof index === "number" && index < fragment.length)
        edited.add(fragment.get(index));
    }
  };
  function capture(transaction: Transaction) {
    previous =
      transaction.origin === "remote" && !editor.isDestroyed
        ? editor.state.doc
        : undefined;
  }
  // Only a structural change to the top-level fragment can remove a block.
  // Avoid scanning the page for each remote keystroke.
  const review: Parameters<XmlFragment["observe"]>[0] = (_, transaction) => {
    const oldOrder = order;
    order = fragment.toArray();
    if (
      transaction.origin !== "remote" ||
      !previous ||
      previous.childCount !== oldOrder.length
    )
      return;
    const live = new Set(order);
    const removed: Node[] = [];
    for (let i = 0; i < oldOrder.length; i++) {
      if (edited.has(oldOrder[i]) && !live.has(oldOrder[i])) {
        const block = previous.child(i);
        if (block.textContent.trim()) removed.push(block);
      }
    }
    if (!removed.length) return;
    queueMicrotask(() => {
      if (disposed || editor.isDestroyed) return;
      const missing = removed.filter(
        (block) =>
          !editor.state.doc.content.content.some((current) =>
            current.eq(block),
          ),
      );
      if (missing.length) recover(missing);
    });
  };
  fragment.observeDeep(record);
  doc.on("beforeTransaction", capture);
  fragment.observe(review);
  return () => {
    disposed = true;
    doc.off("beforeTransaction", capture);
    fragment.unobserve(review);
    fragment.unobserveDeep(record);
  };
}

export function PageRecovery({
  doc,
  editor,
  onReview,
}: {
  doc: Doc;
  editor: Editor;
  onReview?: (pending: boolean) => void;
}) {
  const [copies, setCopies] = useState<Node[]>([]);
  const [reviewing, review] = useState(false);
  useLayoutEffect(
    () =>
      watchPageEdits(doc, editor, (blocks) =>
        setCopies((list) => [...list, ...blocks]),
      ),
    [doc, editor],
  );
  const block = copies[0];
  useLayoutEffect(() => {
    if (!block) return;
    onReview?.(true);
    return () => onReview?.(false);
  }, [!!block, onReview]);
  if (!block) return null;
  function next() {
    setCopies((list) => list.slice(1));
    review(false);
  }
  function restore() {
    if (editor.isDestroyed || !editor.isEditable || editor.view.composing)
      return;
    const { state, view } = editor;
    if (!state.doc.content.content.some((current) => current.eq(block))) {
      const tr = state.tr.insert(state.doc.content.size, block);
      view.dispatch(tr);
      if (!editor.state.doc.lastChild?.eq(block)) return;
    }
    next();
  }
  return (
    <section className="pg-recover" aria-label="Revisar alterações locais">
      <div>
        <strong role="status">
          {copies.length === 1
            ? "Um bloco que você editou saiu da página"
            : copies.length + " blocos editados saíram da página"}
        </strong>
        <button
          type="button"
          aria-expanded={reviewing}
          onClick={() => review(!reviewing)}
        >
          {reviewing ? "Recolher" : "Revisar cópia"}
        </button>
      </div>
      {reviewing && (
        <>
          <p>
            Esta versão só está disponível enquanto a página estiver aberta.
            Confira o texto antes de guardar uma cópia no fim da página.
          </p>
          <blockquote>
            {block.textBetween(0, block.content.size, "\n")}
          </blockquote>
          <div>
            <button type="button" onClick={next}>
              Descartar cópia
            </button>
            <button type="button" onClick={restore}>
              Adicionar ao fim
            </button>
          </div>
        </>
      )}
    </section>
  );
}
