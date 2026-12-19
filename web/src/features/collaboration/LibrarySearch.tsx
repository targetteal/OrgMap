import { useId, useLayoutEffect, useRef, useState } from "react";
import {
  Search,
  FileText,
  LockKeyhole,
  X,
  CornerDownLeft,
  ListTree,
} from "lucide-react";
import type { FeatureContext } from "../../feature-contract";
import type { Room } from "./model";
import { normalize } from "./searchText";
import { Match } from "./SearchMatch";
import { usePageSearch } from "./PageSearch";
import {
  useRecordSearch,
  recordSearchKey,
  type RecordSearchHit,
} from "./RecordSearch";
import type { PreviewWatch } from "./PreviewWatch";
import { circles } from "./Placement";
import "./LibrarySearch.css";

export function useLibrarySearch(
  context: FeatureContext,
  pages: Room[],
  query: string,
  watch?: PreviewWatch,
) {
  const [selected, pick] = useState("");
  const terms = normalize(query).split(/\s+/).filter(Boolean);
  const open = terms.length > 0;
  const visibility = JSON.stringify(pages);
  const pageSearch = usePageSearch(
    context,
    watch,
    pages.map((p) => p.id),
    query,
    visibility,
  );
  const records = useRecordSearch(
    context,
    watch,
    pages.map((p) => p.id),
    query,
    visibility,
  );
  const hits = pageSearch.hits;
  const loading = pageSearch.loading || records.loading;
  const failed = pageSearch.failed || records.failed;
  const scope = new Map(circles(context).map((c) => [c.entityId, c.name]));
  const pageResults = open
    ? pages
        .flatMap((page) => {
          const title = normalize(page.title);
          const byTitle = terms.every((t) => title.includes(t));
          const excerpt = hits?.get(page.id);
          return byTitle || excerpt
            ? [
                {
                  key: page.id,
                  page,
                  excerpt,
                  record: undefined as RecordSearchHit | undefined,
                  rank: byTitle ? (title.startsWith(terms[0]) ? 0 : 1) : 2,
                },
              ]
            : [];
        })
        .sort(
          (a, b) =>
            a.rank - b.rank ||
            a.page.title.localeCompare(b.page.title, "pt-BR"),
        )
    : [];
  const recordResults = open
    ? [...(records.hits?.values() ?? [])]
        .flatMap((record) => {
          const page = pages.find((p) => p.id === record.id);
          return page
            ? [
                {
                  key: recordSearchKey(record),
                  page,
                  excerpt: record.excerpt,
                  record,
                  rank: 3,
                },
              ]
            : [];
        })
        .sort(
          (a, b) =>
            a.page.title.localeCompare(b.page.title, "pt-BR") ||
            a.record.name.localeCompare(b.record.name, "pt-BR") ||
            a.record.path.localeCompare(b.record.path),
        )
    : [];
  const results = [...pageResults, ...recordResults];
  const current = results.find((r) => r.key === selected) ?? results[0];
  const target = current?.key;

  return {
    selected,
    pick,
    open,
    results,
    target,
    current,
    loading,
    failed,
    scope,
    query,
    pages,
  };
}
export type Search = ReturnType<typeof useLibrarySearch>;
export type Choose = (page: Room, body: boolean, recordPath?: string) => void;

export function LibrarySearch({
  search,
  change,
  choose,
  active,
}: {
  search: Search;
  change: (s: string) => void;
  choose: Choose;
  active?: string;
}) {
  const id = useId(),
    field = useRef<HTMLInputElement>(null),
    list = useRef<HTMLDivElement>(null);
  const {
    selected,
    pick,
    open,
    results,
    target,
    current,
    loading,
    failed,
    scope,
    query,
    pages,
  } = search;
  useLayoutEffect(() => {
    if (!target) return;
    if (selected !== target) pick(target);
    const result = list.current?.querySelector<HTMLElement>(
      "[aria-selected=true]",
    );
    if (result && list.current) {
      const area = list.current.getBoundingClientRect(),
        rect = result.getBoundingClientRect();
      if (rect.top < area.top) list.current.scrollTop += rect.top - area.top;
      else if (rect.bottom > area.bottom)
        list.current.scrollTop += rect.bottom - area.bottom;
    }
  }, [target, results.length, selected]);
  function update(value: string) {
    pick("");
    change(value);
  }
  return (
    <>
      <div className="ls-input">
        <Search size={15} />
        <input
          role="combobox"
          aria-label="Buscar páginas e registros"
          aria-expanded={open}
          aria-controls={open ? id : undefined}
          aria-autocomplete="list"
          aria-activedescendant={target ? id + target : undefined}
          autoComplete="off"
          value={query}
          maxLength={160}
          placeholder="Buscar páginas e registros"
          ref={field}
          onChange={(e) => update(e.target.value)}
          onKeyDown={(e) => {
            if (!open || e.nativeEvent.isComposing) return;
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              update("");
              return;
            }
            if (!current) return;
            if (e.key === "Enter") {
              e.preventDefault();
              choose(current.page, !!current.excerpt, current.record?.path);
            }
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              pick(
                results[
                  (results.indexOf(current) +
                    (e.key === "ArrowDown" ? 1 : -1) +
                    results.length) %
                    results.length
                ].key,
              );
            }
          }}
        />
        {query && (
          <button
            type="button"
            aria-label="Limpar busca"
            onClick={() => {
              update("");
              field.current?.focus();
            }}
          >
            <X size={15} />
          </button>
        )}
      </div>
      {open && (
        <section className="ls-results" aria-label="Busca na biblioteca">
          <div className="ls-status" role="status">
            {results.length === 1
              ? "1 resultado"
              : results.length + " resultados"}
            {loading
              ? " · Buscando no conteúdo…"
              : failed
                ? " · Conteúdo indisponível"
                : query.trim().length < 2
                  ? " · Por título"
                  : null}
          </div>
          <div
            role="listbox"
            id={id}
            ref={list}
            aria-label="Páginas e registros encontrados"
            aria-busy={loading}
          >
            {results.map(({ key, page, excerpt, record }) => {
              const parent =
                page.parentId &&
                pages.find((p) => p.id === page.parentId)?.title;
              const origin = page.personal
                ? "Pessoal"
                : (page.circleId && scope.get(page.circleId)) || "Organização";
              return (
                <button
                  type="button"
                  role="option"
                  aria-selected={target === key}
                  aria-current={
                    !record && page.id === active ? "page" : undefined
                  }
                  key={key}
                  id={id + key}
                  tabIndex={-1}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    pick(key);
                    choose(page, !!excerpt, record?.path);
                  }}
                >
                  {record ? (
                    <ListTree size={15} />
                  ) : page.personal ? (
                    <LockKeyhole size={15} />
                  ) : (
                    <FileText size={15} />
                  )}
                  <strong>
                    <Match title={record?.name || page.title} query={query} />
                  </strong>
                  {target === key && <CornerDownLeft size={13} />}
                  {excerpt && (
                    <span>
                      <Match title={excerpt} query={query} />
                    </span>
                  )}
                  <small>
                    {record && "Registro · "}
                    {[
                      origin,
                      parent,
                      ...(record ? [page.title, record.collection] : []),
                    ]
                      .filter(Boolean)
                      .join(" / ")}
                  </small>
                </button>
              );
            })}
          </div>
          {!loading && !results.length && (
            <p>
              {failed
                ? "Confira sua conexão para buscar no conteúdo."
                : "Tente outra palavra ou mude o filtro de círculo."}
            </p>
          )}
        </section>
      )}
    </>
  );
}
