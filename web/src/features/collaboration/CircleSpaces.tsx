import { useEffect, useState } from "react";
import {
  ArrowUpRight,
  ChevronRight,
  FileText,
  Hash,
  MessagesSquare,
  PanelsTopLeft,
  Search,
  X,
} from "lucide-react";
import type { FeatureContext } from "../../feature-contract";
import { ids, paths, pluginNames, urlFor } from "./metadata";
import { service, pluginFor, type Catalog, type Room } from "./model";
import "./circle-spaces.css";

const normalize = (s: string) =>
  s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

export function circleRooms(catalog: Catalog, circle: string) {
  return catalog.rooms.filter(
    (room) =>
      !room.personal &&
      room.kind !== "dm" &&
      room.circleId === circle &&
      catalog.enabled.includes(pluginFor[room.kind]),
  );
}

export function CircleSpaces({
  context: c,
  onAvailable,
}: {
  context: FeatureContext;
  onAvailable: (circle: string | null) => void;
}) {
  const circle =
    c.selectedEntity?.kind === "CIRCLE" ? c.selectedEntity.entityId : null;
  const scope = JSON.stringify([
    c.organizationId,
    c.session.account.id,
    c.bootstrap.membership.id,
    c.bootstrap.authorizationRevision,
    circle,
  ]);
  const [result, set] = useState<{
    scope: string;
    enabled: Catalog["enabled"];
    rooms: Room[];
  }>();
  const [query, search] = useState("");
  const [expanded, expand] = useState<string[]>([]);
  useEffect(() => {
    if (!circle) return;
    let pending: AbortController | undefined;
    const refresh = () => {
      if (document.hidden) return;
      pending?.abort();
      const controller = new AbortController();
      pending = controller;
      service(c)
        .get<Catalog>("?scope=resources", controller.signal)
        .then(
          (catalog) => {
            if (!controller.signal.aborted)
              set({
                scope,
                enabled: catalog.enabled,
                rooms: circleRooms(catalog, circle),
              });
          },
          () => {
            if (!controller.signal.aborted) set(undefined);
          },
        );
    };
    const visibility = () => {
      if (document.hidden) {
        pending?.abort();
        set(undefined);
      } else refresh();
    };
    refresh();
    window.addEventListener("focus", refresh);
    window.addEventListener("orgmap:plugins", refresh);
    document.addEventListener("visibilitychange", visibility);
    const timer = window.setInterval(refresh, 30000);
    return () => {
      pending?.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("orgmap:plugins", refresh);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [scope, c.api]);
  const data = result?.scope === scope ? result : undefined;
  const visible = data?.enabled.length ? circle : null;
  useEffect(() => {
    onAvailable(visible);
    return () => onAvailable(null);
  }, [visible, onAvailable]);
  if (!visible || !data) return null;
  const term = normalize(query);
  const matches = data.rooms.filter((r) => normalize(r.title).includes(term));
  return (
    <section
      className="co-circle"
      id="entity-spaces"
      aria-labelledby="circle-spaces-title"
    >
      <h3 id="circle-spaces-title">Espaços do círculo</h3>
      {(data.rooms.length > 6 || query) && (
        <div className="circle-spaces-search">
          <Search size={16} aria-hidden="true" />
          <input
            aria-label="Buscar nos espaços do círculo"
            placeholder="Buscar canal, página ou quadro"
            value={query}
            onChange={(e) => search(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape" && query) {
                e.stopPropagation();
                search("");
              }
            }}
          />
          {query && (
            <button
              aria-label="Limpar busca"
              onClick={(e) => {
                e.currentTarget.parentElement?.querySelector("input")?.focus();
                search("");
              }}
            >
              <X size={16} />
            </button>
          )}
        </div>
      )}
      {term && !matches.length && (
        <p role="status">Nenhum espaço encontrado neste círculo.</p>
      )}
      {ids.map((k) => {
        const rooms = matches.filter((r) => pluginFor[r.kind] === k);
        if (!data.enabled.includes(k) || (term && !rooms.length)) return null;
        const all = expanded.includes(k);
        return (
          <div className="circle-group" key={k}>
            <button
              className="circle-group-link"
              onClick={() =>
                c.navigate(paths[k] + "?circle=" + encodeURIComponent(visible))
              }
            >
              {pluginNames[k]}
              <span>{rooms.length}</span>
              <ArrowUpRight aria-hidden="true" size={15} />
            </button>
            {(all || term ? rooms : rooms.slice(0, 4)).map((r) => {
              const Icon = r.forum
                ? MessagesSquare
                : r.kind === "channel"
                  ? Hash
                  : r.kind === "page"
                    ? FileText
                    : PanelsTopLeft;
              return (
                <button
                  className="circle-room"
                  key={r.id}
                  onClick={() => c.navigate(urlFor(r))}
                  title={r.title}
                >
                  <Icon aria-hidden="true" size={17} />
                  <span>{r.title}</span>
                  {r.hasUnread && (
                    <i role="img" aria-label="Mensagens não lidas" />
                  )}
                  <ChevronRight aria-hidden="true" size={15} />
                </button>
              );
            })}
            {!term && rooms.length > 4 && (
              <button
                className="circle-more"
                aria-expanded={all}
                onClick={() =>
                  expand(
                    all ? expanded.filter((x) => x !== k) : [...expanded, k],
                  )
                }
              >
                {all ? "Mostrar menos" : "Mostrar mais " + (rooms.length - 4)}
              </button>
            )}
          </div>
        );
      })}
    </section>
  );
}
