import { useLibraryFavorites } from "./LibraryFavorites";
import type { FeatureContext } from "../../feature-contract";
import { useEffect, useState } from "react";
import {
  ChevronDown,
  FileText,
  LockKeyhole,
  Star,
  X,
  ArrowUpToLine,
  CloudUpload,
} from "lucide-react";
import type { Open, Room } from "./model";

function read(key: string): string[] {
  try {
    const ids = JSON.parse(localStorage.getItem(key) ?? "[]");
    if (Array.isArray(ids))
      return [...new Set(ids.filter((id) => typeof id === "string"))].slice(
        0,
        60,
      );
  } catch {}
  return [];
}
function save(key: string, ids: string[]) {
  try {
    localStorage.setItem(key, JSON.stringify(ids));
    return true;
  } catch {
    return false;
  }
}

export function useLibraryHistory({
  context,
  scope,
  rooms,
  active,
}: {
  context?: FeatureContext;
  scope: string;
  rooms: Map<string, Room>;
  active?: string;
}) {
  const stars = scope + ":stars",
    visits = scope + ":visits";
  const remote = useLibraryFavorites(context);
  const orderKey = stars + ":order";
  const [order, sort] = useState(() => read(orderKey));
  const [local, set] = useState(() => read(stars)),
    [recent, update] = useState(() => read(visits));
  const all = new Set([...local, ...remote.ids]);
  const favorites = [
    ...order.filter((id) => all.has(id)),
    ...[...all].filter((id) => !order.includes(id)),
  ];
  const [warning, warn] = useState(false);
  const page =
    active && rooms.get(active)?.kind === "page" ? active : undefined;
  useEffect(() => {
    if (!page) return;
    const next = [page, ...read(visits).filter((id) => id !== page)].slice(
      0,
      8,
    );
    save(visits, next);
    update(next);
  }, [page, visits]);
  useEffect(() => {
    function sync(event: StorageEvent) {
      if (event.storageArea !== localStorage) return;
      if (event.key === orderKey || event.key === null) sort(read(orderKey));
      if (event.key === stars || event.key === null) set(read(stars));
      if (event.key === visits || event.key === null)
        update(read(visits).slice(0, 8));
    }
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [stars, visits, orderKey]);
  function prioritize(id: string) {
    const next = [id, ...order.filter((x) => x !== id)].slice(0, 60);
    sort(next);
    if (!save(orderKey, next)) warn(true);
  }
  async function toggle(id: string) {
    if (remote.disabled || rooms.get(id)?.kind !== "page") return;
    const enabled = !all.has(id);
    if (!context && enabled && local.length >= 60) return;
    if (context && (enabled || remote.ids.includes(id))) {
      if (!(await remote.change(id, enabled))) return;
    }
    // Never upload legacy bookmarks implicitly. Preferences for ordering
    // remain local, independently of membership in the platform list.
    if (!context || local.includes(id)) {
      const next = enabled ? [id, ...local] : local.filter((x) => x !== id);
      if (next.length > 60) return;
      set(next);
      warn(!save(stars, next));
    }
    if (enabled) prioritize(id);
  }
  async function transfer(id: string) {
    if (!context || !local.includes(id) || rooms.get(id)?.kind !== "page")
      return;
    if (!(await remote.change(id, true))) return;
    const next = local.filter((x) => x !== id);
    if (save(stars, next)) set(next);
    else warn(true);
    context.notify("Favorito salvo na conta.");
  }
  function removeRecent(id: string) {
    const next = recent.filter((item) => item !== id);
    update(next);
    if (!save(visits, next)) warn(true);
  }
  return {
    favorites,
    local,
    recent,
    page,
    remote,
    warning,
    toggle,
    transfer,
    prioritize,
    removeRecent,
  };
}

export function LibraryHistory({
  folders = [],
  context,
  scope,
  rooms,
  open,
  history,
  pageRow,
}: {
  folders?: React.ReactNode[];
  context?: FeatureContext;
  scope: string;
  rooms: Map<string, Room>;
  open: Open;
  history: ReturnType<typeof useLibraryHistory>;
  pageRow?: (room: Room) => React.ReactNode;
}) {
  const {
    favorites,
    local,
    recent,
    page,
    remote,
    warning,
    toggle,
    transfer,
    prioritize,
    removeRecent,
  } = history;
  const [folded, fold] = useState(() => read(scope + ":expanded"));
  function group(title: string, ids: string[]) {
    const name = title === "Favoritos" ? "stars" : "visits";
    const items = ids
      .map((id) => rooms.get(id))
      .filter((r): r is Room => r?.kind === "page");
    const sections = name === "stars" ? folders : [];
    if (!items.length && !sections.length) return null;
    return (
      <details className="ls-group ls-history" open={folded.includes(name)}>
        <summary
          onClick={(e) => {
            e.preventDefault();
            const show = !folded.includes(name);
            const next = show
              ? [...folded, name]
              : folded.filter((x) => x !== name);
            save(scope + ":expanded", next);
            fold(next);
          }}
        >
          <ChevronDown size={14} />
          {title}
          <span className="ls-total">{items.length + sections.length}</span>
        </summary>
        {sections}
        {items.map((r) => (
          <div className="ls-history-row" key={r.id}>
            {pageRow?.(r) ?? (
              <button
                className="co-item"
                title={r.personal ? r.title + " · Só você" : r.title}
                aria-label={r.personal ? r.title + " · Só você" : undefined}
                aria-current={page === r.id ? "page" : undefined}
                onClick={() => open(r.id)}
              >
                {r.personal ? (
                  <LockKeyhole size={15} aria-hidden />
                ) : (
                  <FileText size={15} aria-hidden />
                )}
                <span>{r.title}</span>
              </button>
            )}
            {name === "stars" &&
              context &&
              local.includes(r.id) &&
              !remote.ids.includes(r.id) && (
                <button
                  className="ls-quick ls-migrate"
                  disabled={remote.disabled}
                  title="Este favorito está só neste navegador. Salvar na conta"
                  aria-label={"Salvar o favorito " + r.title + " na conta"}
                  onClick={(e) => {
                    e.currentTarget.parentElement
                      ?.querySelector("button")
                      ?.focus();
                    void transfer(r.id);
                  }}
                >
                  <CloudUpload size={15} aria-hidden /> Salvar na conta
                </button>
              )}
            {name === "stars" && items[0].id !== r.id && (
              <button
                className="ls-quick"
                aria-label={"Mover " + r.title + " para o início dos favoritos"}
                title="Mover para o início"
                onClick={(e) => {
                  e.currentTarget.parentElement
                    ?.querySelector("button")
                    ?.focus();
                  prioritize(r.id);
                }}
              >
                <ArrowUpToLine size={14} />
              </button>
            )}
            {name === "stars" && (
              <button
                className="ls-quick"
                aria-label={"Remover " + r.title + " dos favoritos"}
                disabled={remote.disabled}
                title="Remover dos favoritos"
                onClick={() => toggle(r.id)}
              >
                <Star size={14} fill="currentColor" />
              </button>
            )}
            {name === "visits" && !favorites.includes(r.id) && (
              <button
                className="ls-quick"
                disabled={remote.disabled || (!context && local.length >= 60)}
                aria-label={"Favoritar " + r.title}
                title="Favoritar página"
                onClick={() => toggle(r.id)}
              >
                <Star size={14} />
              </button>
            )}
            {name === "visits" && (
              <button
                className="ls-quick"
                aria-label={"Remover " + r.title + " dos recentes"}
                title="Remover dos recentes"
                onClick={() => removeRecent(r.id)}
              >
                <X size={15} />
              </button>
            )}
          </div>
        ))}
      </details>
    );
  }
  const marked = !!page && favorites.includes(page);
  return (
    <>
      {page && (
        <button
          className="co-item ls-star"
          aria-pressed={marked}
          disabled={
            remote.disabled || (!context && !marked && local.length >= 60)
          }
          onClick={() => toggle(page)}
          title={marked ? "Remover dos favoritos" : "Favoritar esta página"}
        >
          <Star size={15} fill={marked ? "currentColor" : "none"} />
          <span>
            {marked
              ? "Remover esta página dos favoritos"
              : "Favoritar esta página"}
          </span>
        </button>
      )}
      {remote.error && (
        <small role="status">
          Não foi possível confirmar os favoritos.{" "}
          <button type="button" onClick={remote.retry}>
            Tentar novamente
          </button>
        </small>
      )}
      {warning && (
        <small role="status">
          Alterações da biblioteca apenas nesta sessão.
        </small>
      )}
      {group("Favoritos", favorites)}
      {group(
        "Recentes",
        recent.filter((id) => id !== page),
      )}
    </>
  );
}
