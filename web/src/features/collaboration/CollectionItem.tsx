import { PropertyMenu } from "./PropertyEditor";
import type { TiptapEditorHTMLElement } from "@tiptap/core";
import { lazy, Suspense, useRef, useState, type ReactNode } from "react";
import {
  ArrowLeft,
  CalendarDays,
  CircleDashed,
  ChevronRight,
  UserRound,
  Database,
  MapPin,
  X,
} from "lucide-react";
import {
  collectionLimits,
  type CollectionData,
  type Row,
  type Field,
} from "./CollectionData";
import { IncomingRelations } from "./CollectionRelations";
import { PlaceInput } from "./CollectionMap";
import { PeriodEditor } from "./CollectionViews";
import { periodLabel } from "./timelinePeriod";
import "./collection-item.css";

const RecordBody = lazy(() =>
  import("./RecordBody").then(({ RecordBody }) => ({ default: RecordBody })),
);

// Collections have no dedicated owner type. Only pin the conventional text field.
export function ownerField(fields: Field[]) {
  return fields.find(
    (f) => !f.spec && /^respons[aá]vel$/iu.test(f.label.trim()),
  );
}

export function CollectionItem({
  item,
  record,
  viewLabel,
  controls,
  move,
  archive,
  data,
  back,
  close,
  rename,
  status,
  field,
  remove,
  save,
  readOnly = false,
}: {
  item: Row;
  record?: { path?: string } | null;
  viewLabel?: string;
  controls?: ReactNode;
  move?: ReactNode;
  archive?: () => void;
  data: CollectionData;
  back?: () => void;
  close: () => void;
  rename: (name: string) => void;
  status: ReactNode;
  field: (f: Field) => ReactNode;
  remove: ReactNode;
  save: (key: "period" | "location", value?: string) => void;
  readOnly?: boolean;
}) {
  const [actionHost, setActionHost] = useState<HTMLDivElement | null>(null);
  const writing = useRef<TiptapEditorHTMLElement | null>(null);
  const owner = ownerField(data.fields);
  const otherFields = data.fields.filter((f) => f !== owner);
  const heading = <>
    <textarea
      className="ci-title"
      rows={1}
      aria-label="Nome do item"
      value={item.name}
      readOnly={readOnly}
      placeholder="Item sem nome"
      maxLength={collectionLimits.value}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !e.nativeEvent.isComposing) {
          e.preventDefault();
          e.currentTarget
            .closest(".ci-record-panel")
            ?.querySelector("select")
            ?.focus();
        }
      }}
      onChange={(e) => rename(e.target.value.replace(/[\r\n]+/g, " "))}
    />
    <div className="ci-fields">
      {status && <div className="ci-line">
        <span>
          <CircleDashed size={15} />
          Status
        </span>
        <div data-stage={item.status}>{status}</div>
      </div>}
      {owner && (
        <div className="ci-line">
          <PropertyMenu field={owner}/>
          {field(owner)}
        </div>
      )}
      <details className="ci-more" open={readOnly || !record ? true : undefined}>
        <summary className="ci-disclosure">
          <ChevronRight size={16} aria-hidden />
          Mais propriedades <span>{otherFields.length + (readOnly ? 0 : 2)}</span>
        </summary>
        {otherFields.map((f) => (
          <div className="ci-line" key={f.id} data-kind={f.spec?.kind}>
            <PropertyMenu field={f} iconOnly={f.spec?.kind==="button"}/>
            {field(f)}
          </div>
        ))}
        {!readOnly && <><details>
          <summary className="ci-line">
            <span>
              <CalendarDays size={15} />
              Período
            </span>
            <span>
              {item.period ? periodLabel(item.period) : "Adicionar datas"}
            </span>
          </summary>
          <PeriodEditor
            row={item}
            save={(value) => save("period", value)}
          />
        </details>
        <details>
          <summary className="ci-line">
            <span>
              <MapPin size={15} />
              Localização
            </span>
            <span>{item.location || "Adicionar local"}</span>
          </summary>
          <PlaceInput
            key={item.location ?? ""}
            row={item}
            save={(value) => save("location", value)}
          />
        </details></>}
      </details>
    </div>
    <IncomingRelations rowId={item.id} />
  </>;
  return (
    <>
      <header>
        {back && (
          <button
            type="button"
            className="cr-back"
            aria-label="Voltar ao item anterior"
            title="Voltar ao item anterior"
            onClick={back}
          >
            <ArrowLeft size={17} />
          </button>
        )}
        <Database size={15} aria-hidden />
        <strong>{data.title || "Base de dados sem título"}{viewLabel && <span className="cv-origin"> / {viewLabel}</span>}</strong>
        {controls}
        {record?.path && <div className="ci-header-actions" ref={setActionHost} />}
        <button type="button" aria-label="Fechar item" title="Fechar item" onClick={close}>
          <X size={16} />
        </button>
      </header>
      <div
        className="ci-content"
        onFocusCapture={(event) => {
          const target = event.target;
          if (target.closest(".ci-content") !== event.currentTarget) return;
          if (target.matches(".tiptap, .ci-title")) {
            writing.current = target.matches(".tiptap") ? target : null;
          }
        }}
        onClick={(event) => {
          // Keep keyboard focus on the summary. Pointer users can resume typing
          // at the editor's own mapped selection after closing the last group.
          const root = event.currentTarget;
          const summary = (event.target as Element).closest(
            "summary.ci-disclosure",
          );
          const host = writing.current;
          if (
            !event.detail ||
            !host ||
            !summary?.parentElement?.hasAttribute("open") ||
            summary.closest(".ci-content") !== root
          )
            return;
          requestAnimationFrame(() => {
            if (
              document.activeElement === summary &&
              host.isConnected &&
              !root.querySelector(
                ".ci-more[open], .cr-links[open]",
              )
            )
              host.editor?.view.focus();
          });
        }}
      >
        {record ? (
          <Suspense fallback={<>{heading}<p className="ci-record-status" role="status">Abrindo registro…</p></>}>
            <RecordBody path={record.path} heading={heading} readOnly={readOnly} actionHost={actionHost} move={move} archive={archive} title={item.name || "Item sem nome"} />
          </Suspense>
        ) : heading}
      </div>
      {!record?.path && (move || remove) && <footer>{move}{remove}</footer>}
    </>
  );
}
