import { ExpressionEditor } from "./ExpressionEditor";
import { editExpression, expressionText, rowExpression } from "../../../../packages/content/row-expression";
import { AutomationOrigin, buttonIcons, buttonAutomationPath } from "./ButtonAutomations";
import { service } from "./model";
import { StatusPicker } from "./StatusPicker";
import { PropertyDate, propertyDateLabel } from "./PropertyDate";
import { ChoiceEditor, PropertyMenu, PropertyScope } from "./PropertyEditor";
import { formulaOperand } from "./CollectionRollup";
import { parseRelationAddress } from "../../../../packages/contracts/collection-property";
import { useDirectoryStatus, useLibraryCollections } from "./RelationLibrary";
import { useContext, useRef, useState } from "react";
import {
  ArrowUpRight,
  ArrowDownToLine,
  ChevronLeft,
  ChevronRight,
  Search,
  List,
  ListChecks,
  Check,
  Mail,
  Phone,
  Users,
  MapPin,
  CircleDashed,
  Sigma,
  Plus,
  Type,
  Hash,
  SquareCheck,
  Link2,
  CalendarDays,
  FunctionSquare,
  Paperclip, MousePointer2, Clock3, Fingerprint, UserRound,
} from "lucide-react";
import type {
  ButtonSpec,
  RollupSpec,
  PropertySpec,
} from "../../../../packages/contracts/collection-property";
import { peoplePerCell, validSpec } from "../../../../packages/contracts/collection-property";
import { collectionLimits, statusChoices, statusValue, type CollectionData, type Row, type Field } from "./CollectionData";
import { useRelations, relationRows } from "./CollectionRelations";
import {
  RollupSettings,
  RollupDescription,
  RollupCell,
} from "./RollupControls";
import { calculateRollup, type CollectionIndex } from "./CollectionRollup";
import { RelationPicker } from "./RelationPicker";

import { periodLabel } from "./timelinePeriod";
import { useLibraryPopover } from "./LibraryPopover";
import { RecordContext } from "./RecordContext";
import { RecordFiles, type RecordProperty, recordPropertyText } from "./RecordProperties";
import { ButtonActionSettings, buttonActions,stepNames } from "./ButtonAutomations";
import { PlaceInput } from "./CollectionMap";
export const labels = {
  text: "Texto",
  number: "Número",
  checkbox: "Caixa de seleção",
  select: "Seleção",
  multiSelect: "Seleção múltipla",
  date: "Data",
  url: "URL",
  email: "E-mail",
  phone: "Telefone",
  status: "Status",
  place: "Local",
  person: "Pessoa",
  relation: "Relação",
  duration: "Duração em dias",
  formula: "Fórmula",
  rollup: "Agregação",
  lookup: "Consultar valor",
  files: "Arquivos e mídia",
  button: "Botão",
  sequence: "ID sequencial",
  createdAt: "Data de criação",
  createdBy: "Criado por",
  editedAt: "Última edição",
  editedBy: "Editado por",
};
export const propertyIcons = {
  text: Type,
  number: Hash,
  checkbox: SquareCheck,
  select: List,
  multiSelect: ListChecks,
  date: CalendarDays,
  url: Link2,
  email: Mail,
  phone: Phone,
  status: CircleDashed,
  place: MapPin,
  person: Users,
  relation: Link2,
  duration: CalendarDays,
  formula: FunctionSquare,
  rollup: Sigma,
  lookup: ArrowDownToLine,
  files: Paperclip,
  button: MousePointer2,
  sequence: Fingerprint,
  createdAt: Clock3,
  createdBy: UserRound,
  editedAt: Clock3,
  editedBy: UserRound,
};
const propertyGroups = [
  { label: "Básicas", types: ["text", "number", "select", "multiSelect", "status", "date", "person", "checkbox", "url", "email", "phone", "place", "files"] },
  { label: "Relações e cálculos", types: ["relation", "lookup", "rollup", "formula", "duration"] },
  { label: "Ações e metadados", types: ["button", "sequence", "createdAt", "createdBy", "editedAt", "editedBy"] },
] as const;
const setupRequired = new Set<keyof typeof labels>(["relation", "lookup", "rollup", "formula", "select", "multiSelect", "button", "sequence"]);
const normalize = (value: string) =>
  value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("pt-BR").trim();
const operators = ["+", "-", "*", "/"] as const;
const standardFields = [
  { id: "name", label: "Nome" },
  { id: "status", label: "Status" },
  { id: "period", label: "Período" },
];

function lookupFields(data: CollectionData) {
  return [...standardFields, ...data.fields.filter(canLookUp)];
}
function canLookUp({ spec }: Field) {
  return !spec || ["number", "checkbox", "date", "url", "email", "phone",
    "select", "multiSelect", "status", "place"].includes(spec.kind);
}
function choiceLabel(options: string[], value: string) {
  return value ? value.split(",").map(index => options[Number(index)]).filter(Boolean).join(", ") : "";
}

