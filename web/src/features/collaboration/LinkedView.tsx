import { LayoutChoice } from "./LayoutChoice";
import { parseRelationAddress } from "../../../../packages/contracts/collection-property";
import { calculateRollup, type CollectionIndex } from "./CollectionRollup";
import { useContext, useEffect, useState } from "react";
import { ArrowUpRight, Database, Link2, SlidersHorizontal } from "lucide-react";
import {
  linkedLayouts,
  type LinkedViewConfig,
} from "../../../../packages/contracts/linked-view";
import { RecordContext, recordPath } from "./RecordContext";
import type { Room } from "./PageReferences";
import { joinDirectory, readDirectory } from "./RelationDirectory";
import { service } from "./model";
import { paths } from "./metadata";
import { statuses, type Row } from "./CollectionData";
import { periodLabel } from "./timelinePeriod";
import "./LinkedView.css";
const formats = {
  list: "Lista",
  board: "Kanban",
  table: "Tabela",
  agenda: "Agenda",
};
export function LinkedView({
  source,
  config,
  open,
  save,
}: {
  source: Room;
  config: LinkedViewConfig;
  open: () => void;
  save: (next: LinkedViewConfig | null) => void;
}) {
  const scope = useContext(RecordContext);
  const context = scope?.context;
  const availableRooms = JSON.stringify(
    (scope?.relationRooms ?? scope?.rooms ?? [])
      .filter((room) => room.kind === "page")
      .map((room) => [room.id, room.title]),
  );
  const access = JSON.stringify([
    context?.organizationId,
    context?.bootstrap.membership.id,
    context?.bootstrap.authorizationRevision,
    source.id,
    config.collection,
    availableRooms,
  ]);
  const [snapshot, set] = useState<{
    access: string;
    index: CollectionIndex;
    ids: string[];
  }>();
  const currentSnapshot = snapshot?.access === access ? snapshot : undefined;
  const sources = currentSnapshot?.ids.map((id) => ({
    id,
    data: currentSnapshot.index.get(id)!,
  }));
  const [failed, fail] = useState(false);
  const [retry, request] = useState(0);
  const [query, search] = useState("");
  const [settings, configure] = useState(false);
  const [page, turn] = useState(0);
  useEffect(() => {
    if (!context) return;
    const api = service(context);
    const titles = new Map<string, string>(JSON.parse(availableRooms));
    let stopped = false,
      timer: number | undefined,
      flight: AbortController | undefined;
    let cache: Awaited<ReturnType<typeof readDirectory>> = new Map();
    let dependencyCache: Awaited<ReturnType<typeof readDirectory>> = new Map();
    async function refresh() {
      window.clearTimeout(timer);
      if (stopped) return;
      if (document.hidden || !navigator.onLine) {
        flight?.abort();
        flight = undefined;
        cache.clear();
        dependencyCache.clear();
        set(undefined);
        fail(true);
        return;
      }
      if (flight) return;
      const current = (flight = new AbortController());
      const timeout = window.setTimeout(() => current.abort(), 8000);
      try {
        const next = await readDirectory([source.id], cache, (path) =>
          api.get(path, current.signal),
        );
        if (stopped || current !== flight) return;
        const row = next.get(source.id)?.pages.find((p) => p.id === source.id);
        if (!row) throw Error("Unavailable");
        const local = new Map(
          row.collections.map((item) => [item.id, item.data]),
        );
        const needed = new Set<string>();
        for (const { spec } of local.get(config.collection ?? "")?.fields ??
          []) {
          if (spec?.kind !== "rollup") continue;
          for (const item of [spec, ...(spec.additional ?? [])]) {
            const target = parseRelationAddress(item.collectionId);
            if (
              target &&
              target.roomId !== source.id &&
              titles.has(target.roomId)
            )
              needed.add(target.roomId);
          }
        }
        const related = await readDirectory(
          [...needed].sort(),
          dependencyCache,
          (path) => api.get(path, current.signal),
        );
        if (stopped || current !== flight) return;
        if (current.signal.aborted) throw Error("Expired");
        cache = next;
        dependencyCache = related;
        const pages = [...related.values()].flatMap((batch) => batch.pages);
        set({
          access,
          index: joinDirectory(local, source.id, titles, pages),
          ids: [...local.keys()],
        });
        fail(false);
      } catch {
        if (!stopped && current === flight) {
          cache.clear();
          dependencyCache.clear();
          set(undefined);
          fail(true);
        }
      } finally {
        window.clearTimeout(timeout);
        if (!stopped && current === flight) {
          flight = undefined;
          timer = window.setTimeout(refresh, 6000);
        }
      }
    }
    void refresh();
    window.addEventListener("online", refresh);
    window.addEventListener("offline", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      stopped = true;
      flight?.abort();
      window.clearTimeout(timer);
      window.removeEventListener("online", refresh);
      window.removeEventListener("offline", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [
    access,
    availableRooms,
    config.collection,
    context?.session,
    source.id,
    retry,
  ]);
  if (!scope) return <button onClick={open}>{source.title}</button>;
  const data = sources?.find((entry) => entry.id === config.collection)?.data;
  const owner = data?.fields.find(
    (f) => !f.spec && /^respons[aá]vel$/iu.test(f.label.trim()),
  );
  const members = scope.context.members;
  const person = members.find((m) => m.id === config.person);
  const rows =
    data?.rows.filter(
      (r) =>
        (!config.person ||
          (owner &&
            person &&
            (r.cells[owner.id] === person.id ||
              (r.cells[owner.id]?.trim() === person.displayName &&
                members.filter((m) => m.displayName === person.displayName)
                  .length === 1)))) &&
        (!config.status || r.status === config.status) &&
        r.name
          .toLocaleLowerCase("pt-BR")
          .includes(query.trim().toLocaleLowerCase("pt-BR")),
    ) ?? [];
  if (config.sort !== "rank")
    rows.sort(
      (a, b) =>
        a.name.localeCompare(b.name, "pt-BR") *
        (config.sort === "asc" ? 1 : -1),
    );
  if (config.layout === "agenda" && config.sort === "rank")
    rows.sort((a, b) =>
      (a.period || "9999-12-31").localeCompare(b.period || "9999-12-31"),
    );
  const current = Math.min(page, Math.max(0, Math.ceil(rows.length / 30) - 1)),
    visible = rows.slice(current * 30, current * 30 + 30);
  function update(patch: Partial<LinkedViewConfig>) {
    turn(0);
    save({ ...config, ...patch });
  }
  const available =
    data?.fields.filter(
      (f) => f.spec?.kind === "number" || f.spec?.kind === "rollup",
    ) ?? [];
  const numbers = config.columns
    ? available.filter((f) => config.columns!.includes(f.id))
    : available.slice(0, 3);
  const grouped =
    config.layout === "board" ||
    (config.layout === "list" && config.groupStatus);
  function record(r: Row) {
    return (
      <button
        type="button"
        className="lv-open"
        key={r.id}
        onClick={() =>
          scope!.context.navigate(
            paths.pages +
              "/" +
              (r.protectedRoomId ?? source.id) +
              "?record=" +
              recordPath(undefined, config.collection!, r.id),
          )
        }
      >
        {config.layout === "agenda" && (
          <time title={r.period}>{periodLabel(r.period)}</time>
        )}
        <strong>{r.name || "Item sem nome"}</strong>
        {!grouped && !config.hideStatus && (
          <small>{statuses.find((s) => s.id === r.status)?.label}</small>
        )}
        <ArrowUpRight size={15} />
      </button>
    );
  }
  return (
    <div className="lv-frame" data-compact={config.compact || undefined}>
      <div className="lv-title">
        <Database size={17} />
        <button type="button" disabled={!sources} onClick={open}>
          {sources ? source.title : "Base de dados"}
          <ArrowUpRight size={15} />
        </button>
        {data && (
          <button
            type="button"
            aria-label="Aparência da vista"
            aria-expanded={settings}
            onClick={() => configure(!settings)}
          >
            <SlidersHorizontal size={16} />
          </button>
        )}
        <button
          type="button"
          title="Converter em referência simples"
          aria-label="Converter em referência simples"
          onClick={() => save(null)}
        >
          <Link2 size={16} />
        </button>
      </div>
      {failed ? (
        <button type="button" onClick={() => request(retry + 1)}>
          Base indisponível · Tentar novamente
        </button>
      ) : !sources ? (
        <small>Buscando bases…</small>
      ) : !sources.length ? (
        <small>Esta página não tem bases disponíveis.</small>
      ) : (
        <>
          <div className="lv-controls">
            <LayoutChoice
              label="Base de origem"
              selected={data ? config.collection! : ""}
              placeholder={
                config.collection
                  ? "Base indisponível"
                  : "Escolher base de dados"
              }
              options={sources.map(({ id, data }, i) => [
                id,
                data.title || "Base sem título " + (i + 1),
              ])}
              onChange={(collection) => {
                search("");
                update({ collection, columns: undefined, person: undefined });
              }}
            />
            {data && (
              <>
                <LayoutChoice
                  label="Formato da vista vinculada"
                  selected={config.layout}
                  options={linkedLayouts.map((l) => [l, formats[l]])}
                  onChange={(value) =>
                    update({ layout: value as LinkedViewConfig["layout"] })
                  }
                />
                <LayoutChoice
                  label="Status da vista vinculada"
                  selected={config.status}
                  options={[
                    ["", "Todos os status"],
                    ...statuses.map((s): [string, string] => [s.id, s.label]),
                  ]}
                  onChange={(value) =>
                    update({ status: value as LinkedViewConfig["status"] })
                  }
                />
                {(owner || config.person) && (
                  <LayoutChoice
                    label="Responsável da vista"
                    selected={config.person ?? ""}
                    placeholder="Indisponível"
                    options={[
                      ["", "Todas as pessoas"],
                      ...(owner
                        ? members.map((m): [string, string] => [
                            m.id,
                            m.displayName,
                          ])
                        : []),
                    ]}
                    onChange={(value) => update({ person: value || undefined })}
                  />
                )}
                <LayoutChoice
                  label="Ordem da vista vinculada"
                  selected={config.sort}
                  options={[
                    [
                      "rank",
                      config.layout === "agenda"
                        ? "Por data"
                        : "Ordem original",
                    ],
                    ["asc", "A → Z"],
                    ["desc", "Z → A"],
                  ]}
                  onChange={(value) =>
                    update({ sort: value as LinkedViewConfig["sort"] })
                  }
                />
              </>
            )}
          </div>
          {data && (
            <>
              {settings && (
                <fieldset className="lv-options">
                  <legend>Somente nesta vista</legend>
                  <label>
                    <input
                      type="checkbox"
                      checked={!!config.compact}
                      onChange={(e) => update({ compact: e.target.checked })}
                    />
                    Compacta
                  </label>
                  {config.layout === "list" && (
                    <label>
                      <input
                        type="checkbox"
                        checked={!!config.groupStatus}
                        onChange={(e) =>
                          update({ groupStatus: e.target.checked })
                        }
                      />
                      Agrupar por situação
                    </label>
                  )}
                  {!grouped && (
                    <label>
                      <input
                        type="checkbox"
                        checked={!config.hideStatus}
                        onChange={(e) =>
                          update({ hideStatus: !e.target.checked })
                        }
                      />
                      Mostrar situação
                    </label>
                  )}
                  {config.layout === "table" &&
                    available.map((f) => (
                      <label key={f.id}>
                        <input
                          type="checkbox"
                          checked={numbers.includes(f)}
                          onChange={(e) =>
                            update({
                              columns: available
                                .filter((x) =>
                                  x === f
                                    ? e.target.checked
                                    : numbers.includes(x),
                                )
                                .map((x) => x.id),
                            })
                          }
                        />
                        {f.label || "Número"}
                      </label>
                    ))}
                </fieldset>
              )}
              <div className="lv-controls">
                <input
                  type="search"
                  aria-label="Buscar na vista vinculada"
                  placeholder="Buscar nesta vista"
                  value={query}
                  onChange={(e) => {
                    search(e.target.value);
                    turn(0);
                  }}
                />
                <small>{rows.length} · Edite na origem</small>
              </div>
              {!rows.length ? (
                <small>Nenhum registro nesta vista.</small>
              ) : grouped ? (
                <div
                  className={
                    config.layout === "board" ? "lv-columns" : "lv-grouped"
                  }
                >
                  {statuses
                    .filter((s) => !config.status || s.id === config.status)
                    .map((s) => (
                      <div key={s.id}>
                        <b>{s.label}</b>
                        {visible.filter((r) => r.status === s.id).map(record)}
                      </div>
                    ))}
                </div>
              ) : config.layout === "table" ? (
                <div className="lv-table">
                  <table>
                    <thead>
                      <tr>
                        <th>{config.hideStatus ? "Nome" : "Nome e status"}</th>
                        {numbers.map((f) => (
                          <th key={f.id}>{f.label}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {visible.map((r) => (
                        <tr key={r.id}>
                          <td>{record(r)}</td>
                          {numbers.map((f) => (
                            <td key={f.id}>
                              {f.spec?.kind === "rollup" && currentSnapshot
                                ? (calculateRollup(
                                    f.spec,
                                    currentSnapshot.index,
                                    config.collection!,
                                    r.id,
                                  )?.text ?? "—")
                                : (r.cells[f.id] ?? "—")}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                visible.map(record)
              )}
              {rows.length > 30 && (
                <div className="lv-controls">
                  <button disabled={!current} onClick={() => turn(current - 1)}>
                    Anterior
                  </button>
                  {current + 1} de {Math.ceil(rows.length / 30)}
                  <button
                    disabled={(current + 1) * 30 >= rows.length}
                    onClick={() => turn(current + 1)}
                  >
                    Próxima
                  </button>
                </div>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
