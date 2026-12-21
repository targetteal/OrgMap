import { useEffect, useRef, useState } from "react";
import type { FeatureContext } from "../../feature-contract";
import { service, type Room } from "./model";
type LinkSource = Room & { hits?: { cardId: string; frame?: string }[] };
type Result = { sources: LinkSource[]; after?: string };
export function useBacklinks(
  context: FeatureContext,
  room: Pick<Room, "id">,
  viaPage?: string,
) {
  const operation = useRef<AbortController>(null);
  const [sources, show] = useState<LinkSource[]>([]),
    [busy, setBusy] = useState(false),
    [error, report] = useState(false),
    [after, cursor] = useState<string>();
  useEffect(() => () => operation.current?.abort(), [room.id, viaPage]);
  async function load(start?: string) {
    operation.current?.abort();
    const controller = new AbortController();
    operation.current = controller;
    setBusy(true);
    report(false);
    if (!start) {
      show([]);
      cursor(undefined);
    }
    try {
      let next = start;
      const results: LinkSource[] = [];
      for (let i = 0; i < 3; i++) {
        const query = new URLSearchParams();
        if (viaPage) query.set("viaPage", viaPage);
        if (next) query.set("after", next);
        const page: Result = await service(context).get<Result>(
          "/rooms/" + room.id + "/backlinks" + (query.size ? "?" + query : ""),
          controller.signal,
        );
        if (controller.signal.aborted) return;
        results.push(...page.sources);
        next = page.after;
        if (!next) break;
      }
      show((old) => (start ? [...old, ...results] : results));
      cursor(next);
    } catch {
      if (!controller.signal.aborted) {
        report(true);
        show([]);
        cursor(undefined);
      }
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  function reset() {
    operation.current?.abort();
    show([]);
    cursor(undefined);
    setBusy(false);
    report(false);
  }
  return { sources, busy, error, after, load, reset };
}