function lookupValue(
  spec: Extract<PropertySpec, { kind: "lookup" }>,
  row: Row,
  collections: CollectionIndex,
  id: string,
):string {
  const link = collections.get(id)?.fields.find(field => field.id === spec.relationId)?.spec;
  if (link?.kind !== "relation") return "Relação indisponível";
  const value = row.cells[spec.relationId];
  if (!value) return "";
  if(value.includes(","))return value.split(",").map(v=>lookupValue(spec,{...row,cells:{...row.cells,[spec.relationId]:v}},collections,id)).join(", ");
  const target = collections.get(link.collectionId ?? id);
  const related = target?.rows.find(item => item.id === value);
  if (!target || !related) return "Item indisponível";
  if (spec.fieldId === "name") return related.name;
  if (spec.fieldId === "status")
    return statusChoices(target.statusOptions).find(status => status.id === statusValue(related, target.statusOptions))?.label ?? "";
  if (spec.fieldId === "period") return related.period ? periodLabel(related.period) : "";
  const field = target.fields.find(field => field.id === spec.fieldId);
  if (!field || !canLookUp(field))
    return "Propriedade indisponível";
  const cell = related.cells[field.id];
  if (field.spec?.kind === "date" && cell) return propertyDateLabel(cell,field.presentation?.format);
  if (field.spec?.kind === "status") return statusChoices(target.statusOptions).find(status => status.id === cell)?.label ?? "";
  if (field.spec?.kind === "select" || field.spec?.kind === "multiSelect")
    return choiceLabel(field.spec.options, cell ?? "");
  return field.spec?.kind === "checkbox" && cell ? (cell === "true" ? "Sim" : "Não") : cell ?? "";
}
export function fieldValue(
  field: Field,
  row: Row,
  rows: Row[],
  collections: CollectionIndex,
  id: string,
  members?: ReadonlyMap<string, string>,
  metadata?: RecordProperty,
) {
  const value = row.cells[field.id] ?? "",
    spec = field.spec;
  if (!spec) return value;
  switch (spec.kind) {
    case "files":
    case "button":
      return "";
    case "sequence":
    case "createdAt":
    case "createdBy":
    case "editedAt":
    case "editedBy":
      return recordPropertyText(spec, metadata, members);
    case "select":
    case "multiSelect":
      return choiceLabel(spec.options, value);
    case "lookup":
      return lookupValue(spec, row, collections, id);
    case "rollup":
      return (
        calculateRollup(spec, collections, id, row.id)?.text ??
        "Origem indisponível"
      );
    case "relation":
      return !value
        ? ""
        : value.split(",").map(key=>(collections.get(spec.collectionId??id)?.rows??rows).find(r=>r.id===key)?.name??"Item indisponível").join(", ");
    case "checkbox":
      return value === "true" ? "Sim" : "Não";
    case "duration": {
      if (!row.period) return "";
      const [from, to = from] = row.period.split("/");
      return String((Date.parse(to) - Date.parse(from)) / 86400000 + 1);
    }
    case "number":
    case "url":
    case "email":
    case "phone":
    case "place":
      return value;
    case "person":
      return value.split(",").map(member => members?.get(member) ?? "").filter(Boolean).join(", ");
    case "status":
      return statusChoices(collections.get(id)?.statusOptions).find(status => status.id === value)?.label ?? "";
    case "date":
      return value ? propertyDateLabel(value,field.presentation?.format) : "";
    case "formula": {
      if("expression" in spec){
        const data=collections.get(id);
        if(!data)return "Base indisponível";
        try{return expressionText(rowExpression(spec.expression,row,data,{resolve:f=>{
          if(f.spec?.kind==="rollup")return calculateRollup(f.spec,collections,id,row.id)?.numeric;
          if(f.spec?.kind==="lookup")return lookupValue(f.spec,row,collections,id);
          if(f.spec?.kind==="relation"){
            const dest=collections.get(f.spec.collectionId??id);
            return row.cells[f.id]?.split(",").flatMap(k=>dest?.rows.filter(r=>r.id===k).map(r=>r.name)??[])??[];
          }
          if(f.spec?.kind==="person")return row.cells[f.id]?.split(",").flatMap(k=>members?.get(k)??[])??[];
          return undefined;
        }}))}catch(e){return (e as Error).message}
      }
      const a = formulaOperand(collections, id, row, spec.left);
      const b = formulaOperand(collections, id, row, spec.right);
      if (typeof a === "string") return a;
      if (typeof b === "string") return b;
      if (a === undefined || b === undefined) return "";
      const result =
        spec.operator === "+"
          ? +a + +b
          : spec.operator === "-"
            ? +a - +b
            : spec.operator === "*"
              ? +a * +b
              : +a / +b;
      return Number.isFinite(result)
        ? result.toLocaleString("pt-BR", { maximumFractionDigits: 6 })
        : "Indefinido";
    }
  }
}
export function PropertyCell({
  field,
  rows,
  row,
  label,
  value,
  save,
  metadata,
  onAction,
  afterSequence, beforeSequence,
  changeFile,
}: {
  field: Field;
  rows: Row[];
  row?: Row;
  label: string;
  value: string;
  save: (v: string) => void;
  metadata?: RecordProperty;
  onAction?: (spec: ButtonSpec) => void | Promise<void>;
  beforeSequence?:()=>Promise<boolean>;afterSequence?:()=>void;
  changeFile?: (id: string, add: boolean) => boolean;
}) {
  const { id, collections, open } = useRelations();
  const propertyScope=useContext(PropertyScope);
  const record = useContext(RecordContext);
  switch (field.spec?.kind) {
    case "files":
      return <RecordFiles {...{ label, value, changeFile }} resource={metadata?.assetId} />;
    case "button":
      return <PropertyButton rowId={row?.id} fieldId={field.id} beforeSequence={beforeSequence} afterSequence={afterSequence} confirmAction={field.presentation?.confirm} {...{ label, onAction }} spec={field.spec} caption={field.spec.caption||field.label} />;
    case "sequence":
    case "createdAt":
    case "createdBy":
    case "editedAt":
    case "editedBy": {
      const members = record?.context.members ?? [];
      return <output aria-label={label} className="cv-record-meta">
        {recordPropertyText(field.spec, metadata, new Map(members.map(member => [member.id, member.displayName]))) || "—"}
      </output>;
    }
    case "person":
      return <PeopleCell single={field.presentation?.single} {...{ label, value, save }} />;
    case "status":
      return <StatusPicker label={label} value={value} options={collections.get(id)?.statusOptions}
        allowEmpty onChange={change=>{if("choice" in change)save(change.choice)}}/>;
    case "place":
      return <PlaceInput row={{ location: value }} label={label} save={next => save(next ?? "")} />;
    case "select":
    case "multiSelect":
      return <ChoiceEditor field={field} rowId={row?.id}
        {...{ label, value, save }} />;
    case "date":
      return <PropertyDate fieldId={field.id} rowId={row?.id} {...{value,label,save}} format={field.presentation?.format}/>;
    case "url":
    case "email":
    case "phone":
      return <ContactCell kind={field.spec.kind} {...{ label, value, save }} />;
    case "rollup":
      return row ? (
        <RollupCell spec={field.spec} rowId={row.id} label={label} />
      ) : null;
    case "formula":
    case "duration":
    case "lookup":
      return row ? (
        <output aria-label={label}>
          {fieldValue(field, row, rows, collections, id,new Map(record?.context.members.map(m=>[m.id,m.displayName]))) || "—"}
        </output>
      ) : null;
    case "checkbox":
      return (
        <input
          type="checkbox"
          aria-label={label}
          checked={value === "true"}
          onChange={(e) => save(String(e.target.checked))}
        />
      );
    case "relation": {
      const collectionId = field.spec.collectionId ?? id;
      const options = relationRows(field, rows, collections);
      const targets = options.filter((r) => value.split(",").includes(r.id));
      const external =
        field.spec.collectionId && field.spec.collectionId !== id;
      const title = external
        ? (collections.get(collectionId)?.title ?? "Base de dados indisponível")
        : "";
      return (
        <span className="cr-cell" title={title}>
          <RelationPicker multiple={field.spec.multiple}
            create={row && propertyScope && (!parseRelationAddress(collectionId)||collections.has(collectionId)) ? name=>propertyScope.update({before:field,link:{name,expected:value}},row.id):undefined}
            {...{ label, value, save }}
            rows={options}
            selfId={external ? undefined : row?.id}
          />
          {open && row && targets.map(target=>(
            <button
              type="button"
              key={target.id} className="cr-open"
              title="Abrir item relacionado"
              aria-label={
                "Abrir item relacionado · " + (target.name || "Item sem nome")
              }
              onClick={() => open({ collectionId, rowId: target.id })}
            >
              <ArrowUpRight size={16} />
            </button>
          ))}
        </span>
      );
    }
    case "number":
      return <NumericCell {...{field,label,value,save}}/>;
    default:
      return (
        <input
          aria-label={label}
          maxLength={collectionLimits.value}
          value={value}
          placeholder="—"
          onChange={(e) => save(e.target.value)}
        />
      );
  }
}

