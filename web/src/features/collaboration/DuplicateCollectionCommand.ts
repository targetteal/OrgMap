export type DuplicateResult = { id: string; records: number };
export class UnsavedCollectionError extends Error {}
export function definitiveDuplicateError(cause: unknown) {
  const code = (cause as { code?: string } | null)?.code;
  return (
    !!code &&
    [
      "DOMAIN_INVARIANT",
      "RESOURCE_NOT_FOUND",
      "MODULE_DISABLED",
      "ACTION_DENIED",
      "INVALID_REQUEST",
    ].includes(code)
  );
}

// One command retains its key until a confirmed response. A lost response may
// already have created the copy; replaying it must never create another one.
export function duplicateCollectionCommand(options: {
  collectionId: string;
  parentPath?: string;
  acknowledged: () => Promise<boolean>;
  saved: () => boolean;
  current: () => boolean;
  post: (
    body: { collectionId: string; parentPath?: string },
    key: string,
  ) => Promise<DuplicateResult>;
}) {
  let key: string | undefined;
  let flight: Promise<DuplicateResult | undefined> | undefined;
  return {
    execute() {
      if (flight) return flight;
      flight = (async () => {
        if (!(await options.acknowledged()) || !options.saved())
          throw new UnsavedCollectionError();
        if (!options.current()) return;
        key ??= crypto.randomUUID();
        let result: DuplicateResult;
        try {
          result = await options.post(
            {
              collectionId: options.collectionId,
              ...(options.parentPath ? { parentPath: options.parentPath } : {}),
            },
            key,
          );
        } catch (cause) {
          if (definitiveDuplicateError(cause)) key = undefined;
          throw cause;
        }
        if (
          !/^[0-9a-f-]{36}$/i.test(result.id) ||
          !Number.isInteger(result.records) ||
          result.records < 0
        )
          throw Error("INVALID_RESPONSE");
        key = undefined;
        return options.current() ? result : undefined;
      })().finally(() => {
        flight = undefined;
      });
      return flight;
    },
  };
}

export function focusCollectionCopy(
  editor: HTMLElement,
  id: string,
  focused?: () => void,
) {
  const focus = () => {
    if (!editor.isConnected) return false;
    const title = [
      ...editor.querySelectorAll<HTMLElement>("[data-search-collection]"),
    ]
      .find((element) => element.dataset.searchCollection === id)
      ?.querySelector<HTMLInputElement>(".collab-collection-title");
    if (!title) return false;
    title.focus({ preventScroll: true });
    title.scrollIntoView?.({ block: "center", behavior: "smooth" });
    focused?.();
    return true;
  };
  if (focus()) return () => {};
  const observer = new MutationObserver(() => {
    if (focus() || !editor.isConnected) observer.disconnect();
  });
  observer.observe(editor, { childList: true, subtree: true });
  return () => observer.disconnect();
}
