import { useId, useState, type ReactNode } from "react";

const pageSize = 25;

type DetailListProps<T> = {
  items: T[];
  searchText: (item: T) => string;
  renderItem: (item: T) => ReactNode;
  searchLabel?: string;
  translate?: (key: string, values?: Record<string, string | number>) => string;
};

function portuguese(key: string, values?: Record<string, string | number>) {
  return key.replace(/\{(\w+)\}/g, (token, name) => String(values?.[name] ?? token));
}

function searchable(text: string) {
  return text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
}

export function DetailList<T>({
  items,
  searchText,
  renderItem,
  searchLabel = "Buscar na lista",
  translate = portuguese,
}: DetailListProps<T>) {
  const [search, setSearch] = useState("");
  const [pageIndex, setPageIndex] = useState(0);
  const listId = useId();

  if (items.length <= pageSize) {
    return <div className="formal-detail-list">{items.map(renderItem)}</div>;
  }

  const query = searchable(search).trim();
  const matches = query
    ? items.filter((item) => searchable(searchText(item)).includes(query))
    : items;
  const pageCount = Math.max(1, Math.ceil(matches.length / pageSize));
  const page = Math.min(pageIndex, pageCount - 1);
  const start = page * pageSize;

  return (
    <div className="formal-detail-list-browser">
      <input
        type="search"
        value={search}
        aria-label={searchLabel}
        placeholder={searchLabel}
        aria-controls={listId}
        onChange={(event) => {
          setSearch(event.target.value);
          setPageIndex(0);
        }}
      />
      <div id={listId} className={matches.length ? "formal-detail-list" : undefined}>
        {matches.length
          ? matches.slice(start, start + pageSize).map(renderItem)
          : <p role="status">{translate("Nenhum item nesta busca.")}</p>}
      </div>
      {pageCount > 1 && (
        <div className="formal-detail-pagination">
          <button
            type="button"
            aria-disabled={page === 0}
            aria-controls={listId}
            onClick={() => setPageIndex(Math.max(0, page - 1))}
          >
            {translate("Anterior")}
          </button>
          <span role="status">
            {translate("{first}–{last} de {total}", {
              first: start + 1,
              last: Math.min(start + pageSize, matches.length),
              total: matches.length,
            })}
          </span>
          <button
            type="button"
            aria-disabled={page === pageCount - 1}
            aria-controls={listId}
            onClick={() => setPageIndex(Math.min(page + 1, pageCount - 1))}
          >
            {translate("Próxima")}
          </button>
        </div>
      )}
    </div>
  );
}