function PropertyButton({
  confirmAction,
  label,
  caption,
  spec,
  onAction,
  fieldId,
  rowId,
  beforeSequence,
  afterSequence,
}: {
  rowId?: string;
  fieldId: string;
  beforeSequence?: () => Promise<boolean>;
  afterSequence?: () => void;
  confirmAction?: boolean;
  label: string;
  caption: string;
  spec: ButtonSpec;
  onAction?: (spec: ButtonSpec) => void | Promise<void>;
}) {
  const [running, setRunning] = useState(false);
  const { id } = useRelations();
  const record = useContext(RecordContext);
  const room =
    useContext(AutomationOrigin) ??
    (record && !record.path ? record.roomId : "");
  const Icon = buttonIcons[spec.icon ?? "pointer"];
  const title = buttonActions[spec.action];
  const dialog = useLibraryPopover("start");
  async function run() {
    if (!onAction || running) return;
    setRunning(true);
    try {
      if (spec.action === "sequence") {
        if (!record || !room || !rowId) {
          record?.context.notify("Disponível na base compartilhada de origem.");
          return;
        }
        if (beforeSequence && !(await beforeSequence()))
          return record.context.notify("Aguarde a sincronização da página.");
        const result = await service(record.context).post<{
          statuses: string[];
        }>(
          buttonAutomationPath(room, id) + "/sequence",
          { rowId, fieldId, expected: spec },
          crypto.randomUUID(),
        );
        afterSequence?.();
        if (result.statuses.includes("unavailable"))
          record.context.notify("Um destino da automação está indisponível.");
        else record.context.notify("Sequência executada.");
        if (spec.steps.at(-1)?.action === "open")
          await onAction({ kind: "button", action: "open" });
      } else await onAction(spec);
    } catch {
      record?.context.notify(
        "A sequência não foi salva. Confira permissões, valores e automações atuais.",
      );
    } finally {
      setRunning(false);
    }
  }
  return (
    <span>
      <button
        type="button"
        className="cv-record-action"
        disabled={!onAction || running}
        ref={dialog.trigger}
        aria-label={spec.caption ? spec.caption + " · " + label : label}
        title={title}
        aria-haspopup={confirmAction ? "dialog" : undefined}
        onClick={() => (confirmAction ? dialog.toggle() : void run())}
      >
        <Icon size={13} aria-hidden="true" />
        {running ? "Executando…" : caption || title}
      </button>
      {confirmAction && (
        <div
          role="dialog"
          aria-label={"Confirmar " + caption}
          className="library-popover prop-menu db-confirm"
          popover="auto"
          ref={dialog.panel}
          id={dialog.id}
          onToggle={dialog.sync}
          onKeyDown={dialog.navigate}
        >
          <div className="library-popover-heading">
            {caption} · {title}
          </div>
          {spec.action === "sequence" && (
            <ol>
              {spec.steps.map((step, i) => (
                <li key={i}>{stepNames[step.action]}</li>
              ))}
            </ol>
          )}
          <div className="db-footer">
            <button type="button" data-popover-option onClick={dialog.close}>
              Cancelar
            </button>
            <button
              type="button"
              className="db-apply"
              data-popover-option
              onClick={() => {
                dialog.close();
                void run();
              }}
            >
              Executar
            </button>
          </div>
        </div>
      )}
    </span>
  );
}

