import { CompactPropertyDate } from "./PropertyDate";
import { DateReminder } from "./DateReminder";
import { PropertyMenu } from "./PropertyEditor";
import { useGalleryRecordCover } from "./GalleryRecordCover";
import { automaticProperties } from "../../../../packages/contracts/collection-property";
import { useState, useRef, type ReactNode } from "react";
import { CalendarDays, Check, FileText, Ellipsis, X } from "lucide-react";
import { type Field, type Row } from "./CollectionData";
import { periodLabel } from "./timelinePeriod";
import type { Reschedule } from "./CollectionTimeline";
import { validPeriod } from "../../../../packages/contracts/collection-period";
import "./gallery.css";
const name = (row: Row) => row.name || "Item sem nome";
export function InlinePeriod({ row, save, label = "Período de " + name(row) }: { row: Row; save: Reschedule; label?: string }) {
  const [draft, set] = useState<{
    initial?: string;
    start: string;
    end: string;
  }>();
  const [error, report] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  function close() {
    set(undefined);
    requestAnimationFrame(() =>
      trigger.current?.focus({ preventScroll: true }),
    );
  }
  if (!draft)
    return (
      <button
        type="button"
        ref={trigger}
        className="cg-dates"
        aria-label={label + " · " + periodLabel(row.period)}
        onClick={() => {
          const [start = "", end = ""] = row.period?.split("/") ?? [];
          report("");
          set({ initial: row.period, start, end });
        }}
      >
        <CalendarDays size={13} />
        {row.period ? periodLabel(row.period) : "Definir data"}
      </button>
    );
  const changed = draft.initial !== row.period;
  function confirm() {
    if (!draft) return;
    const period = draft.end
      ? draft.start + "/" + draft.end
      : draft.start || undefined;
    if (period !== undefined && !validPeriod(period)) {
      report("Confira o início e o fim do período.");
      return;
    }
    if (!save(row.id, draft.initial, period)) {
      report("A data mudou. Feche para ver a atualização.");
      return;
    }
    close();
  }
  return (
    <div
      className="cg-period"
      role="group"
      aria-label={label}
      onKeyDown={(e) => {
        if (
          e.key === "Escape" ||
          (e.key === "Enter" && e.target instanceof HTMLInputElement)
        ) {
          e.preventDefault();
          e.stopPropagation();
          if (e.key === "Escape") close();
          else if (!changed) confirm();
        }
      }}
    >
      <label>
        Início
        <input
          type="date"
          autoFocus
          min="1000-01-01"
          max="9999-12-31"
          value={draft.start}
          onChange={(e) => {
            report("");
            set({
              ...draft,
              start: e.target.value,
              end: e.target.value ? draft.end : "",
            });
          }}
        />
      </label>
      <label>
        Fim
        <input
          type="date"
          min={draft.start}
          max="9999-12-31"
          disabled={!draft.start}
          value={draft.end}
          onChange={(e) => {
            report("");
            set({ ...draft, end: e.target.value });
          }}
        />
      </label>
      <DateReminder fieldId="period" rowId={row.id} value={row.period??""} changed={(draft.end?draft.start+"/"+draft.end:draft.start)!==(row.period??"")}/>
      {(changed || error) && (
        <p role="alert">
          {changed ? "A data mudou. Feche para ver a atualização." : error}
        </p>
      )}
      <div>
        <button type="button" onClick={close}>
          <X size={14} />
          Cancelar
        </button>
        <button type="button" disabled={changed} onClick={confirm}>
          <Check size={14} />
          Aplicar
        </button>
      </div>
    </div>
  );
}
import {cardTint,AttachmentPreview,openCardBody} from "./CardPreview";
type GalleryProps = {
  cardHidden?:string[];
  recordMeta?:Map<string,import("./RecordProperties").RecordProperty>;
  tint?:import("./ViewEngine").Column;
  selected?: string;
  fields: Field[];
  rows: Row[];
  cover?: string;
  edit: (id: string) => void;
  reschedule: Reschedule;
  statusControl: (r: Row) => ReactNode;
  content: (r: Row, f: Field) => ReactNode;
  preview: (r: Row, f: Field) => string;
};

