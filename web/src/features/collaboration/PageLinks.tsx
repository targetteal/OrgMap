import { referenceNode } from "./reference";
import { ArrowDownLeft, ArrowUpRight, FileText } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import * as Y from "yjs";
import { pagePropertiesRoot } from "../../../../packages/contracts/page-properties";
import type { PageProps } from "./PageReferences";
import { usePageCitations } from "./PageCitations";
import "./PageLinks.css";

type Props = Required<
  Pick<PageProps, "doc" | "context" | "roomId" | "rooms" | "open">
>;

export function pageTargets(doc: Y.Doc) {
  const ids = new Set<string>();
  function add(id: unknown) {
    if (typeof id === "string" && id) ids.add(id.toLowerCase());
  }
  for (const field of doc.getMap<Y.Map<string>>(pagePropertiesRoot).values()) {
    if (field instanceof Y.Map && field.get("kind") === "page")
      add(field.get("value"));
  }
  for (const node of doc
    .getXmlFragment("default")
    .createTreeWalker(() => true)) {
    if (node instanceof Y.XmlElement && node.nodeName === referenceNode)
      add(node.getAttribute("roomId"));
  }
  return Array.from(ids);
}

export function PageLinks({ doc, roomId, rooms, context, open }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const [visible, show] = useState(false);
  const { sources, load, after, busy, error } = usePageCitations(
    context,
    roomId,
    visible,
  );
  const [targets, setTargets] = useState<string[]>([]);
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined" || !host.current) return;
    const observer = new IntersectionObserver(
      ([entry]) => show(entry.isIntersecting),
      { rootMargin: "120px" },
    );
    observer.observe(host.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!visible) return;
    let timer: number | undefined;
    function update() {
      const ids = pageTargets(doc);
      setTargets((old) =>
        ids.length === old.length && ids.every((id, i) => id === old[i])
          ? old
          : ids,
      );
    }
    function schedule() {
      window.clearTimeout(timer);
      timer = window.setTimeout(update, 350);
    }
    update();
    const body = doc.getXmlFragment("default"),
      fields = doc.getMap(pagePropertiesRoot);
    body.observeDeep(schedule);
    fields.observeDeep(schedule);
    return () => {
      window.clearTimeout(timer);
      body.unobserveDeep(schedule);
      fields.unobserveDeep(schedule);
    };
  }, [doc, visible]);
  const pages = new Map(
    rooms
      .filter((r) => r.kind === "page" && r.id !== roomId)
      .map((r) => [r.id.toLowerCase(), r]),
  );
  const privateSources = new Map(
    sources
      .filter((s) => s.personal && s.kind === "page" && s.id !== roomId)
      .map((s) => [s.id.toLowerCase(), s]),
  );
  function list(ids: string[], incoming: boolean) {
    // The shared editor's insertion catalog deliberately omits personal pages.
    // Only the authenticated backlinks response can supply these private sources.
    const links = [...new Set(ids)].flatMap((id) => {
      const page =
        pages.get(id) ?? (incoming ? privateSources.get(id) : undefined);
      return page ? [page] : [];
    });
    if (!links.length) return null;
    const Icon = incoming ? ArrowDownLeft : ArrowUpRight;
    return (
      <nav
        aria-label={
          incoming ? "Páginas que citam esta página" : "Páginas citadas aqui"
        }
      >
        <strong>
          <Icon size={16} aria-hidden />
          {incoming ? "Citada em" : "Páginas citadas"} · {links.length}
          {incoming && after ? "+" : ""}
        </strong>
        {links.map((page) => (
          <button key={page.id} type="button" onClick={() => open(page.id)}>
            <FileText size={15} aria-hidden />
            {page.title}
            {page.personal && <small>Só você</small>}
          </button>
        ))}
      </nav>
    );
  }
  return (
    <div ref={host} className="co-page-links">
      {list(targets, false)}
      {list(
        sources.filter((s) => s.kind === "page").map((s) => s.id.toLowerCase()),
        true,
      )}
      {error ? (
        <button type="button" onClick={() => void load()}>
          Falha ao buscar citações. Tentar novamente
        </button>
      ) : after ? (
        <button type="button" disabled={busy} onClick={() => void load(true)}>
          Buscar mais citações
        </button>
      ) : null}
    </div>
  );
}
