import type { Editor } from "@tiptap/core";
import { initProseMirrorDoc, updateYFragment } from "@tiptap/y-tiptap";
import * as Y from "yjs";
import {
  reviewRoot,
  readReview,
} from "../../../../packages/contracts/page-review";
import { encode } from "./model";

// Keep a rejected operation out of the editor and its durable offline outbox.
// A private Yjs client produces one delta for the decision and its text change.
export function preparePageDecision(
  doc: Y.Doc,
  editor: Editor,
  author: string,
  thread: string,
  kind: "accept" | "reject",
  replacement?: { from: number; to: number; text: string; imageId?: string },
) {
  const copy = new Y.Doc();
  try {
    Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc));
    const before = Y.encodeStateVector(copy);
    const raw = JSON.stringify({
      author,
      thread,
      kind,
      time: Date.now(),
      text: "",
      quote: "",
      start: "",
      end: "",
    });
    if (!readReview(raw)) throw new Error("invalid review");
    if (kind === "accept") {
      if (!replacement) throw new Error("missing proposal");
      const fragment = copy.getXmlFragment("default");
      const initial = initProseMirrorDoc(fragment, editor.schema);
      if (!initial.doc.eq(editor.state.doc)) throw new Error("editor changed");
      const { text, from, to } = replacement;
      // Inherit marks at the proposal, never those pending at the reviewer's
      // cursor. The live editor keeps its typing preferences.
      const tr = editor.state.tr.setStoredMarks(null);
      if (replacement.imageId) {
        const image = initial.doc.nodeAt(from);
        if (
          image?.type.name !== "pageImage" ||
          image.attrs.imageId !== replacement.imageId ||
          text.length > 1000
        )
          throw Error("image changed");
        tr.setNodeMarkup(from, undefined, {
          ...image.attrs,
          caption: text || null,
        });
      } else {
        const lines = text.split("\n");
        tr.insertText(lines[0], from, to);
        let cursor = from + lines[0].length;
        for (const line of lines.slice(1)) {
          if (tr.doc.resolve(cursor).parent.type.spec.code) {
            tr.insertText("\n", cursor);
            cursor++;
          } else {
            tr.split(cursor);
            cursor += 2;
          }
          if (line) tr.insertText(line, cursor);
          cursor += line.length;
        }
      }
      const next = tr.doc;
      updateYFragment(copy, fragment, next, initial.meta);
      if (!initProseMirrorDoc(fragment, editor.schema).doc.eq(next))
        throw new Error("incompatible content");
    }
    const key = crypto.randomUUID();
    copy.getMap(reviewRoot).set(key, raw);
    const bytes = Y.encodeStateAsUpdate(copy, before);
    return {
      key,
      update: encode(bytes),
      apply: () => Y.applyUpdate(doc, bytes, "remote"),
    };
  } finally {
    copy.destroy();
  }
}