export function CollectionGallery({ rows, ...props }: GalleryProps) {
  if (!rows.length) return <p className="cv-view-empty">Nenhum item nesta vista.</p>;
  return <div className="cv-gallery">{rows.map(row => <GalleryCard key={row.id} {...props} row={row} />)}</div>;
}

function GalleryCard({ cardHidden,recordMeta,tint,row, fields, cover, selected, edit, statusControl, reschedule, content, preview }: Omit<GalleryProps, "rows"> & { row: Row }) {
  const card = useRef<HTMLElement>(null);
  const appearance = useGalleryRecordCover(card, row, !cover || cover === "page" || cover==="content",cover==="content");
  const image = appearance?.cover;
  const title = name(row);
  const visibleFields = cardHidden ? fields.filter(f => !cardHidden.includes(f.id)) : [];
  const featured = fields.find(field => field.id === cover);
  const audit = new Set(["sequence", ...automaticProperties]);
  const facts = fields.filter(field => !field.spec || !audit.has(field.spec.kind))
    .map(field => ({ field, value: preview(row, field) }))
    .filter(fact => fact.value);
  const preferred = featured && facts.find(fact => fact.field.id === featured.id);
  const lead = preferred ?? (cover === "period" ? undefined : facts[0]);
  return (
    <article ref={card} className="cg-card" onClick={event=>openCardBody(event,()=>edit(row.id))} data-collection-row={row.id}
      {...cardTint(tint,row)} data-stage={row.status} aria-current={selected === row.id || undefined} aria-label={title}>
      <button type="button" className="cg-open" aria-label={"Abrir " + title} onClick={() => edit(row.id)}>
        {cover==="content"&&appearance?.excerpt&&<span className="vq-excerpt">{appearance.excerpt}</span>}
        {featured?.spec?.kind==="files"&&<AttachmentPreview row={row} field={featured} resource={recordMeta?.get(row.id.toLowerCase())?.assetId}/>}
        {image && <span aria-hidden="true" className="cg-page-cover"
          data-cover={image.startsWith("data:") ? "custom" : image}
          style={{
            backgroundImage: image.startsWith("data:") ? 'url("' + image + '")' : undefined,
            backgroundPosition: "center " + (appearance.position ?? "50") + "%",
          }} />}
        <span className="cg-caption">
          {appearance?.icon ? <span className="cg-page-icon" aria-hidden="true">{appearance.icon}</span> : <FileText size={17} aria-hidden="true" />}
          <strong>{title}</strong>
        </span>
      </button>
      <div className="cg-meta">
        <div className="cg-status">{statusControl(row)}</div>
        {cardHidden&&preferred&&!["files","button"].includes(preferred.field.spec?.kind??"")&&cardHidden.includes(preferred.field.id)&&<span className="cg-fact">{preferred.value}</span>}
        {!cardHidden&&lead && <span className="cg-fact" title={lead.field.label + " · " + lead.value}>{lead.value}</span>}
        {cover === "period" && row.period && <span className="cg-fact">{periodLabel(row.period)}</span>}
      </div>
      {visibleFields.length > 0 && (
        <CompactPropertyDate.Provider value>
          <dl className="cg-facts">
            {visibleFields.map(field => (
              <div key={field.id} data-kind={field.spec?.kind ?? "text"}>
                <dt title={field.label}>{field.label || "Sem nome"}</dt>
                <dd>{content(row, field)}</dd>
              </div>
            ))}
          </dl>
        </CompactPropertyDate.Provider>
      )}
      <details className="cg-properties">
        <summary aria-label={"Propriedades de " + title} title="Propriedades">
          <Ellipsis size={17} aria-hidden="true" />
        </summary>
        <CompactPropertyDate.Provider value>
        <div className="cg-edit-fields">
          <div className="cg-field"><small>Período</small><InlinePeriod row={row} save={reschedule} /></div>
          {fields.map(field => (
            field.spec?.kind === "button" ? (
              <div className="cg-action" key={field.id}>
                {content(row, field)}
                <PropertyMenu field={field} iconOnly />
              </div>
            ) : (
              <div className="cg-field" key={field.id}>
                <PropertyMenu field={field} />
                <div className="cg-value">{content(row, field)}</div>
              </div>
            )
          ))}
        </div>
        </CompactPropertyDate.Provider>
      </details>
    </article>
  );
}
