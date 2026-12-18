import type { FeatureContext } from "../../feature-contract";
import type { Search, Choose } from "./LibrarySearch";
import { normalize } from "./searchText";
import { Match } from "./SearchMatch";
import { useEffect, useState } from "react";
import {
  FileText,
  LockKeyhole,
  ArrowUpRight,
  ChevronRight,
  Circle,
  CircleCheck,
  ListTree,
} from "lucide-react";
import "./LibraryPreview.css";
import { previewFallback, subscribePagePreview, type PagePreview } from "./PagePreviewData";

export function LibraryPreview({
  context,
  search,
  choose,
}: {
  context: FeatureContext;
  search: Search;
  choose: Choose;
}) {
  const { current, query, pages, scope, loading, failed } = search;
  const page = current?.page;
  const record = current?.record;
  const [preview, set] = useState<{
    id: string;
    scope: string;
    session: FeatureContext["session"];
    value: PagePreview;
  }>();
  const id = page?.id;
  const previewScope = JSON.stringify([
    context.organizationId,
    context.bootstrap.membership,
    page,
  ]);
  useEffect(() => {
    if (!id || record) {
      set(undefined);
      return;
    }
    const media = window.matchMedia("(min-width:981px)");
    let release: (() => void) | undefined;
    const update = () => {
      release?.();
      release = undefined;
      set(undefined);
      if (!media.matches) return;

      const sub = subscribePagePreview(context, id, (value) =>
        set({ session: context.session, scope: previewScope, id, value }),
      );
      release = sub.release;
    };
    update();
    media.addEventListener("change", update);
    return () => {
      media.removeEventListener("change", update);
      release?.();
      set(undefined);
    };
  }, [id, record?.path, context.session, previewScope]);
  if (!page)
    return (
      <div className="co-home ls-preview">
        <h2>
          {loading
            ? "Buscando nas páginas…"
            : failed
              ? "Busca incompleta"
              : "Nenhuma página encontrada"}
        </h2>
      </div>
    );
  const value =
    preview?.id === id &&
    preview?.scope === previewScope &&
    preview?.session === context.session
      ? preview.value
      : undefined;
  const parent = page.parentId && pages.find((p) => p.id === page.parentId);
  const nested = record ? [] : pages.filter((p) => p.parentId === page.id);
  const origin = page.personal
    ? "Pessoal"
    : (page.circleId && scope.get(page.circleId)) || "Organização";
  const text = record ? undefined : value?.text;
  const body =
    text?.length === 700
      ? text.slice(0, 699).replace(/\s+\S*$/u, "") + "…"
      : text;
  const excerpt = current.excerpt;
  const visible =
    body &&
    normalize(query)
      .split(/\s+/)
      .every((term) => normalize(body).includes(term));
  return (
    <div className="co-home ls-preview" key={current.key}>
      <header>
        <span role="navigation" aria-label="Localização do resultado">
          {page.personal ? <LockKeyhole size={15} /> : <FileText size={15} />}
          {origin}
          {parent && (
            <>
              <ChevronRight size={14} />
              <button type="button" onClick={() => choose(parent, false)}>
                {parent.title}
              </button>
            </>
          )}
          {record && (
            <>
              <ChevronRight size={14} />
              <button type="button" onClick={() => choose(page, false)}>
                {page.title}
              </button>
              <ChevronRight size={14} />
              <span>{record.collection}</span>
            </>
          )}
        </span>
        <button
          type="button"
          className="co-primary"
          onClick={() => choose(page, !!excerpt, record?.path)}
        >
          {record ? "Abrir registro" : "Abrir página"}{" "}
          <ArrowUpRight size={16} />
        </button>
      </header>
      {record && (
        <div className="ls-result-kind">
          <ListTree size={15} /> Registro
        </div>
      )}
      <h2>{record?.name || page.title}</h2>
      {excerpt && !visible && (
        <blockquote>
          <Match title={excerpt} query={query} />
        </blockquote>
      )}
      {record ? (
        !excerpt && <p>Correspondência no registro.</p>
      ) : value?.taskRows ? (
        <ul>
          {value.taskRows.map((r, i) => (
            <li key={i}>
              {r.complete ? <CircleCheck size={17} /> : <Circle size={17} />}
              {r.name}
            </li>
          ))}
        </ul>
      ) : value?.collection ? (
        <ul>
          {value.collection.entries.map((r, i) => (
            <li key={i}>
              <FileText size={16} />
              {r.name}
            </li>
          ))}
        </ul>
      ) : body ? (
        <p>
          {body.split("\n").map((line, i) => (
            <span key={i}>
              <Match title={line} query={query} full />
            </span>
          ))}
        </p>
      ) : (
        !excerpt && (
          <p>
            {!value || value.state === "loading"
              ? "Carregando prévia…"
              : value.state === "ready"
                ? previewFallback(value)
                : "Prévia indisponível"}
          </p>
        )
      )}
      {nested.length > 0 && (
        <section>
          <h3>Subpáginas</h3>
          {nested.map((child) => (
            <button
              type="button"
              key={child.id}
              onClick={() => choose(child, false)}
            >
              <FileText size={16} />
              <span>{child.title}</span>
              <ChevronRight size={15} />
            </button>
          ))}
        </section>
      )}
    </div>
  );
}