function PeopleCell({ single, label, value, save }: {
  single?: boolean;
  label: string;
  value: string;
  save: (value: string) => void;
}) {
  const scope = useContext(RecordContext);
  const options = (scope?.context.members ?? []).filter(member => !member.status || member.status === "ACTIVE");
  return <ChoiceCell choices={options.map(member => ({ key: member.id, name: member.displayName }))}
    multiple={!single} searchable limit={single ? undefined : peoplePerCell} {...{ label, value, save }} />;
}

function ChoiceCell({ options, choices, multiple, searchable, limit, label, value, save }: {
  options?: string[];
  choices?: { key: string; name: string }[];
  multiple: boolean;
  searchable?: boolean;
  limit?: number;
  label: string;
  value: string;
  save: (value: string) => void;
}) {
  const picker = useLibraryPopover();
  const [query, setQuery] = useState("");
  const items = choices ?? options?.map((name, index) => ({ key: String(index), name })) ?? [];
  const names = new Map(items.map(option => [option.key, option.name]));
  const selected = value ? value.split(",") : [];
  const visible = searchable && picker.open
    ? items.filter(option => normalize(option.name).includes(normalize(query))).slice(0, 50)
    : items;
  const caption = selected.map(key => names.get(key) ?? "Indisponível").join(", ");
  return (
    <span className="cv-choice">
      <button type="button" ref={picker.trigger} aria-label={label + " · " + (caption || "Selecionar")}
        aria-haspopup="dialog" aria-expanded={picker.open} aria-controls={picker.id}
        popoverTarget={picker.id} onClick={event => {
          event.preventDefault();
          setQuery("");
          picker.toggle(searchable ? "input" : undefined);
        }}>
        {selected.length ? selected.map(key => <span className="cv-choice-tag" key={key}>{names.get(key) ?? "Indisponível"}</span>) : "Selecionar"}
      </button>
      <div className="library-popover db-people" ref={picker.panel} id={picker.id} popover="auto"
        role="dialog" aria-label={label} onKeyDown={picker.navigate} onToggle={picker.sync}>
        {searchable && <div className="db-search"><Search size={15} aria-hidden /><input aria-label="Buscar pessoas" placeholder="Buscar pessoas…" value={query}
          onChange={event => setQuery(event.target.value)} /></div>}
        {(!searchable || picker.open) && visible.map(({ name, key }) => {
          const active = selected.includes(key);
          return (
            <button type="button" data-popover-option className="library-popover-option"
              key={key} aria-pressed={active} disabled={!active && limit !== undefined && selected.length >= limit} onClick={() => {
                const next = active ? selected.filter(value => value !== key) : multiple ? [...selected, key] : [key];
                save(next.join(","));
                if (!multiple) picker.close();
              }}>
              <span>{name}</span>
              {active && <Check size={15} aria-hidden="true" />}
            </button>
          );
        })}
        {searchable && picker.open && !visible.length && <small>Nenhuma pessoa encontrada.</small>}
        {selected.some(key => !names.has(key)) && (
          <button type="button" data-popover-option className="library-popover-option"
            onClick={() => save(selected.filter(key => names.has(key)).join(","))}>Limpar opções indisponíveis</button>
        )}
      </div>
    </span>
  );
}

