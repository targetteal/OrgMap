import { ReaderPreview } from "./ReaderPreview";
// One multiplexed subscription per open board. Never join the underlying page's presence.
export class PreviewWatch {
  readonly reader = new ReaderPreview();
  private listeners = new Map<string, Set<() => void>>();
  private searches = new Map<(changed: string[]) => void, Set<string>>();
  observeSearch(ids: string[], refresh: (changed: string[]) => void) {
    const before = this.query;
    this.searches.set(refresh, new Set(ids));
    if (before !== this.query) this.changed?.();
    return () => {
      const previous = this.query;
      this.searches.delete(refresh);
      if (previous !== this.query) this.changed?.();
    };
  }
  changed?: () => void;
  get query() {
    const ids = Array.from(
      new Set([
        ...this.listeners.keys(),
        ...Array.from(this.searches.values()).flatMap((s) => [...s]),
      ]),
    )
      .slice(0, 96)
      .sort();
    return ids.length ? "?watch=" + ids.join(",") : "";
  }
  observe(id: string, refresh: () => void) {
    const listeners = this.listeners.get(id) ?? new Set<() => void>();
    this.listeners.set(id, listeners);
    listeners.add(refresh);
    if (listeners.size === 1) this.changed?.();
    return () => {
      if (!listeners.delete(refresh) || listeners.size) return;
      this.listeners.delete(id);
      this.changed?.();
    };
  }
  invalidate(ids: string[]) {
    for (const [refresh, watched] of this.searches) {
      const changed = [...new Set(ids)].filter((id) => watched.has(id));
      if (changed.length) refresh(changed);
    }
    // Cards for the same page share one in-flight read.
    for (const id of new Set(ids))
      this.listeners.get(id)?.values().next().value?.();
  }
}
