import { useEffect } from "react";
import type { Editor } from "@tiptap/core";
import {
  absolutePositionToRelativePosition,
  relativePositionToAbsolutePosition,
  ySyncPluginKey,
} from "@tiptap/y-tiptap";
import * as Y from "yjs";

// One-time handoff on a same-tab reload. No draft text, URL or title.
export function usePageCaret(editor: Editor | null, scope: string | undefined) {
  useEffect(() => {
    if (
      !scope ||
      !editor ||
      editor.isDestroyed ||
      typeof window === "undefined"
    )
      return;
    const key = "orgmap.pageCaret";
    const host = editor.view.dom;
    const save = () => {
      if (
        editor.isDestroyed ||
        !editor.view.hasFocus() ||
        !editor.isEditable ||
        !editor.state.selection.empty
      )
        return;
      const binding = ySyncPluginKey.getState(editor.state)?.binding;
      if (!binding) return;
      try {
        const pos = absolutePositionToRelativePosition(
          editor.state.selection.head,
          binding.type,
          binding.mapping,
        );
        sessionStorage.setItem(
          key,
          JSON.stringify({
            scope,
            when: Date.now(),
            bytes: Array.from(Y.encodeRelativePosition(pos)),
          }),
        );
      } catch {
        /* Storage may be unavailable. */
      }
    };
    window.addEventListener("pagehide", save);
    const frame = requestAnimationFrame(() => {
      if (editor.isDestroyed || !host.isConnected || !editor.isEditable) return;
      try {
        const raw = sessionStorage.getItem(key);
        if (!raw) return;
        sessionStorage.removeItem(key);
        if (
          raw.length > 1024 ||
          performance.getEntriesByType("navigation")[0]?.toJSON().type !==
            "reload" ||
          window.matchMedia("(pointer: coarse)").matches
        )
          return;
        const value = JSON.parse(raw);
        if (
          value.scope !== scope ||
          !Number.isFinite(value.when) ||
          Math.abs(Date.now() - value.when) > 30000 ||
          !Array.isArray(value.bytes)
        )
          return;
        if (
          document.activeElement !== document.body ||
          document.querySelector("dialog[open]")
        )
          return;
        const binding = ySyncPluginKey.getState(editor.state)?.binding;
        if (!binding) return;
        const pos = relativePositionToAbsolutePosition(
          binding.doc,
          binding.type,
          Y.decodeRelativePosition(Uint8Array.from(value.bytes)),
          binding.mapping,
        );
        if (pos === null || !editor.state.doc.resolve(pos).parent.inlineContent)
          return;
        editor.commands.setTextSelection(pos);
        editor.view.focus();
        editor.view.dispatch(editor.state.tr.scrollIntoView());
      } catch {
        /* A deleted anchor should leave the document in reading mode. */
      }
    });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pagehide", save);
    };
  }, [editor, scope]);
}
