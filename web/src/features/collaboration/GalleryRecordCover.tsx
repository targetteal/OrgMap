import { useContext, useEffect, useRef, useState, type RefObject } from "react";
import { RecordContext, recordPath } from "./RecordContext";
import { useRelations } from "./CollectionRelations";
import type { Row } from "./CollectionData";
import { service } from "./model";
import { onRecordChange } from "./RecordSignals";

type Preview = { excerpt?:string; cover?: string; position?: string; icon?: string };

export function useGalleryRecordCover(anchor: RefObject<HTMLElement | null>, row: Row, enabled: boolean, content=false) {
  const record = useContext(RecordContext);
  const { id } = useRelations();
  const context = record?.context;
  const room = row.pageId && record?.rooms.find(item => item.id === row.pageId && item.kind === "page");
  const nested = record && recordPath(record.path, id, row.id);
  const url = !record || !enabled ? "" : row.pageId
    ? room ? "/rooms/" + room.id + "/page-cover"+(content?"?part=content":"") : ""
    : nested ? "/rooms/" + record.roomId + "/records/" + nested + "?preview="+(content?"content":"cover") : "";
  const key = context && url ? [
    context.organizationId, context.bootstrap.membership.id, context.bootstrap.authorizationRevision, url,
  ].join(":") : "";
  const [result, setResult] = useState<{ key: string; preview: Preview }>();
  const latest = useRef(context);
  latest.current = context;
  const root = record?.rootDoc;
  useEffect(() => {
    if (!anchor.current || !key || !root) return;
    let visible = false;
    let request: AbortController | undefined;
    let timer: ReturnType<typeof setTimeout>;
    async function read() {
      if (!visible || !latest.current) return;
      request?.abort();
      const controller = new AbortController();
      request = controller;
      try {
        const preview = await service(latest.current).get<Preview>(url, controller.signal);
        if (!controller.signal.aborted) setResult({ key, preview });
      } catch {
        if (!controller.signal.aborted) setResult(undefined);
      }
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) void read();
      else request?.abort();
    }, { rootMargin: "180px" });
    observer.observe(anchor.current);
    const stop = onRecordChange(root, () => {
      clearTimeout(timer);
      timer = setTimeout(read, 180);
    });
    return () => {
      observer.disconnect();
      stop();
      clearTimeout(timer);
      request?.abort();
    };
  }, [anchor, key, root, url]);
  return result?.key === key ? result.preview : undefined;
}
