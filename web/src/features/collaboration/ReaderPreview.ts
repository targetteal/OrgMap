import type * as Y from "yjs";
import {
  summarizeDocument,
  type PagePreview,
} from "../../../../packages/content/page-preview";

// Bound to one board session. A mounted reader owns its summary until it closes.
export class ReaderPreview {
  private values = new Map<string, PagePreview>();
  private listeners = new Map<string, Set<(value: PagePreview) => void>>();

  observe(id: string, notify: (value: PagePreview) => void) {
    const group = this.listeners.get(id) ?? new Set();
    group.add(notify);
    this.listeners.set(id, group);
    notify(this.values.get(id) ?? { state: "loading" });
    return () => {
      group.delete(notify);
      if (!group.size) this.listeners.delete(id);
    };
  }

  attach(id: string, doc: Y.Doc) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const publish = (value: PagePreview) => {
      for (const notify of this.listeners.get(id) ?? []) notify(value);
    };
    const refresh = () => {
      timer = undefined;
      let value: PagePreview;
      try {
        value = summarizeDocument(doc);
      } catch {
        value = { state: "unavailable" };
      }
      this.values.set(id, value);
      publish(value);
    };
    const changed = () => {
      timer ??= setTimeout(refresh, 180);
    };
    doc.on("update", changed);
    refresh();
    return () => {
      doc.off("update", changed);
      clearTimeout(timer);
      this.values.delete(id);
      publish({ state: "loading" });
    };
  }
}
