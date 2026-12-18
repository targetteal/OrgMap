import type { PreviewWatch } from "./PreviewWatch";
import "./preview-rows.css";

import { useEffect, useRef, useState } from "react";
import {
  Circle,
  CircleCheck,
  WifiOff,
  ArrowUpRight,
  PanelRight,
  FileText,
  Table2,
  ListChecks,
} from "lucide-react";
import type { FeatureContext } from "../../feature-contract";
import { previewFallback, subscribePagePreview, type PagePreview } from "./PagePreviewData";
import type { Room } from "./model";

export function BoardPageCard({
  watch,
  page,
  context,
  reading,
}: {
  watch?: PreviewWatch;
  page?: Room;
  context?: FeatureContext;
  reading?: string;
}) {
  const element = useRef<HTMLSpanElement>(null);
  const [visible, show] = useState(false);
  const [result, setResult] = useState<{
    session: FeatureContext["session"];
    key: string;
    value: PagePreview;
  }>();
  const key = JSON.stringify([
    context?.organizationId,
    context?.bootstrap.membership.id,
    page?.id,
  ]);
  useEffect(() => {
    const node = element.current;
    if (!node) return;
    if (typeof IntersectionObserver === "undefined") {
      show(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => show(entries.some((e) => e.isIntersecting)),
      { root: node.closest(".mare-boardviewport"), rootMargin: "120px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const isReading = !!page && reading === page.id;
  useEffect(() => {
    if (!visible || !context || !page) return;
    if (isReading && watch) {
      const stop = watch.reader.observe(page.id, (value) =>
        setResult({ session: context.session, key, value }),
      );
      return () => {
        stop();
        setResult(undefined);
      };
    }
    const subscription = subscribePagePreview(context, page.id, (value) =>
      setResult({ session: context.session, key, value }),
    );
    const unwatch = watch?.observe(page.id, subscription.invalidate);
    return () => {
      unwatch?.();
      subscription.release();
      setResult(undefined);
    };
  }, [
    watch,
    visible,
    context?.session,
    context?.organizationId,
    context?.bootstrap.membership.id,
    page?.id,
    isReading,
    key,
  ]);
  const value =
    visible &&
    context &&
    page &&
    result?.session === context.session &&
    result.key === key
      ? result.value
      : undefined;
  const text = !context
    ? "Abra para ler a página"
    : value?.offline && value.state !== "ready"
      ? "Aguardando conexão…"
      : !value || value.state === "loading"
        ? "Carregando prévia…"
        : value.state === "unavailable"
          ? "Prévia indisponível"
          : value.text || previewFallback(value);
  return (
    <span
      ref={element}
      className="mare-pagepreview"
      onFocusCapture={() => show(true)}
    >
      <span className="mare-pagepreview-kind">
        {value?.offline ? (
          <>
            <WifiOff size={14} />{" "}
            {value.state === "ready"
              ? "Última prévia · sem conexão"
              : "Sem conexão"}
          </>
        ) : value?.tasks ? (
          <BoardTaskProgress tasks={value.tasks} />
        ) : value?.collection ? (
          <>
            <Table2 size={13} /> Base de dados · {value.collection.count}{" "}
            {value.collection.count === 1 ? "item" : "itens"}
          </>
        ) : (
          <>
            <FileText size={13} aria-hidden="true" /> Documento
          </>
        )}
        {isReading ? (
          <PanelRight
            size={14}
            role="img"
            aria-label="Página aberta no painel"
          />
        ) : page ? (
          <ArrowUpRight size={13} aria-hidden="true" />
        ) : null}
      </span>
      <strong className="mare-pagepreview-title">
        {page?.title ?? "Página indisponível"}
      </strong>
      {!page ? null : value?.taskRows ? (
        <BoardTaskRows rows={value.taskRows} />
      ) : value?.collection ? (
        <span className="mare-preview-rows">
          {value.collection.entries.map(({ name, status }, i) => (
            <span data-status={status} key={i}>
              {name || "Item sem nome"}
            </span>
          ))}
          {!value.collection.count && "Base de dados vazia"}
        </span>
      ) : (
        <span
          className={
            "mare-pagepreview-excerpt" +
            (value?.state === "ready" ? "" : " is-status")
          }
        >
          {text}
        </span>
      )}
    </span>
  );
}

// The map needs only the authorized room title. Mount previews as we approach.
export function BoardPageLabel({ page }: { page?: Room }) {
  const title = page?.title ?? "Página indisponível";
  return (
    <span className="mare-pagepreview" title={title}>
      <FileText size={23} aria-hidden="true" />
      <strong className="mare-pagepreview-title">{title}</strong>
    </span>
  );
}

export function BoardTaskProgress({
  tasks,
}: {
  tasks: NonNullable<PagePreview["tasks"]>;
}) {
  return (
    <>
      <ListChecks size={14} /> Tarefas · {tasks.done} de {tasks.total}
      <span aria-hidden="true" className="mare-task-meter">
        <span
          style={{
            width: (100 * tasks.done) / tasks.total + "%",
          }}
        />
      </span>
    </>
  );
}

export function BoardTaskRows({
  rows,
}: {
  rows: NonNullable<PagePreview["taskRows"]>;
}) {
  return (
    <span className="mare-preview-tasks">
      {rows.map(({ name, complete }, i) => {
        const Icon = complete ? CircleCheck : Circle;
        return (
          <span key={i} data-done={complete}>
            <Icon
              size={13}
              role="img"
              aria-label={complete ? "Concluída" : "Pendente"}
            />
            <span>{name}</span>
          </span>
        );
      })}
    </span>
  );
}
