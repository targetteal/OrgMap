import type { Doc } from "yjs";

// Each editor can finish its last write after the dialog has closed.
// A late acknowledgement must not clear a newer editor's pending changes.
type State = "saving" | "error" | "saved";
export function createRecordSaveState() {
  const pending = new Map<string, State>();
  const owners = new Map<string, symbol>();
  const listeners = new Set<() => void>();
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    snapshot(): State {
      for (const entry of pending.values())
        if (entry === "error") return "error";
      return pending.size ? "saving" : "saved";
    },
    editor(path: string) {
      const owner = Symbol();
      owners.set(path, owner);
      return (state: State) => {
        if (owners.get(path) !== owner || pending.get(path) === state) return;
        if (state === "saved") pending.delete(path);
        else pending.set(path, state);
        listeners.forEach((listener) => listener());
      };
    },
  };
}

const saves = new WeakMap<Doc, ReturnType<typeof createRecordSaveState>>();
export function recordSaves(root: Doc) {
  let store = saves.get(root);
  if (!store) {
    store = createRecordSaveState();
    saves.set(root, store);
  }
  return store;
}
