import { useContext, useEffect, useRef } from "react";
import { RecordContext, recordDepthLimit } from "./RecordContext";
import { uuid } from "./CollectionData";
import { paths } from "./metadata";

export function linkedRow(
  route: string,
  roomId: string,
  parent: string | undefined,
  collection: string,
) {
  const [page, query] = route.split("?");
  if (page !== paths.pages + "/" + roomId) return;
  const target = new URLSearchParams(query).get("record");
  if (!target || (parent && !target.startsWith(parent + "."))) return;
  const parts = target.split(".");
  if (
    parts.length % 2 ||
    parts.length > 2 * recordDepthLimit ||
    !parts.every((part) => uuid.test(part) && part === part.toLowerCase())
  )
    return;
  const offset = parent ? parent.split(".").length : 0;
  if (parts[offset] === collection.toLowerCase()) return parts[offset + 1];
}

// Each editor resolves only the next step after the server has authorized
// its body. Re-renders and incoming edits must not reopen a dismissed dialog.
export function useLinkedRecord(
  collection: string,
  root: HTMLElement | null,
  rows: { id: string }[] | undefined,
) {
  const scope = useContext(RecordContext);
  const route = scope?.context.path;
  const row =
    scope && route && linkedRow(route, scope.roomId, scope.path, collection);
  const jump = scope?.jump?.recordPath ? scope.jump : undefined;
  const handled = useRef<{ route?: string; jump?: typeof jump } | undefined>(
    undefined,
  );
  useEffect(() => {
    if (!row) {
      handled.current = undefined;
      return;
    }
    if (
      !root ||
      !rows ||
      (handled.current &&
        handled.current.route === route &&
        (!jump || handled.current.jump === jump))
    )
      return;
    handled.current = { route, jump };
    const matches = rows.filter((r) => r.id.toLowerCase() === row);
    if (matches.length !== 1) return;
    root.dispatchEvent(
      new CustomEvent("orgmap:locate-row", { detail: matches[0].id }),
    );
  }, [root, route, row, rows, jump]);
  return row && rows && !rows.some((r) => r.id.toLowerCase() === row)
    ? row
    : undefined;
}