function ContactCell({ kind, label, value, save }: {
  kind: "url" | "email" | "phone";
  label: string;
  value: string;
  save: (value: string) => void;
}) {
  const text = value.trim();
  let href: string | undefined;
  if (kind === "email" && /^[^\s@?&#]+@[^\s@?&#]+\.[^\s@?&#]+$/.test(text))
    href = "mailto:" + encodeURIComponent(text).replace("%40", "@");
  if (kind === "phone" && /^\+?[0-9][0-9 .()\-]{3,}$/.test(text))
    href = "tel:" + text.replace(/[ .()\-]/g, "");
  if (kind === "url") {
    try {
      const url = new URL(text);
      if (url.protocol === "https:" || url.protocol === "http:") href = url.href;
    } catch { /* An incomplete URL can still be edited. */ }
  }
  return (
    <span className="cv-contact">
      <input type="text" inputMode={kind === "phone" ? "tel" : kind}
        aria-label={label} value={value} maxLength={collectionLimits.value} placeholder="—"
        onChange={event => save(event.target.value)} />
      {href && (
        <a href={href} target={kind === "url" ? "_blank" : undefined} rel="noopener noreferrer"
          aria-label={(kind === "email" ? "Enviar e-mail" : kind === "phone" ? "Ligar" : "Abrir link") + " · " + label}>
          <ArrowUpRight size={15} aria-hidden="true" />
        </a>
      )}
    </span>
  );
}
export function PropertySettings({
  fields,
  rename,
  revise,
  reviseAction,
  create,
}: {
  fields: Field[];
  revise: (id: string, prev: RollupSpec, next: RollupSpec | null) => boolean;
  reviseAction?: (id: string, previous: PropertySpec, next: PropertySpec) => void;
  rename: (id: string, name: string) => void;
  create: () => void;
}) {
  const { collections } = useRelations();
  const [selected, select] = useState("");
  const [query, search] = useState("");
  const [editing, setEditing] = useState<RollupSpec>();
  const [confirming, confirmRemoval] = useState(false);
  const field = fields.find(item => item.id === selected);
  const list = fields.filter(item => normalize(item.label || "Sem nome").includes(normalize(query)));
  const detail = useRef<HTMLInputElement>(null);
  const listBody = useRef<HTMLDivElement>(null);

  function start(id: string) {
    select(id);
    setEditing(undefined);
    confirmRemoval(false);
    requestAnimationFrame(() => detail.current?.focus({ preventScroll: true }));
  }

  function back() {
    select("");
    setEditing(undefined);
    requestAnimationFrame(() => {
      const buttons = listBody.current?.querySelectorAll<HTMLButtonElement>("button[data-field]");
      [...(buttons ?? [])].find(button => button.dataset.field === selected)?.focus({ preventScroll: true });
    });
  }

  if (field) {
    const spec = field.spec;
    const type = spec?.kind ?? "text";
    const Icon = propertyIcons[type];
    const operandName = (id: string) => fields.find(item => item.id === id)?.label || "Indisponível";
    return (
      <section className="cv-properties" aria-label="Propriedades da base de dados">
        <button type="button" className="cv-property-back" onClick={back}>
          <ChevronLeft size={15} aria-hidden="true" /> Todas as propriedades
        </button>
        <label className="cv-property-name">
          Nome da coluna
          <input ref={detail} placeholder="Sem nome" value={field.label} maxLength={collectionLimits.label}
            onChange={event => rename(field.id, event.target.value)} />
        </label>
        <PropertyMenu field={field} />
        <div className="cv-property-type"><Icon size={16} aria-hidden="true" /> {labels[type]}</div>
        {spec?.kind === "button" && reviseAction && (
          <ButtonActionSettings key={field.id} spec={spec} change={next => reviseAction(field.id, spec, next)} />
        )}
        {spec?.kind === "sequence" && (
          <div className="cv-property-source"><small>Formato</small><span>{spec.prefix ? spec.prefix + "-1" : "1"}</span></div>
        )}
        {spec?.kind === "relation" && (
          <div className="cv-property-source">
            <small>Base relacionada</small>
            <span>{spec.collectionId
              ? collections.get(spec.collectionId)?.title ?? "Base de dados indisponível"
              : "Esta base de dados"}</span>
          </div>
        )}
        {spec?.kind === "lookup" && (
          <div className="cv-property-source">
            <small>Relação usada</small><span>{operandName(spec.relationId)}</span>
          </div>
        )}
        {spec?.kind === "formula" && (
          <div className="cv-property-source">
            <small>Expressão</small>
            <span>{"expression" in spec?editExpression(spec.expression,fields):operandName(spec.left)+" "+spec.operator+" "+operandName(spec.right)}</span>
          </div>
        )}
        {spec?.kind === "rollup" && (
          <div className="ru-edit">
            {!editing ? (
              <>
                <RollupDescription spec={spec} />
                <button type="button" onClick={() => {
                  confirmRemoval(false);
                  setEditing(spec);
                }}>Editar cálculo</button>
              </>
            ) : (
              <>
                {JSON.stringify(editing) !== JSON.stringify(spec) ? (
                  <p role="alert">O cálculo mudou em outra sessão. Feche e abra de novo para revisar.</p>
                ) : confirming ? (
                  <>
                    <p>Remover esta coluna calculada?</p>
                    <button type="button" onClick={() => {
                      if (revise(field.id, editing, null)) back();
                    }}>Confirmar remoção</button>
                  </>
                ) : (
                  <>
                    <RollupSettings initial={editing} add={(_, next) => {
                      if (revise(field.id, editing, next)) setEditing(undefined);
                    }} />
                    <button type="button" onClick={() => confirmRemoval(true)}>Remover agregação</button>
                  </>
                )}
                <button type="button" onClick={() => setEditing(undefined)}>Cancelar</button>
              </>
            )}
          </div>
        )}
      </section>
    );
  }

  return (
    <section className="cv-properties" aria-label="Propriedades da base de dados">
      {fields.length > 5 && (
        <label className="library-filter-search">
          <Search size={15} aria-hidden="true" />
          <input aria-label="Buscar propriedades" placeholder="Buscar propriedades…" value={query}
            onChange={event => search(event.target.value)} />
        </label>
      )}
      <div className="cv-property-list" ref={listBody}>
        {list.map(item => {
          const type = item.spec?.kind ?? "text";
          const Icon = propertyIcons[type];
          return (
            <button type="button" data-field={item.id} className="cv-property-entry"
              key={item.id} onClick={() => start(item.id)}>
              <Icon size={16} aria-hidden="true" />
              <span><strong>{item.label || "Sem nome"}</strong><small>{labels[type]}</small></span>
              <ChevronRight size={15} aria-hidden="true" />
            </button>
          );
        })}
        {!list.length && <p className="cv-property-empty">{query ? "Nenhuma propriedade encontrada." : "Esta base ainda não tem colunas personalizadas."}</p>}
      </div>
      <footer className="cv-property-footer">
        <button type="button" data-add-property disabled={fields.length >= collectionLimits.fields} onClick={create}>
          <Plus size={15} aria-hidden="true" /> Adicionar coluna
        </button>
      </footer>
    </section>
  );
}

export function PropertyCreation({
  item = false,
  replacing, configureCurrent,
  fields,
  add,
}: {
  fields: Field[];
  item?: boolean;
  replacing?: Field; configureCurrent?: boolean;
  add: (name: string, spec?: PropertySpec, named?: boolean) => boolean;
}) {
  const { collections: scopedCollections, id: source } = useRelations();
  const directory = useDirectoryStatus();
  const typeSearch = useRef<HTMLInputElement>(null);
  const typeList = useRef<HTMLDivElement>(null);
  const config = useRef<HTMLDivElement>(null);
  const [name, setName] = useState("");
  const current=configureCurrent?replacing?.spec:undefined;
  const [kind, choose] = useState<keyof typeof labels | undefined>(current?.kind);
  const [typeQuery, setTypeQuery] = useState("");
  const [target, setTarget] = useState(current?.kind==="lookup"?current.relationId:current?.kind==="relation"?current.collectionId??source:"");
  const [query, setQuery] = useState("");
  const [lookupField, setLookupField] = useState(current?.kind==="lookup"?current.fieldId:"");
  const [expression,setExpression]=useState(current?.kind==="formula"?
    ("expression" in current?current.expression:"["+current.left+"] "+current.operator+" ["+current.right+"]"):"");
  const [button,setButton]=useState<ButtonSpec>({kind:"button",action:"open"});
  const [prefix, setPrefix] = useState("");
  const [optionText, setOptionText] = useState("");
  const [failed, setFailed] = useState(false);
  const discover = kind === "relation" || kind === "lookup" || kind === "rollup";
  const directoryCollections = useLibraryCollections(scopedCollections, discover);
  const collections = new Map([...directoryCollections,...scopedCollections]);

  const matching = [...collections].filter(([id, data]) =>
    normalize(id === source ? "Esta base de dados " + data.title : data.title).includes(normalize(query)),
  );
  const relations = fields.filter(field => field.spec?.kind === "relation");
  const relation = relations.find(field => field.id === target)?.spec;
  const destination = relation?.kind === "relation"
    ? collections.get(relation.collectionId ?? source)
    : undefined;
  const availableFields = destination ? lookupFields(destination) : [];
  const options = optionText.split("\n").map(option => option.trim()).filter(Boolean);
  const optionSpec = (kind === "select" || kind === "multiSelect") ? { kind, options } : undefined;
  const sequenceSpec = { kind: "sequence" as const, ...(prefix.trim() ? { prefix: prefix.trim() } : {}) };
  const valid = kind === "button" ? validSpec(button) : kind === "sequence" ? validSpec(sequenceSpec) : kind === "formula"
    ? validSpec({kind:"formula",expression})
    : kind === "relation"
      ? !!target && collections.has(target)
      : kind === "lookup"
        ? availableFields.some(field => field.id === lookupField)
        : optionSpec ? validSpec(optionSpec) : true;
  const defaultName = (type: keyof typeof labels) => labels[type] + " " + (fields.length + 1);
  function save(fallback: string, spec?: PropertySpec) {
    const label = name.trim();
    if (add(label || fallback, spec, !!label)) {
      setName("");
      setFailed(false);
    } else setFailed(true);
  }
  function pick(type: keyof typeof labels) {
    if ((type==="select" || type==="multiSelect") && (replacing?.spec?.kind==="select" || replacing?.spec?.kind==="multiSelect")) {
      save(replacing.label,{...replacing.spec,kind:type}); return;
    }
    setFailed(false);
    if (!setupRequired.has(type)) {
      if (type === "text") save(defaultName(type));
      else if (type === "number" || type === "checkbox" || type === "duration" ||
        type === "date" || type === "url" || type === "email" || type === "phone" ||
        type === "status" || type === "place" || type === "person" || type === "files" ||
        type === "createdAt" || type === "createdBy" || type === "editedAt" || type === "editedBy")
        save(defaultName(type), { kind: type });
      return;
    }
    choose(type);
    setTarget("");
    setLookupField("");
    setQuery("");
    setOptionText("");
    setButton({kind:"button",action:"open"});setExpression("");
    setPrefix("");
    requestAnimationFrame(() => config.current?.querySelector<HTMLElement>("input:not(:disabled),select:not(:disabled),textarea,button:not(:disabled)")?.focus());
  }
  const groups = propertyGroups.map(group => ({
    ...group,
    types: group.types.filter(type => normalize(labels[type]).includes(normalize(typeQuery))),
  })).filter(group => group.types.length);
  if (fields.length >= collectionLimits.fields)
    return <p className="cv-column-limit">Limite de {collectionLimits.fields} propriedades.</p>;

  return (
    <section className="cv-property-create" aria-label={replacing?"Alterar tipo":item?"Adicionar propriedade":"Adicionar coluna"}>
      <label hidden={!!replacing}>
        {item ? null : "Nome da coluna"}
        <input aria-label={item ? "Nome da propriedade" : undefined} value={name}
          placeholder={kind ? defaultName(kind) : item ? "Nome da propriedade" : "Ex.: Edição"} maxLength={collectionLimits.label}
          onChange={event => setName(event.target.value)} />
      </label>
      {!kind ? (
        <>
          <label className="cv-column-search">
            <Search size={15} aria-hidden="true" />
            <input ref={typeSearch} value={typeQuery} aria-label="Buscar tipo de propriedade"
              placeholder="Buscar tipo…"
              onChange={event => setTypeQuery(event.target.value)}
              onKeyDown={event => {
                if (event.nativeEvent.isComposing) return;
                if (event.key === "Enter") {
                  event.preventDefault();
                  const first = groups[0]?.types[0];
                  if (first) pick(first);
                }
                if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                  event.preventDefault();
                  const buttons = [...(typeList.current?.querySelectorAll("button") ?? [])];
                  buttons.at(event.key === "ArrowDown" ? 0 : -1)?.focus();
                }
              }} />
          </label>
          <div className="cv-column-types" ref={typeList}
            onKeyDown={event => {
              if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
              const buttons = [...event.currentTarget.querySelectorAll("button")];
              const index = buttons.indexOf(event.target as HTMLButtonElement);
              if (index === -1) return;
              event.preventDefault();
              const next = index + (event.key === "ArrowDown" ? 1 : -1);
              if (next < 0 || next >= buttons.length) typeSearch.current?.focus();
              else buttons[next].focus();
            }}>
            {groups.map(({ label, types }) => (
              <div key={label} role="group" aria-label={label}>
                <small>{label}</small>
                {types.map(type => {
                  const Icon = propertyIcons[type];
                  return (
                    <button key={type} type="button" onClick={() => pick(type)}>
                      <Icon size={15} aria-hidden="true" />
                      <span>{labels[type]}</span>
                      {setupRequired.has(type) && <ChevronRight size={14} aria-hidden="true" />}
                    </button>
                  );
                })}
              </div>
            ))}
            {!groups.length && <small role="status">Nenhum tipo encontrado.</small>}
          </div>
        </>
      ) : (
        <>
          <button type="button" className="cv-column-back" onClick={() => {
            choose(undefined);
            requestAnimationFrame(() => typeSearch.current?.focus());
          }}>
            <ChevronLeft size={15} aria-hidden="true" /> Tipos de propriedade
          </button>
          <div className="cv-column-config" ref={config}>
          <strong>{labels[kind]}</strong>
            {kind==="button"&&<ButtonActionSettings spec={button} change={setButton} creating/>}
            {kind === "sequence" && (
              <label>Prefixo opcional
                <input value={prefix} maxLength={20} placeholder="Ex.: PAUTA"
                  onChange={event => setPrefix(event.target.value.toUpperCase())} />
                <small>Exemplo {valid && sequenceSpec.prefix ? sequenceSpec.prefix + "-1" : "1"}</small>
              </label>
            )}
            {optionSpec && (
              <label>
                Opções
                <textarea rows={4} maxLength={4900} value={optionText} placeholder={"Uma opção por linha"}
                  onChange={event => setOptionText(event.target.value)} />
                {options.length > 0 && !valid && <small>Use até 100 opções distintas de até 48 caracteres.</small>}
              </label>
            )}
            {kind === "relation" && (
              <>
                <label>
                  Base de dados relacionada
                  <input value={query} onChange={event => setQuery(event.target.value)}
                    placeholder="Buscar bases de dados…" />
                </label>
                <ul className="cv-relation-targets" aria-label="Bases de dados disponíveis">
                  {matching.map(([id, data]) => (
                    <li key={id}>
                      <button type="button" aria-pressed={target === id} onClick={() => setTarget(id)}>
                        <Link2 size={15} aria-hidden="true" />
                        {id === source ? "Esta base de dados" : data.title || "Base de dados sem título"}
                      </button>
                    </li>
                  ))}
                </ul>
                {!matching.length && directory !== "loading" && <small>Nenhuma base encontrada.</small>}
              </>
            )}
            {kind === "lookup" && (
              relations.length ? (
                <>
                  <ConfigChoice label="Coluna de relação" options={relations} value={target} placeholder="Escolha uma relação"
                    update={v=>{setTarget(v);setLookupField("")}}/>
                  {target && <ConfigChoice label="Propriedade a exibir" options={availableFields} value={lookupField}
                    placeholder={destination?"Escolha uma propriedade":"Base indisponível"} update={setLookupField}/>}
                </>
              ) : <small>Adicione uma coluna do tipo Relação e vincule os itens da outra base.</small>
            )}
            {(kind === "relation" || kind === "lookup" || kind === "rollup") && directory === "loading" &&
              <small role="status">Buscando bases de outras páginas…</small>}
            {(kind === "relation" || kind === "lookup" || kind === "rollup") && directory === "error" &&
              <small role="status">Bases de outras páginas indisponíveis.</small>}
            {kind==="formula"&&<ExpressionEditor source={expression} fields={fields} change={setExpression}
              preview={expression=>collections.get(source)?.rows.slice(0,3).map(row=>({name:row.name,value:fieldValue({id:"preview",rank:0,label:"",spec:{kind:"formula",expression}},row,[],collections,source)}))??[]}/>}
            {kind === "rollup" ? <RollupSettings initial={current?.kind==="rollup"?current:undefined} add={save} /> : (
              <button type="button" className="cv-create-column" disabled={!valid}
                onClick={() => {
                  switch (kind) {
                    case "button": return save(button.caption||buttonActions[button.action],button);
                    case "sequence": return save(defaultName(kind), sequenceSpec);
                    case "relation": return save(defaultName(kind), {kind,...(target===source?{}:{collectionId:target}),...(current?.kind==="relation"&&current.multiple?{multiple:true as const}:{})});
                    case "lookup": return save(defaultName(kind), { kind, relationId: target, fieldId: lookupField });
                    case "formula": return save(defaultName(kind), { kind, expression });
                    case "select":
                    case "multiSelect": return save(defaultName(kind), { kind, options });
                  }
                }}>
                {replacing ? "Aplicar configuração" : <><Plus size={15} aria-hidden="true" /> {item ? "Adicionar propriedade" : "Adicionar coluna"}</>}
              </button>
            )}
          </div>
        </>
      )}
      {failed && <small role="alert">A coluna não foi adicionada. Confira o espaço disponível na base.</small>}
    </section>
  );
}

function NumericCell({field,label,value,save}:{field:Field;label:string;value:string;save:(v:string)=>void}){
  const [focused,focus]=useState(false);
  const {format="decimal",digits}=field.presentation??{};
  const formatted=!focused && value!=="" && (format!=="decimal" || digits!==undefined);
  const style=format==="percent"?"percent": ["USD","BRL","EUR"].includes(format)?"currency":"decimal";
  return <input onFocus={()=>focus(true)} onBlur={()=>focus(false)} aria-label={label}
    type={formatted?"text":"number"} step="any" placeholder="—"
    value={formatted ? new Intl.NumberFormat("pt-BR",{style,...(style==="currency"?{currency:format}:{}),minimumFractionDigits:digits,maximumFractionDigits:digits}).format(Number(value)):value}
    onChange={e=>{if(!e.target.validity.badInput)save(e.target.value)}}/>
}

function ConfigChoice({label,value,options,update,placeholder}:{
  label:string;value:string;options:{id:string;label:string}[];update:(value:string)=>void;placeholder?:string
}){
  const [open,toggle]=useState(false);
  const trigger=useRef<HTMLButtonElement>(null);
  return <div className="prop-actions" role="group" aria-label={label}
    onKeyDown={event=>{
      if(open&&event.key==="Escape"){event.preventDefault();event.stopPropagation();toggle(false);trigger.current?.focus()}
    }}>
    <small>{label}</small>
    <button type="button" ref={trigger} aria-expanded={open} disabled={!options.length} onClick={()=>toggle(!open)}>
      {options.find(o=>o.id===value)?.label||placeholder||"Selecionar"} <ChevronRight size={14}/>
    </button>
    {open&&options.map(o=><button type="button" data-popover-option key={o.id} aria-pressed={o.id===value}
      onClick={()=>{update(o.id);toggle(false);trigger.current?.focus()}}>{o.label}{o.id===value&&<Check size={14}/>}</button>)}
  </div>
}
