import { DetailDrawer } from "../formal/DetailDrawer";
import { DetailList } from "../formal/DetailList";
import {GoalModeSettings,type GoalModes} from "../formal/GoalModeSettings";
import {GoalPatterns} from "../formal/GoalPatterns";
import {useResource,type OrganogramData} from "../formal/shared";
import { PersonAvatar } from "../../PersonAvatar";
import {
  ArrowUpRight, BarChart3, BriefcaseBusiness, Building2, CalendarDays, Check, ChevronDown, ChevronLeft, ChevronsUpDown, Circle, CircleCheck, CircleDot,
  Ellipsis, Filter, Flag, GanttChart, GitBranch, Globe, Heart, List, Lock, OctagonX, Plus,
  Search, Settings, Target, TriangleAlert, Users, X,
} from "lucide-react";
import { useEffect, useRef, useState, useId, Children, cloneElement, isValidElement, type ReactElement, type ReactNode, } from "react";
import type { FeatureContext, FeatureDefinition } from "../../feature-contract";
import {goalsMetadata} from './metadata';
import { errorMessage, RequestError } from "../../api";
import "./goals.css";
import { RichText, RichEditor } from "./rich-text";
import { useLocalization } from "../../localization";
import { formatDecimal } from "../../../../packages/i18n";
import { goalTranslator } from "./messages";
import { GoalContracts } from "./GoalContracts";
import { GoalDraftPreview, GoalKindPicker, GoalPeriodPreview, GoalSourcesPreview, goalKindOptions } from "./GoalDraftPreview";
import { GuidedPreview } from "../formal/GuidedPreview";
import { TraceOrigin, TraceReturnLink } from "../../traceability";
function useGoalText() { const { locale } = useLocalization(); return goalTranslator(locale); }
type Goal = Record<string, any>;
function ProgressExplanation({goal}: {goal:Goal}) {
    const t=useGoalText();
    const {formatNumber}=useLocalization();
    const rows=(items:Goal[]) => <ul>{items.map(item=><li key={item.id}>{item.title}{" · "}{item.progress.display === null ? t("Progresso desconhecido") : formatNumber(item.progress.display)+"%"}{" · "}{t("Peso: {weight}",{weight:formatNumber(Number(item.weight))})}{item.excluded || item.archived || item.lifecycle === "ARCHIVED" || Number(item.weight)===0 ? " · "+t("Não contribui") : ""}</li>)}</ul>;
    return <details className="goals-calculation mare-disclosure quiet">
      <summary>{t("Como o progresso é calculado")}</summary>
      {goal.source === "MANUAL" ? <p>{t("Valor manual: {value}%.",{value:formatNumber(Number(goal.manualProgress))})}</p> : <>
        <p>{t("Cada fonte usa a soma de progresso × peso dividida pela soma dos pesos que contribuem.")}</p>
        {goal.source === "BOTH" && <p>{t("Ambos: (resultados-chave × {krWeight} + objetivos filhos × {childWeight}) ÷ 100.",{krWeight:formatNumber(Number(goal.krWeight)),childWeight:formatNumber(Number(goal.childWeight))})}</p>}
        {["KEY_RESULTS","BOTH"].includes(goal.source) && <><h4>{t("Resultados-chave")}</h4>{rows(goal.keyResults)}</>}
        {["CHILD_GOALS","BOTH"].includes(goal.source) && <><h4>{t("Objetivos filhos")}</h4>{rows(goal.children)}</>}
        <p>{t("Excluídos, arquivados e pesos zero não contribuem. Sem peso positivo ou com contribuição desconhecida, o progresso é desconhecido.")}</p>
        {goal.progress.reason === "INCOMPLETE_AUTHORIZED_COVERAGE" && <p>{t("Há contribuições sem acesso. O progresso agregado não é divulgado.")}</p>}
      </>}
    </details>;
}
const HEALTH_ICONS: Record<string, typeof CircleCheck> = { ON_TRACK: CircleCheck, AT_RISK: TriangleAlert, BLOCKED: OctagonX };
function HealthBadge({ health, label }: { health?: string | null; label?: string }) {
    if (!health || !label) return null;
    const Icon = HEALTH_ICONS[health] ?? CircleCheck;
    return <span className={"goals-health goals-health-" + health.toLowerCase().replace("_", "-")}><Icon size={14} aria-hidden="true"/>{label}</span>;
}
function ProgressBar({ value }: { value: number | null | undefined }) {
    const known = typeof value === "number" && Number.isFinite(value);
    return <span className={"goals-bar" + (known ? "" : " unknown")} aria-hidden="true"><i style={{ width: known ? Math.max(0, Math.min(100, value as number)) + "%" : 0 }}/></span>;
}
type Period = {
    id: string;
    title: string;
    startsOn: string;
    endsOn: string;
    version: number;
    archived: boolean;
};
const BASE_HEALTH = [
    ["ON_TRACK", "No caminho certo"],
    ["AT_RISK", "Em risco"],
    ["BLOCKED", "Bloqueado"],
];
const BASE_LIFE = [
    ["DRAFT", "Rascunho"],
    ["ACTIVE", "Ativo"],
    ["CLOSED", "Fechado"],
    ["ARCHIVED", "Arquivado"],
];
const BASE_SOURCES = [
    ["MANUAL", "Manual"],
    ["KEY_RESULTS", "Resultados-chave"],
    ["CHILD_GOALS", "Objetivos filhos"],
    ["BOTH", "Ambos"],
];
const ACTIVITY: Record<string, string> = {
    "goal.created": "Objetivo criado",
    "goal.created.from-tension": "Objetivo criado a partir de tensão",
    "goal.updated": "Objetivo atualizado",
    "goal.assignments.updated": "Atribuições atualizadas",
    "goal.key-result.created": "Resultado-chave criado",
    "goal.key-result.updated": "Resultado-chave atualizado",
    "goal.key-result.progressed": "Progresso do resultado-chave atualizado",
    "goal.lifecycle.changed": "Estado do objetivo alterado",
    "goal.links.updated": "Vínculos atualizados",
    "goal.progress.configured": "Configuração de progresso atualizada",
    "goal.progress.updated": "Progresso atualizado",
    "goal.period.created": "Período criado",
    "goal.period.updated": "Período atualizado",
};
function Field({ label, children, literal = false }: {
    label: string;
    children: ReactNode;
    literal?: boolean;
}) {
    const t = useGoalText();
    const id = useId();
    const required = /^(.*) (obrigatóri[oa]s?)$/.exec(label);
    return (<div className={"field " + (label.startsWith("Proprietário") ? "goals-owner-field" : "")}>
      <label htmlFor={id} className="goals-field-label">
        {required ? (<>
            {literal ? required[1] : t(required[1])} <small>{t(required[2])}</small>
          </>) : (literal ? label : t(label))}
      </label>
      {Children.map(children, (child, index) => index === 0 && isValidElement(child)
            ? cloneElement(child as ReactElement<{
                id?: string;
            }>, { id })
            : child)}
    </div>);
}
function PeriodPicker({ id, periods, value, onChange, }: {
    id?: string;
    periods: Period[];
    value: string[];
    onChange: (ids: string[]) => void;
}) {
    const t = useGoalText();
    const [open, setOpen] = useState(false);
    const pickerRef = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!open)
            return;
        const close = (e: PointerEvent) => {
            if (!pickerRef.current?.contains(e.target as Node))
                setOpen(false);
        };
        document.addEventListener("pointerdown", close);
        return () => document.removeEventListener("pointerdown", close);
    }, [open]);
    return (<div ref={pickerRef} className="goals-period-picker">
      <button id={id} type="button" aria-expanded={open} aria-controls={id ? id + "-options" : undefined} onClick={() => setOpen((v) => !v)} onKeyDown={(e) => {
            if (e.key === "Escape" && open) {
                e.preventDefault();
                e.stopPropagation();
                setOpen(false);
            }
        }}>
        <CalendarDays size={16}/><span>        {value.length
            ? periods
                .filter((p) => value.includes(p.id))
                .map((p) => p.title)
                .join(", ")
            : t("Selecionar per\u00EDodo")}</span><ChevronsUpDown size={16}/>
      </button>
      {open && (<fieldset id={id ? id + "-options" : undefined} className="goals-period-options" onKeyDown={(e) => {
                if (e.key === "Escape") {
                    e.preventDefault();
                    e.stopPropagation();
                    setOpen(false);
                    document.getElementById(id ?? "")?.focus();
                }
            }}>
          <legend>{t("Per\u00EDodos dispon\u00EDveis")}</legend>
          {!periods.length && <p>{t("Nenhum per\u00EDodo definido.")}</p>}
          {periods.map((p) => (<label key={p.id}>
              <input type="checkbox" checked={value.includes(p.id)} onChange={(e) => onChange(e.target.checked
                    ? [...value, p.id]
                    : value.filter((v) => v !== p.id))}/>
              {p.title}
            </label>))}
        </fieldset>)}
    </div>);
}
function Select({ value, onChange, options, empty, id, }: {
    value: string;
    onChange: (v: string) => void;
    options: string[][];
    empty?: string;
    id?: string;
}) {
    return (<div className="goals-select-wrap"><select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
      {empty !== undefined && <option value="">{empty}</option>}
      {options.map(([id, label]) => (<option value={id} key={id}>
          {label}
        </option>))}
    </select><ChevronsUpDown size={16}/></div>);
}
function Modal({ title, close, children, context, busy, requestExit, state }: {
    title: string;
    close: () => void;
    children: ReactNode;
    context: FeatureContext;
    busy: boolean;
    requestExit: React.MutableRefObject<(next?:()=>void)=>void>;
    state: React.MutableRefObject<{dirty:boolean;busy:boolean}>;
}) {
    const t = useGoalText();
    const titleId = useId();
    const ref = useRef<HTMLDialogElement>(null);
    state.current.busy=busy;
    const [pendingExit, setPendingExit] = useState<(()=>void)|null>(null);
    const reason=()=>state.current.busy?t("Aguarde o salvamento antes de sair."):state.current.dirty?t("Há alterações não salvas neste formulário."):null;
    requestExit.current = (next = close) => {
        if (busy) return;
        if (state.current.dirty) setPendingExit(() => next);
        else next();
    };
    useEffect(()=>context.registerNavigationGuard?.(reason),[context.registerNavigationGuard]);
    useEffect(()=>{
        const prevent=(event:BeforeUnloadEvent)=>{if(reason()){event.preventDefault();event.returnValue="";}};
        window.addEventListener("beforeunload",prevent);
        return()=>window.removeEventListener("beforeunload",prevent);
    },[]);
    const changed=()=>{state.current.dirty=true;};
    useEffect(() => {
        const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        const dialog = ref.current;
        dialog?.showModal();
        dialog
            ?.querySelector<HTMLInputElement>("input:not([type=checkbox]),textarea")
            ?.focus();
        return () => {
            dialog?.close();
            requestAnimationFrame(() => {
                if (opener?.isConnected)
                    opener.focus();
            });
        };
    }, []);
    return (<dialog ref={ref} aria-labelledby={titleId} className="goals-dialog" onCancel={(e) => {
            e.preventDefault();
            if(pendingExit)setPendingExit(null);else requestExit.current();
        }} onInputCapture={changed} onChangeCapture={changed}>
      <div className="dialog-head">
        <h2 id={titleId}>{title}</h2>
        <button type="button" disabled={busy} onClick={()=>requestExit.current()} aria-label={t("Fechar")}>
          <X size={16}/>
        </button>
      </div>
      <div className="goals-modal-body" hidden={!!pendingExit}>{children}</div>
      {pendingExit&&<div className="goals-discard-confirmation">
        <p>{t("Descartar as alterações deste formulário?")}</p>
        <button type="button" autoFocus onClick={()=>setPendingExit(null)}>{t("Continuar editando")}</button>
        <button type="button" onClick={()=>{state.current.dirty=false;pendingExit();}}>{t("Descartar alterações")}</button>
      </div>}
    </dialog>);
}
function Sidebar({ context: c }: {
    context: FeatureContext;
}) {
    const t = useGoalText();
    const guest = c.bootstrap.membership.memberType === "GUEST";
    return (<div className="goals-sidebar">
      <button className="nav-item" onClick={() => c.navigate("/goals")}>
        <Target size={16}/>{t("Todos os objetivos")}</button>
      {!guest && <button className="nav-item" onClick={() => c.navigate("/goals?mine=true")}>{t("Meus objetivos")}</button>}
      {!guest && <button className="nav-item" onClick={() => c.navigate("/goals/contracts")}><GitBranch size={16}/>{t("Planos de metas")}</button>}
      {!guest && <button className="nav-item" onClick={() => c.navigate("/goals/statistics")}>
        <BarChart3 size={16}/>{t("Estat\u00EDsticas")}</button>}
      {!guest && <button className="nav-item" onClick={() => c.navigate("/goals/settings")}>
        <Settings size={16}/>{t("Configura\u00E7\u00F5es de objetivos")}</button>}
    </div>);
}
function Timeline({ items, periods, navigate, }: {
    items: Goal[];
    periods: Period[];
    navigate: (path: string) => void;
}) {
    const t = useGoalText();
    const { formatDate } = useLocalization();
    const used = periods.filter((p) => items.some((g) => g.periodIds.includes(p.id)));
    const starts = used.map((p) => Date.parse(p.startsOn + "T00:00:00Z")), ends = used.map((p) => Date.parse(p.endsOn + "T00:00:00Z") + 86400000);
    if (!starts.length)
        return <p>{t("N\u00E3o h\u00E1 per\u00EDodos dispon\u00EDveis para exibir a linha do tempo.")}</p>;
    const start = Math.min(...starts), end = Math.max(...ends), span = Math.max(86400000, end - start);
    return (<div className="goals-timeline" role="region" aria-label={t("Linha do tempo dos objetivos")} tabIndex={0}>
      <div className="goals-timeline-axis">
        <span>{t("Objetivo")}</span>
        <div>
          <time>{formatDate(new Date(start).toISOString().slice(0, 10))}</time>
          <time>{formatDate(new Date(end - 86400000).toISOString().slice(0, 10))}</time>
        </div>
      </div>
      {items.map((g) => {
            const ps = used.filter((p) => g.periodIds.includes(p.id));
            return (<div className="goals-timeline-item" key={g.id}>
            <button onClick={() => navigate("/goals/" + g.id)}>
              {g.title}
              <small>
                {g.progress.display === null
                    ? t("Progresso desconhecido") : Math.round(g.progress.display) + "%"}
              </small>
              <ProgressBar value={g.progress.display}/>
            </button>
            <div className="goals-timeline-track" style={{ height: Math.max(52, ps.length * 42) }}>
              {ps.map((p, n) => (<button className="goals-timeline-bar" key={p.id} onClick={() => navigate("/goals/" + g.id)} title={`${p.title}: ${formatDate(p.startsOn)} — ${formatDate(p.endsOn)}`} style={{
                        left: ((Date.parse(p.startsOn + "T00:00:00Z") - start) / span) *
                            100 +
                            "%",
                        width: ((Date.parse(p.endsOn + "T00:00:00Z") +
                            86400000 -
                            Date.parse(p.startsOn + "T00:00:00Z")) /
                            span) *
                            100 +
                            "%",
                        top: 8 + n * 42,
                    }}>
                  {p.title}
                </button>))}
            </div>
          </div>);
        })}
    </div>);
}
function Goals({ context: c }: {
    context: FeatureContext;
}) {
    const t = useGoalText();
    const HEALTH = BASE_HEALTH.map(([key, label]) => [key, t(label)]), LIFE = BASE_LIFE.map(([key, label]) => [key, t(label)]), SOURCES = BASE_SOURCES.map(([key, label]) => [key, t(label)]);
    const { formatDate, formatInstant, formatNumber, locale } = useLocalization();
    const guest = c.bootstrap.membership.memberType === "GUEST";
    const formal = useResource<OrganogramData>(c,!guest&&c.bootstrap.modules?.organogram?"/organogram":null);
    const [sharedKeyResults, setSharedKeyResults] = useState<Goal[]>([]), [selectedKeyResult, setSelectedKeyResult] = useState<Goal | null>(null);
    const [goals, setGoals] = useState<Goal[]>([]), [periods, setPeriods] = useState<Period[]>([]), [selected, setSelected] = useState<Goal | null>(null), [history, setHistory] = useState<Goal[]>([]), [stats, setStats] = useState<Goal | null>(null), [caps, setCaps] = useState<Record<string, boolean>>({});
    const [loading, setLoading] = useState(true), [error, setError] = useState(""), [tick, setTick] = useState(0), [busy, setBusy] = useState(false), [view, setView] = useState("hierarchy"), [search, setSearch] = useState(""), [period, setPeriod] = useState(""), [health, setHealth] = useState(""), [lifecycle, setLifecycle] = useState("");
    const [category, setCategory] = useState(""), [ownerId, setOwnerId] = useState("");
    const goalModes=useResource<GoalModes>(c,guest?null:"/goals/configuration",tick);
    const [goalKind,setGoalKind]=useState(""),[unitId,setUnitId]=useState("");

    const [modal, setModal] = useState(""), [draft, setDraft] = useState<Goal>({});
    const [reviewing, setReviewing] = useState(false);
    useEffect(() => { if (modal !== "new") setReviewing(false); }, [modal]);
    const mobileViewsId = useId();
    const desktopViewsId = useId();
    const filtersId = useId();
    const mobileViews = useRef<HTMLDivElement>(null);
    const desktopViews = useRef<HTMLDivElement>(null);
    const filterMenu = useRef<HTMLDivElement>(null);

    const [quickGoalId, setQuickGoalId] = useState<string | null>(null);
    const quickHeadingId = useId();
    const quickOrigin = useRef<{ id: string; element: HTMLButtonElement } | null>(null);
    const quickReturn = useRef<{ id: string; path: string } | null>(null);
    const [grouping, setGrouping] = useState("");
    const [includeIndividuals, setIncludeIndividuals] = useState(false);
    const patternCatalog = useResource<{ items: { id: string; profile: { id: string; title: string } }[] }>(
      c, grouping === "position" && !guest && c.bootstrap.modules?.positions ? "/goals/patterns" : null);
    const openedContext = useRef("");
    const modalExit=useRef<(next?:()=>void)=>void>(()=>{});
    const modalState=useRef({dirty:false,busy:false});
    useEffect(()=>{modalState.current.dirty=false;},[modal]);
    const [versionConflict, setVersionConflict] = useState(false);
    useEffect(() => { setVersionConflict(false); }, [modal]);
    const [searchOpen, setSearchOpen] = useState(false);
    const [statisticsWindow, setStatisticsWindow] = useState("CURRENT_MONTH");
    const [linkOptions, setLinkOptions] = useState<Goal[]>([]);
    useEffect(() => {
        if (modal !== "links")
            return;
        const ctrl = new AbortController();
        setLinkOptions([]);
        Promise.all([
            c.api<any>("/organizations/" + c.organizationId + "/work/tasks", {
                signal: ctrl.signal,
            }),
            c.api<any>("/organizations/" + c.organizationId + "/work/projects", {
                signal: ctrl.signal,
            }),
        ])
            .then(([tasks, projects]) => {
            if (!ctrl.signal.aborted)
                setLinkOptions([
                    ...(tasks.data.tasks ?? []).map((t: Goal) => ({
                        id: t.id,
                        title: t.title,
                        kind: "TASK",
                    })),
                    ...(projects.data.projects ?? []).map((p: Goal) => ({
                        id: p.id,
                        title: p.title,
                        kind: "PROJECT",
                    })),
                ]);
        })
            .catch((e) => {
            if (!ctrl.signal.aborted)
                setError(errorMessage(e));
        });
        return () => ctrl.abort();
    }, [modal, c.organizationId]);
    const base = "/organizations/" + c.organizationId, settings = c.path.startsWith("/goals/settings"), statistics = c.path.startsWith("/goals/statistics");
    const selectedKeyResultId = /^\/goals\/key-results\/([0-9a-f-]{36})/.exec(c.path)?.[1];
    const restricted = guest && (settings || statistics);
    const selectedId = /^\/goals\/([0-9a-f-]{36})/.exec(c.path)?.[1];
    const returningFromQuickView = new URLSearchParams(c.path.split("?")[1] ?? "").get("from") === "hierarchy" &&
        quickReturn.current?.id === selectedId;
    function returnToGoals() {
        if (returningFromQuickView && quickReturn.current) {
            setQuickGoalId(quickReturn.current.id);
            c.navigate(quickReturn.current.path);
        } else {
            setQuickGoalId(null);
            c.navigate("/goals");
        }
    }

    const loadedSurface = useRef("");
    const [refreshing, setRefreshing] = useState(false);
    const [loadFailed, setLoadFailed] = useState(false);
    const [directUnavailable, setDirectUnavailable] = useState(false);
    const surface = `${c.organizationId}:${c.path}`;
    useEffect(() => {
        const ctrl = new AbortController();
        const changedSurface = loadedSurface.current !== surface;
        loadedSurface.current = surface;
        setLoading(changedSurface);
        setRefreshing(true);
        setError("");
        setLoadFailed(false);
        setDirectUnavailable(false);
        if (changedSurface) {
            setSelected(null);
            setSelectedKeyResult(null);
            setSharedKeyResults([]);
            setGoals([]);
            setPeriods([]);
            setHistory([]);
            setStats(null);
        }
        const query = new URLSearchParams();
        if (search)
            query.set("search", search);
        if (period)
            query.set("periodId", period);
        if (health)
            query.set("health", health);
        if (lifecycle)
            query.set("lifecycle", lifecycle);
        if (category) query.set("category", category);
        if (ownerId && !guest) query.set("ownerId", ownerId);
        async function allGoals() {
            let cursor: string | null = null;
            let result: any = null;
            const items: Goal[] = [];
            do {
                const params = new URLSearchParams(query);
                params.set("limit", "100");
                if (cursor)
                    params.set("cursor", cursor);
                if(!guest&&goalKind)params.set("goalKind",goalKind);
                if(!guest&&unitId)params.set("formalUnitId",unitId);
                const response = await c.api<any>(base + "/goals?" + params, {
                    signal: ctrl.signal,
                });
                result = response;
                items.push(...response.data.items);
                cursor = response.data.page.nextCursor;
            } while (cursor && !ctrl.signal.aborted);
            return { ...result, data: { ...result.data, items } };
        }
        async function loadSurface() {
            // Classify only the direct resource read; a list, history or period
            // failure must remain a recoverable error, not an unavailable link.
            let direct: { data: Goal } | null = null;
            if (selectedId || selectedKeyResultId) {
                try {
                    direct = await c.api<Goal>(base + (selectedId ? "/goals/" + selectedId : "/goals/key-results/" + selectedKeyResultId), { signal: ctrl.signal });
                } catch (e) {
                    if (!ctrl.signal.aborted && e instanceof RequestError && ["RESOURCE_NOT_FOUND", "ACTION_DENIED"].includes(e.code)) {
                        setSelected(null);
                        setSelectedKeyResult(null);
                        setDirectUnavailable(true);
                        return;
                    }
                    throw e;
                }
            }
            if (ctrl.signal.aborted) return;
            const [list, p, s, h] = await Promise.all([
            allGoals(),
            c.api<any>(base + "/goal-periods", { signal: ctrl.signal }),
            statistics && !restricted
                ? c.api<Goal>(base + "/goals/statistics?window=" + statisticsWindow + (period ? "&periodId=" + period : ""), { signal: ctrl.signal })
                : Promise.resolve(null),
            selectedId && !guest
                ? c.api<any>(base + "/goals/" + selectedId + "/history", {
                    signal: ctrl.signal,
                })
                : Promise.resolve(null),
            ]);
            if (ctrl.signal.aborted)
                return;
            setGoals(list.data.items);
            setSharedKeyResults(list.data.sharedKeyResults ?? []);
            setSelectedKeyResult(selectedKeyResultId ? direct?.data ?? null : null);
            setCaps(list.data.capabilities);
            setPeriods(p.data.items);
            setSelected(selectedId ? direct?.data ?? null : null);
            setStats(s?.data ?? null);
            setHistory(h?.data.items ?? []);
        }
        void loadSurface()
            .catch((e) => {
            if (!ctrl.signal.aborted) {
                setLoadFailed(true);
                setError(errorMessage(e));
            }
        })
            .finally(() => {
            if (!ctrl.signal.aborted) {
                setLoading(false);
                setRefreshing(false);
            }
        });
        return () => ctrl.abort();
    }, [c.organizationId, c.path, search, period, health, lifecycle, tick, statisticsWindow, guest, category, ownerId, goalKind, unitId]);
    async function save(path: string, body: unknown, version?: number, method = "POST") {
        if (versionConflict) return null;
        setBusy(true);
        setError("");
        try {
            const r = await c.api<Goal>(base + path, { method, body, version });
            modalState.current={dirty:false,busy:false};
            setModal("");
            setTick((t) => t + 1);
            c.notify(t("Altera\u00E7\u00E3o salva."));
            return r.data;
        }
        catch (e) {
            if (modal && e instanceof RequestError && e.code === "VERSION_CONFLICT") {
                setVersionConflict(true);
                setError("");
            } else setError(errorMessage(e));
            return null;
        }
        finally {
            setBusy(false);
        }
    }
    const labelOwner = (g: Goal) => !g.ownerId ? t("Identidade não compartilhada") : g.ownerType === "MEMBER"
        ? (c.members.find((m) => m.id === g.ownerId)?.displayName ?? t("Membro"))
        : (c.structure.nodes.find((n) => n.entityId === g.ownerId)?.name ?? t("Entidade"));
    function edit(g?: Goal) {
        setDraft(g
            ? {
                title: g.title,
                description: g.description,
                ...(g.descriptionRich ? { descriptionRich: g.descriptionRich } : {}),
                ownerType: g.ownerType,
                ownerId: g.ownerId,
                ownerViaRoleId: g.ownerViaRoleId,
                periodIds: g.periodIds,
                parentId: g.parentId,
                privacy: g.privacy,
                category: g.category,
                health: g.health,
                ...(formal.data&&g.formalUnitId?{formalUnitId:g.formalUnitId}:{}),
            }
            : {
                title: "",
                description: "",
                ownerType: "MEMBER",
                ownerId: "",
                periodIds: [],
                parentId: null,
                privacy: "PUBLIC",
                category: "TEAM",
                health: "ON_TRACK",
                goalKind:"OKR",
            });
        setModal(g ? "edit" : "new");
    }
    useEffect(() => {
        const params = new URLSearchParams(c.path.split("?")[1] ?? "");
        if (guest || !caps.create || !params.has("new") || c.path === openedContext.current || loading) return;
        const unit = params.get("unit");
        if (unit && (!formal.data || !goalModes.data)) return;
        openedContext.current = c.path;
        const member = params.get("member");
        edit();
        setDraft(previous => ({
            ...previous,
            ...(member && c.members.some(m => m.id === member && m.status === "ACTIVE") ? { ownerType: "MEMBER", ownerId: member } : {}),
            ...(goalModes.data?.formalUnit && formal.data?.units.some(u => u.id === unit) ? { formalUnitId: unit } : {}),
        }));
    }, [c.path, caps.create, loading, guest, c.members, formal.data, goalModes.data]);
    const update = (key: string, value: any) => setDraft((d) => ({ ...d, [key]: value }));
    const activeOccupancies = (mid: string) => c.structure.occupancies.filter((o) => o.memberId === mid &&
        Date.parse(o.startsAt) <= Date.now() &&
        (!o.endsAt || Date.parse(o.endsAt) > Date.now()));
    const ownerOptions = [
        ...c.members
            .filter((m) => m.status === "ACTIVE")
            .map((m) => ["MEMBER:" + m.id, m.displayName]),
        ...c.structure.nodes.map((n) => [
            n.kind + ":" + n.entityId,
            n.name + " · " + (n.kind === "ROLE" ? t("Papel") : t("C\u00EDrculo")),
        ]),
    ];
    const filterOwners = [
        ...c.members.map(m => [m.id, m.displayName]),
        ...c.structure.nodes.map(n => [n.entityId, n.name + " · " + (n.kind === "ROLE" ? t("Papel") : t("Círculo"))]),
    ];
    const filterCount = [period, health, lifecycle, category, ...(guest ? [] : [ownerId, goalKind, unitId])].filter(Boolean).length;
    const filtered = !!search || filterCount > 0;
    const clearFilters = () => { setSearch(""); setPeriod(""); setHealth(""); setLifecycle(""); setCategory(""); setOwnerId("");setGoalKind("");setUnitId(""); };
    const optionsGoals = goals
        .filter((g) => g.id !== selected?.id)
        .map((g) => [g.id, g.title]);
    const ownMember = c.bootstrap.membership.id;
    const visible = c.path.includes("mine=true")
        ? goals.filter((g) => g.ownerId === ownMember ||
            g.assignments.some((a: Goal) => a.memberId === ownMember))
        : goals;
    const cascade = visible.filter((goal) => includeIndividuals || goal.category !== "INDIVIDUAL");
    const quickGoal = !guest && !grouping && view === "hierarchy" ? cascade.find((goal) => goal.id === quickGoalId) : undefined;
    useEffect(() => {
        if (!quickGoal || selectedId || loading) return;
        const frame = requestAnimationFrame(() => document.getElementById(quickHeadingId)?.focus());
        return () => cancelAnimationFrame(frame);
    }, [quickGoal?.id, quickHeadingId, selectedId, loading]);
    function closeQuickGoal() {
        setQuickGoalId(null);
        requestAnimationFrame(() => {
            const origin = quickOrigin.current;
            if (!origin) return;
            const target = origin.element.isConnected ? origin.element
                : document.querySelector<HTMLButtonElement>('[data-quick-goal="' + CSS.escape(origin.id) + '"]');
            target?.focus();
        });
    }
    const goalIds = new Set(cascade.map((goal) => goal.id));
    const goalBranches = new Map<string, Goal[]>();
    for (const goal of cascade) {
        const parent = goal.parentId && goalIds.has(goal.parentId) ? goal.parentId : "";
        goalBranches.set(parent, [...(goalBranches.get(parent) ?? []), goal]);
    }
    const healthCounts = HEALTH.map(([key, label]) => ({
        key, label, count: visible.filter((goal) => goal.health === key).length,
    }));
    const activePeriod = periods.find((item) => item.id === period);
    const groupModes = [
        ...(formal.data && goalModes.data?.formalUnit ? [["unit", "Por unidade", Building2]] as const : []),
        ["person", "Por pessoa", Users] as const,
        ...(c.bootstrap.modules?.positions && goalModes.data?.patterns ? [["position", "Por cargo", BriefcaseBusiness]] as const : []),
    ];
    const coreModes = [["hierarchy", t("Hierarquia"), GitBranch] as const, ...(!guest ? groupModes : [])];
    const secondaryModes = [["list", t("Lista"), List], ["timeline", t("Linha do tempo"), GanttChart]] as const;
    const readingModes = [...coreModes, ...secondaryModes];
    const activeMode = readingModes.find(([key]) => key === (grouping || view)) ?? readingModes[0];
    const ActiveModeIcon = activeMode[2];
    const usingSecondaryView = !grouping && (view === "list" || view === "timeline");
    function closeReadingMenus() {
        mobileViews.current?.hidePopover();
        desktopViews.current?.hidePopover();
    }
    function changeReadingMode(key: string) {
        setQuickGoalId(null);
        const baseView = key === "hierarchy" || key === "list" || key === "timeline";
        setGrouping(baseView ? "" : key);
        if (baseView) setView(key);
        closeReadingMenus();
    }
    function menuModes(modes: typeof readingModes) {
        return modes.map(([key, label, Icon]) => <button className="formal-menu-choice" key={key}
            aria-pressed={activeMode[0] === key} onClick={() => changeReadingMode(key)}>
            <Icon size={16} aria-hidden="true" />{label}
            {activeMode[0] === key && <Check size={15} className="formal-menu-check" aria-hidden="true" />}
        </button>);
    }
    const hasPatterns = !guest && c.bootstrap.modules?.positions;
    const canIncludeIndividuals = !guest && !grouping && view === "hierarchy";
    const readingSettings = !guest && <div className="formal-menu-section">
        {canIncludeIndividuals && <label className="goals-menu-switch">
            <span>{t("Incluir objetivos individuais")}</span>
            <input type="checkbox" role="switch" checked={includeIndividuals}
                onChange={(event) => setIncludeIndividuals(event.target.checked)} />
        </label>}
        <button className="formal-menu-choice" onClick={() => { closeReadingMenus(); c.navigate("/goals/contracts"); }}>
            <GitBranch size={16} aria-hidden="true" /> {t("Planos de metas")}
        </button>
        {hasPatterns && <button className="formal-menu-choice" onClick={() => { closeReadingMenus(); c.navigate("/goals/patterns"); }}>
            <BriefcaseBusiness size={16} aria-hidden="true" /> {t("Padrões por cargo")}
        </button>}
    </div>;
    const grouped = new Map<string, { title: string; items: Goal[] }>();
    if (grouping) for (const goal of visible) {
        const origin = patternCatalog.data?.items.find(pattern => pattern.id === goal.patternOrigin?.id ||
          pattern.id === goal.patternOrigin?.patternId);
        const profile = goal.patternOrigin?.profileId;
        const group = grouping === "unit"
            ? { id: goal.formalUnitId ?? "", title: goal.formalUnit?.name ?? formal.data?.units.find(u => u.id === goal.formalUnitId)?.name ?? "Sem unidade formal" }
            : grouping === "person"
              ? goal.ownerType === "MEMBER" ? { id: goal.ownerId, title: c.members.find(m => m.id === goal.ownerId)?.displayName ?? "Pessoa" }
                : { id: "", title: "Responsabilidade de papel ou círculo" }
              : { id: origin?.profile.id ?? profile ?? "", title: origin?.profile.title ?? patternCatalog.data?.items.find(p=>p.profile.id===profile)?.profile.title ?? (goal.patternOrigin ? "Padrão indisponível" : "Sem padrão de cargo") };
        const previous = grouped.get(group.id);
        if (previous) previous.items.push(goal);
        else grouped.set(group.id, { title: group.title, items: [goal] });
    }
    function openConfig() {
        if (!selected)
            return;
        setDraft({
            source: selected.source,
            manualProgress: selected.manualProgress,
            krWeight: selected.krWeight,
            childWeight: selected.childWeight,
            keyResults: selected.keyResults.map((k: Goal) => ({
                id: k.id,
                title: k.title,
                weight: k.weight,
                excluded: k.excluded,
            })),
            children: selected.children.map((k: Goal) => ({
                id: k.id,
                title: k.title,
                weight: k.weight,
                excluded: k.excluded,
            })),
        });
        setModal("config");
    }
    function openAssignments() {
        setDraft({
            assignments: selected?.assignments.map((a: Goal) => ({
                memberId: a.memberId,
                functionalRole: a.functionalRole,
                viaRoleId: a.viaRoleId,
                keyResultId: a.keyResultId,
            })) ?? [],
        });
        setModal("assign");
    }
    const submit = (e: React.FormEvent) => {
        e.preventDefault();
        if (modal === "new" || modal === "edit") {
            if (modal === "new" && (draft.formalUnitId || draft.parentId || c.path.includes("new=1")) && !reviewing) {
                setReviewing(true);
                return;
            }
            const payload = { ...draft };
            if(modal==="new"&&draft.goalKind!=="METRIC") delete payload.measure;
            if(modal==="new"&&draft.goalKind==="CHECKLIST")payload.steps=String(draft.steps??"").split("\n").map(line=>line.trim()).filter(Boolean);
            else delete payload.steps;
            if (modal === "edit" && !selected?.capabilities.configure)
                for (const k of [
                    "ownerType",
                    "ownerId",
                    "ownerViaRoleId",
                    "privacy",
                    "parentId",
                    "formalUnitId",
                ])
                    delete payload[k];
            void save(modal === "new" ? "/goals" : "/goals/" + selected?.id, payload, modal === "edit" ? selected?.version : undefined, modal === "edit" ? "PATCH" : "POST").then((g) => {
                if (g)
                    c.navigate("/goals/" + g.id);
            });
        }
        else if (modal === "progress-goal")
            void save("/goals/" + selected?.id + "/progress", { value: draft.value, health: draft.health, comment: draft.comment }, selected?.version);
        else if (modal === "links")
            void save("/goals/" + selected?.id + "/key-results/" + draft.id + "/links", { links: draft.links }, draft.version);
        else if (modal === "period")
            void save("/goal-periods", draft);
        else if (modal === "period-edit")
            void save("/goal-periods/" + draft.id, {
                title: draft.title,
                startsOn: draft.startsOn,
                endsOn: draft.endsOn,
                archived: draft.archived,
            }, draft.version, "PATCH");
        else if (modal === "kr")
            void save("/goals/" + selected?.id + "/key-results", draft, selected?.version);
        else if (modal === "kr-edit")
            void save("/goals/" + selected?.id + "/key-results/" + draft.id, {
                title: draft.title,
                description: draft.description,
                ...(draft.descriptionRich ? { descriptionRich: draft.descriptionRich } : {}),
                targetValue: draft.targetValue,
                unit: draft.unit,
                health: draft.health,
                excluded: draft.excluded,
                archived: draft.archived,
            }, draft.version, "PATCH");
        else if (modal === "progress")
            void save("/goals/" + selected?.id + "/key-results/" + draft.id + "/progress", {
                value: ["MILESTONE", "BINARY"].includes(draft.resultType)
                    ? draft.value === "true"
                    : draft.value,
                health: draft.health,
                confidenceLevel: draft.confidenceLevel ?? null,
                comment: draft.comment,
            }, draft.version);
        else if (modal === "assign")
            void save("/goals/" + selected?.id + "/assignments", draft, selected?.version);
        else if (modal === "config")
            void save("/goals/" + selected?.id + "/progress-config", {
                ...draft,
                keyResults: draft.keyResults.map(({ title, ...r }: Goal) => r),
                children: draft.children.map(({ title, ...r }: Goal) => r),
            }, selected?.version);
    };
    const percent = (value: number | null | undefined) => typeof value === "number" && Number.isFinite(value) ? formatNumber(Math.round(value)) + "%" : "—";
    function ownerAvatar(g: Goal): ReactNode {
        if (!g.ownerId) return null;
        if (g.ownerType === "MEMBER") {
            const name = c.members.find((m) => m.id === g.ownerId)?.displayName;
            return <PersonAvatar className="goals-avatar" memberId={name ? g.ownerId : undefined} name={name ?? ""} fallback={name ? undefined : <Users size={12}/>}/>;
        }
        const node = c.structure?.nodes.find((n) => n.entityId === g.ownerId);
        return <span className="goals-avatar entity" aria-hidden="true">{node?.kind === "CIRCLE" ? <CircleDot size={13}/> : <Circle size={13}/>}</span>;
    }
    function row(g: Goal, depth = 0): ReactNode {
        const keyResults = (g.keyResults ?? []).filter((k: Goal) => !k.archived);
        return (<div key={g.id} className="goals-tree-branch">
        <button className={"goals-row" + (depth ? " nested" : "")} style={{ "--goals-depth": Math.min(depth, 10) } as React.CSSProperties} onClick={() => c.navigate("/goals/" + g.id)}>
          <i className="goals-row-icon" aria-hidden="true"><Target size={18}/></i>
          <span className="goals-row-main">
            <strong>{g.title}</strong>
            <span className="goals-owner">{ownerAvatar(g)}<span>{labelOwner(g)}</span></span>
            {keyResults.length > 0 && <span className="goals-row-krs">
              {keyResults.slice(0, 3).map((k: Goal) => <span className="goals-row-kr" key={k.id}><ProgressBar value={k.progress?.display}/><span>{k.title}</span><b>{percent(k.progress?.display)}</b></span>)}
              {keyResults.length > 3 && <span className="goals-row-kr-more">+{formatNumber(keyResults.length - 3)}</span>}
            </span>}
          </span>
          <span className="goals-progress">
            <span className="goals-progress-value">
              {g.progress.display === null
                ? <span className="mare-empty-value">{t("Sem progresso conhecido")}</span> : <b>{Math.round(g.progress.display) + "%"}</b>}
              <HealthBadge health={g.health} label={HEALTH.find((h) => h[0] === g.health)?.[1]}/>
            </span>
            <ProgressBar value={g.progress.display}/>
          </span>
        </button>
        {view === "hierarchy" && !grouping &&
                visible
                    .filter((ch) => ch.parentId === g.id)
                    .map((ch) => row(ch, depth + 1))}
      </div>);
    }
    function boardCard(goal: Goal, pillar = false, inHierarchy = false) {
        const healthLabel = HEALTH.find(([key]) => key === goal.health)?.[1];
        const unit = goal.formalUnit?.name ?? formal.data?.units.find((item) => item.id === goal.formalUnitId)?.name;
        const measurement = goal.goalKind === "METRIC" ? goal.keyResults?.[0] : undefined;
        return <button className="goals-board-card" data-pillar={pillar} data-health={goal.health}
            data-quick-goal={inHierarchy ? goal.id : undefined}
            aria-expanded={inHierarchy ? quickGoal?.id === goal.id : undefined}
            aria-controls={inHierarchy && quickGoal?.id === goal.id ? quickHeadingId + "-panel" : undefined}
            onClick={(event) => {
                if (!inHierarchy) { c.navigate("/goals/" + goal.id); return; }
                quickOrigin.current = { id: goal.id, element: event.currentTarget };
                setQuickGoalId(goal.id);
            }}>
            <small>{unit || (goal.category === "COMPANY" ? t("Organização") : goal.ownerName || t("Objetivo"))}</small>
            <strong>{goal.title}</strong>
            <span className="goals-board-value">
                <b>{measurement?.currentValue != null ? formatDecimal(measurement.currentValue, locale) : percent(goal.progress.display)}</b>
                {measurement && <span>{measurement.unit} · {t("Meta")}: {formatDecimal(measurement.targetValue, locale)}</span>}
            </span>
            <ProgressBar value={goal.progress.display} />
            <span className="goals-board-status"><HealthBadge health={goal.health} label={healthLabel} />
                {pillar && !!goalBranches.get(goal.id)?.length && <small>{goalBranches.get(goal.id)?.length} {goalBranches.get(goal.id)?.length === 1 ? "objetivo direto" : "objetivos diretos"}</small>}
            </span>
        </button>;
    }
    function branch(goal: Goal, root = false): ReactNode {
        const children = goalBranches.get(goal.id) ?? [];
        return <li key={goal.id}>{boardCard(goal, root, true)}
            {!!children.length && <ul>{children.map((child) => branch(child))}</ul>}
        </li>;
    }
    function quickDetails(goal: Goal) {
        const measurement = goal.goalKind === "METRIC" ? goal.keyResults?.[0] : undefined;
        const parent = goal.parentId && visible.find((entry) => entry.id === goal.parentId);
        const children = goalBranches.get(goal.id) ?? [];
        const unit = goal.formalUnit?.name ?? formal.data?.units.find((item) => item.id === goal.formalUnitId)?.name;
        const kind = goal.goalKind === "METRIC" ? t("goalKind.metric")
            : goal.goalKind === "MILESTONE" ? t("Marco")
            : goal.goalKind === "CHECKLIST" ? t("Lista de entregas") : "OKR";
        const healthLabel = HEALTH.find(([key]) => key === goal.health)?.[1];
        const current = formatDecimal(measurement?.currentValue, locale);
        const target = formatDecimal(measurement?.targetValue, locale);
        const valueWithUnit = (value: string) =>
            value === "—" || !measurement?.unit ? value : <>{value} <span>{measurement.unit}</span></>;
        return <DetailDrawer headingId={quickHeadingId} panelId={quickHeadingId + "-panel"} title={goal.title} kicker={[kind, unit].filter(Boolean).join(" · ")}
            closeLabel={t("Fechar consulta da meta")} onClose={closeQuickGoal}>
            {measurement ? <section className="formal-detail-section">
                <h3>{measurement.title}</h3>
                <dl className="goals-quick-values" data-wide-values={Math.max(current.length, target.length) > 14}>
                    <div><dt>{t("Valor atual")}</dt><dd>{valueWithUnit(current)}</dd></div>
                    <div><dt>{t("Meta")}</dt><dd>{valueWithUnit(target)}</dd></div>
                </dl>
                <ProgressBar value={goal.progress.display} />
                <HealthBadge health={goal.health} label={healthLabel} />
            </section> : <section className="formal-detail-section">
                <h3>{t("Progresso geral")}</h3>
                <strong className="goals-quick-progress">{percent(goal.progress.display)}</strong>
                <ProgressBar value={goal.progress.display} />
                <HealthBadge health={goal.health} label={healthLabel} />
            </section>}
            {goal.parentId && <section className="formal-detail-section">
                <h3>{t("Objetivo superior")}</h3>
                {parent ? <button className="formal-detail-link" onClick={() => setQuickGoalId(parent.id)}>{parent.title}</button>
                    : <p>{t("O objetivo superior está fora do recorte atual.")}</p>}
            </section>}
            {!!children.length && <section className="formal-detail-section">
                <h3>{t("Objetivos filhos")}</h3>
                <DetailList key={goal.id} items={children}
                    searchLabel={t("Buscar objetivos filhos")}
                    searchText={(child) => child.title}
                    translate={t}
                    renderItem={(child) => <button key={child.id} className="formal-detail-row" onClick={() => setQuickGoalId(child.id)}>
                        <strong>{child.title}</strong><small>{percent(child.progress.display)}</small>
                    </button>}/>
            </section>}
            {!measurement && !!goal.keyResults?.length && <section className="formal-detail-section">
                <h3>{t("Resultados-chave")}</h3>
                <div className="formal-detail-list">{goal.keyResults.map((result: Goal) =>
                    <div className="goals-quick-result" key={result.id}><strong>{result.title}</strong><span>{percent(result.progress?.display)}</span></div>)}</div>
            </section>}
            <button className="goals-quick-open" onClick={() => {
                quickReturn.current = { id: goal.id, path: c.path };
                c.navigate("/goals/" + goal.id + "?from=hierarchy");
            }}>{t("Abrir página completa")} <ArrowUpRight size={15} aria-hidden="true" /></button>
        </DetailDrawer>;
    }
    // Effects run after render; hide the previous organization or route immediately.
    if (loadedSurface.current !== surface) return <section className="goals-root" aria-busy="true"><div className="loading-screen" role="status">{t("Carregando objetivos…")}</div></section>;
    return (<section className="goals-root" aria-busy={refreshing}>
      {refreshing && !loading && <p role="status" className="goals-refresh-status">{t("Atualizando resultados\u2026")}</p>}
      {!selectedId&&!selectedKeyResultId&&!selected&&!selectedKeyResult&&<div className={"page-heading" + (!settings && !statistics ? " goals-index-heading" : "")}>
        <h2>
          {settings
            ? t("Per\u00EDodos") : statistics
            ? t("Estat\u00EDsticas") : t("Todos os objetivos")}
        </h2>
        {!settings && !statistics && caps.create && (<button className="primary" onClick={() => edit()}>
            <Plus size={16}/>{t("Adicionar objetivo")}</button>)}
        {(settings || statistics) && hasPatterns && <button onClick={()=>c.navigate("/goals/patterns")}>{t("Padrões por cargo")}</button>}
        {settings && caps.periodManage && (<button className="primary" onClick={() => {
                setDraft({ title: "", startsOn: "", frequency: 1, calendarUnit: "MONTH" });
                setModal("period");
            }}>
            <Plus size={16}/>{t("Adicionar per\u00EDodo")}</button>)}
      </div>}
      {error && (<div className="notice" role="alert">
          {error}
          <button onClick={() => setTick((t) => t + 1)}>{t("Tentar novamente")}</button>
        </div>)}
      {loading ? (<div className="mare-loading" role="status" aria-label={t("Carregando objetivos\u2026")}><i/><i/><i/><i/><i/></div>) : directUnavailable ? <div className="empty-state"><h2>{t("Este objetivo ou resultado-chave não está disponível.")}</h2><button onClick={() => c.navigate("/goals")}>{t("Todos os objetivos")}</button></div> : (selectedId || selectedKeyResultId) && error && !selected && !selectedKeyResult ? null : restricted ? <div className="notice" role="status"><p>{t("Esta área não está disponível para seu acesso.")}</p><button onClick={() => c.navigate("/goals")}>{t("Todos os objetivos")}</button></div> : selectedKeyResult ? <div className="goals-detail">
          <button className="goals-back" onClick={() => c.navigate("/goals")}><ChevronLeft size={16} aria-hidden="true"/>{t("Todos os objetivos")}</button>
          <h1>{selectedKeyResult.title}</h1>
          <RichText value={selectedKeyResult.descriptionRich ?? selectedKeyResult.description}/>
          <p>{selectedKeyResult.currentValue} / {selectedKeyResult.targetValue} {selectedKeyResult.unit} · {formatNumber(selectedKeyResult.progress.display)}%</p>
          <progress max="100" value={selectedKeyResult.progress.display} aria-label={t("Resultados-chave")}/>
        </div> : settings ? (<div className="goals-settings">
          {caps.periodManage&&goalModes.data&&<GoalModeSettings context={c} modes={goalModes.data} refresh={()=>setTick(t=>t+1)}/>}
          <p>{t("Os per\u00EDodos s\u00E3o definidos para toda a organiza\u00E7\u00E3o pelos administradores.")}</p>
          {!periods.length && <p>{t("Nenhum per\u00EDodo definido.")}</p>}
          {periods.map((p) => (<div className="entity-row goals-period-row" key={p.id}>
              <strong>{p.title}</strong>
              <span className="goals-period-dates">
                <time dateTime={p.startsOn}>{formatDate(p.startsOn)}</time> — <time dateTime={p.endsOn}>{formatDate(p.endsOn)}</time>
              </span>
              {p.archived && <span>{t("Arquivado")}</span>}
              {caps.periodManage && (<button onClick={() => {
                        setDraft(p);
                        setModal("period-edit");
                    }}>{t("Editar")}</button>)}
            </div>))}
        </div>) : statistics ? (<div className="goals-settings goals-statistics">
          <div className="goals-stat-heading"><div><h3>{t("Estat\u00EDsticas de objetivos")}</h3>
          <p>{t("Acompanhe os objetivos e resultados-chave acess\u00EDveis no per\u00EDodo selecionado.")}</p></div>
          <div className="goals-stat-controls"><Field label="Janela"><Select value={statisticsWindow} onChange={setStatisticsWindow} options={[["CURRENT_MONTH", t("M\u00EAs atual")], ["ALL", t("Todo o calend\u00E1rio")]]}/></Field><Field label="Período">
            <Select value={period} onChange={setPeriod} options={periods.map((p) => [p.id, p.title])} empty={t("Todos os per\u00EDodos")}/>
          </Field>
          </div>
          </div>
          {stats && (<>
              <dl className="goals-stat-summary">
                <div><dt>{t("Total de objetivos")}<Flag size={14} aria-hidden="true"/></dt><dd>{stats.denominator}</dd></div>
                <div><dt>{t("Total de resultados-chave")}<CircleCheck size={14} aria-hidden="true"/></dt><dd>{stats.keyResultCount}</dd></div>
                <div><dt>{t("Taxa de conclus\u00E3o")}<CircleCheck size={14} aria-hidden="true"/></dt><dd>{stats.completion.percent === null ? "—" : Math.round(stats.completion.percent) + "%"}</dd></div>
                <div><dt>{t("Respons\u00E1veis ativos")}<Users size={14} aria-hidden="true"/></dt><dd>{stats.activeOwners.percent === null ? "—" : Math.round(stats.activeOwners.percent) + "%"}</dd></div>
              </dl>
              <p>{t("Progresso m\u00E9dio:")}{" "}
                {stats.averageProgress === null
                    ? t("Desconhecido") : Math.round(stats.averageProgress) + "%"}{" "}
                ({t("{count} com progresso conhecido", { count: formatNumber(stats.knownProgressDenominator) })})
              </p>
              <div className="goals-stat-panels"><section><h3><Flag size={16} aria-hidden="true"/>{t("Objetivos por estado")}</h3><p>{t("Distribui\u00E7\u00E3o por estado; os n\u00FAmeros indicam quantidades de objetivos.")}</p><div className="goals-stat-chart" aria-label={t("Objetivos por estado")}>
                {LIFE.map(([k, v]) => (<div key={k}>
                    <span>{v}</span>
                    <meter aria-label={t("Estado {state}: {count} de {total} objetivos", { state: v, count: formatNumber(stats.lifecycle[k]), total: formatNumber(stats.denominator) })} min="0" max={stats.denominator || 1} value={stats.lifecycle[k]}/>
                    <strong>{stats.lifecycle[k]}</strong>
                  </div>))}
              </div></section><section><h3><Heart size={16} aria-hidden="true"/>{t("Sa\u00FAde dos objetivos")}</h3><p>{t("Distribui\u00E7\u00E3o por sa\u00FAde; os n\u00FAmeros indicam quantidades de objetivos.")}</p><div className="goals-stat-chart" aria-label={t("Objetivos por sa\u00FAde")}>
                {[...HEALTH, ["UNKNOWN", t("N\u00E3o informada")]].map(([k, v]) => <div key={k}><span>{v}</span><meter aria-label={t("Saúde {health}: {count} de {total} objetivos", { health: v, count: formatNumber(stats.health[k] ?? 0), total: formatNumber(stats.denominator) })} min="0" max={stats.denominator || 1} value={stats.health[k] ?? 0}/><strong>{stats.health[k] ?? 0}</strong></div>)}
              </div></section></div>
              <details><summary>{t("Como os indicadores são calculados")}</summary><p>{t("Conclusão: {closed} objetivos fechados entre {current} não arquivados. Responsáveis ativos: {activeOwners} proprietários distintos com objetivos ativos entre {owners} proprietários de objetivos não arquivados. Pessoa, papel e círculo são tipos distintos de proprietário; a atribuição via papel também distingue o proprietário. Resultados-chave arquivados não entram no total. Sem denominador, a taxa não é calculada.", { closed: formatNumber(stats.completion.numerator), current: formatNumber(stats.completion.denominator), activeOwners: formatNumber(stats.activeOwners.numerator), owners: formatNumber(stats.activeOwners.denominator) })}</p><p>{t("Definição: {version}. Os indicadores consideram somente os objetivos que você pode acessar; não representam totais ocultos da organização.", { version: stats.metricDefinitionVersion })}</p></details>
              <p>{t("Dados da organização em {zone}. Atualizado em {time}. Cada objetivo conta uma vez, mesmo em vários períodos.", { zone: stats.zone, time: formatInstant(stats.asOf) })}
                {stats.window.kind === "CURRENT_MONTH" && <> {t("Janela civil: {start} a {end}. Inclui objetivos com pelo menos um período que cruza esse intervalo; não é um histórico de mudanças ocorridas no mês.", { start: formatDate(stats.window.startsOn), end: formatDate(stats.window.endsOn) })}</>}
              </p>
            </>)}
        </div>) : selected ? (<div className="goals-detail">
          <button className="goals-back" onClick={returnToGoals}><ChevronLeft size={16} aria-hidden="true"/>{returningFromQuickView ? "Voltar à hierarquia" : t("Todos os objetivos")}</button>
          <TraceReturnLink context={c} returnTo={new URLSearchParams(c.path.split("?")[1] ?? "").get("returnTo")} disabled={busy} />
          <TraceOrigin context={c} endpoint={`/organizations/${c.organizationId}/goals/${selected.id}/origin`} returnTo={`/goals/${selected.id}`} disabled={busy} />
          <div className="goals-detail-title">
            <i className="goals-row-icon" aria-hidden="true"><Target size={22}/></i>
            <h1>{selected.title}</h1>
          </div>
          <div className="goals-description"><RichText value={selected.descriptionRich ?? (selected.description || t("Sem descri\u00E7\u00E3o"))}/></div>
          <div className="goals-meta">
            <span className="goals-owner">{ownerAvatar(selected)}<span>{t("Proprietário: {owner}", { owner: labelOwner(selected) })}</span></span>
            <span className="goals-chip">{LIFE.find((l) => l[0] === selected.lifecycle)?.[1]}</span>
            <HealthBadge health={selected.health} label={HEALTH.find((l) => l[0] === selected.health)?.[1]}/>
            <span className="goals-chip">
              {selected.privacy === "PRIVATE" ? <Lock size={14} aria-hidden="true"/> : <Globe size={14} aria-hidden="true"/>}
              {selected.privacy === "PRIVATE"
                ? t("Privado") : t("P\u00FAblico na organiza\u00E7\u00E3o")}
            </span>
          </div>
          {(!guest||selected.formalUnit||selected.patternOrigin||selected.goalKind)&&<div className="goals-actions">
            <span>{goalKindOptions(t).find(([kind]) => kind === selected.goalKind)?.[1] ?? "OKR"}</span>
            {selected.formalUnit&&<button onClick={()=>c.navigate("/organograma?item="+selected.formalUnit.id)}>{selected.formalUnit.name}</button>}
            {!guest && <button onClick={() => c.navigate("/goals/contracts?goal=" + selected.id)}>{t("Planos de metas")}</button>}
            {selected.patternOrigin&&<button onClick={()=>c.navigate("/goals/patterns")}>{t("Padrão de cargo · versão {version}", {version: selected.patternOrigin.version})}</button>}
          </div>}
          <div className="goals-actions">
            {selected.capabilities.update && (<button onClick={() => edit(selected)}>{t("Editar objetivo")}</button>)}
            {(!selected.goalKind||selected.goalKind==="OKR")&&selected.capabilities.configure && (<button onClick={openConfig}>{t("Configurar progresso")}</button>)}
            {selected.capabilities.assign && (<button onClick={openAssignments}>{t("Atribui\u00E7\u00F5es")}</button>)}
            {selected.capabilities.transition && <details className="goals-state-actions mare-disclosure"><summary>{t("Estado")}</summary><div>
                {LIFE.filter(([s]) => s !== selected.lifecycle).map(([s, v]) => (<button disabled={busy} key={s} onClick={() => void save("/goals/" + selected.id + "/lifecycle", { lifecycle: s }, selected.version)}>
                  {s === "ACTIVE"
                        ? t("Reabrir") : s === "DRAFT"
                        ? t("Mover para rascunho") : s === "CLOSED" ? t("Fechar") : t("Arquivar")}
                </button>))}</div></details>}
          </div>
          <section className="goals-section goals-overall">
          <div className="goals-section-head">
          <h3>{t("Progresso geral")}</h3>
          {selected.capabilities.update && selected.source === "MANUAL" && (<button onClick={() => {
                    setDraft({
                        value: selected.manualProgress,
                        health: selected.health,
                        comment: "",
                    });
                    setModal("progress-goal");
                }}>{t("Atualizar progresso geral")}</button>)}
          </div>
          <p className="goals-overall-value">
            {selected.progress.display === null
                ? <span className="mare-empty-value">{t("Progresso desconhecido: nenhuma contribui\u00E7\u00E3o conhecida suficiente.")}</span> : <b>{Math.round(selected.progress.display) + "%"}</b>}{" "}
            <span>· {SOURCES.find((s) => s[0] === selected.source)?.[1]}</span>
          </p>
          <progress value={selected.progress.display ?? undefined} max="100" aria-label={t("Progresso geral")}/>
          <ProgressExplanation goal={selected}/>
          </section>
          <section className="goals-section">
          <div className="goals-section-head">
          <h3>{selected.goalKind==="METRIC"?"Indicador da meta":selected.goalKind==="MILESTONE"?"Marco":selected.goalKind==="CHECKLIST"?"Entregas":t("Resultados-chave")}</h3>
          {(!selected.goalKind||selected.goalKind==="OKR")&&selected.capabilities.update && (<button onClick={() => {
                    setDraft({
                        title: "",
                        description: "",
                        resultType: "QUANTITATIVE",
                        initialValue: "0",
                        targetValue: "100",
                        unit: "",
                        health: "ON_TRACK",
                        excluded: false,
                    });
                    setModal("kr");
                }}>
              <Plus size={16}/>{t("Adicionar resultado-chave")}</button>)}
          </div>
          {!selected.keyResults.length && (<p className="muted goals-empty-line">{guest ? t("Nenhum resultado-chave compartilhado com você.") : t("Nenhum resultado-chave ainda.")}</p>)}
          {selected.keyResults.length > 0 && <div className="goals-kr-list">
          {selected.keyResults.map((k: Goal) => (<div className={"goals-kr" + (k.archived ? " archived" : "")} key={k.id}>
              <div className="goals-kr-body">
                <div className="goals-kr-title"><strong>{k.title}</strong><HealthBadge health={k.health} label={HEALTH.find((l) => l[0] === k.health)?.[1]}/></div>
                {(k.descriptionRich || k.description) && <RichText value={k.descriptionRich ?? k.description}/>}
                <div className="goals-kr-progress"><ProgressBar value={k.progress?.display}/><b>{percent(k.progress?.display)}</b></div>
                <p>
                  {selected.goalKind === "METRIC" ? <>{t("Valor atual")}: {formatDecimal(k.currentValue, locale)} {k.unit} · {t("Meta")}: {formatDecimal(k.targetValue, locale)} {k.unit}</> : <>{k.currentValue} / {k.targetValue} {k.unit}</>}{" "}
                  {k.archived ? "· " + t("Arquivado") : ""}
                  {" · " + t("Confiança") + ": " + t(k.confidenceLevel === "HIGH" ? "Alta" : k.confidenceLevel === "MEDIUM" ? "Média" : k.confidenceLevel === "LOW" ? "Baixa" : "Não informada")}
                </p>
                <details className="goals-calculation mare-disclosure quiet"><summary>{t("Cálculo do resultado-chave")}</summary>
                  <p>{t("({current} − {initial}) ÷ ({target} − {initial}) × 100",{current:k.currentValue,initial:k.initialValue,target:k.targetValue})}</p>
                  <p>{t("A exibição fica entre 0% e 100%. Saúde e confiança não alteram o cálculo.")}</p>
                </details>
              </div>
              {k.links?.length > 0 && <div className="goals-links">
                {k.links?.map((link: Goal) => (<button key={link.kind + link.id} onClick={() => c.navigate(link.kind === "TASK"
                        ? "/projects/tasks/" + link.id
                        : "/projects/" + link.id)}>
                    {link.titleSource === "FALLBACK" ? t(link.kind === "TASK" ? "Tarefa vinculada" : "Projeto vinculado") : <>{t(link.kind === "TASK" ? "Tarefa" : "Projeto")} · {link.title}</>}
                  </button>))}
              </div>}
              {selected.capabilities.update && <div className="goals-kr-actions">
              {selected.capabilities.update && (<button disabled={!selected.capabilities.link} title={!selected.capabilities.link
                        ? t("A integra\u00E7\u00E3o com Trabalho precisa ser registrada no servidor.") : undefined} onClick={() => {
                        setDraft({
                            id: k.id,
                            version: k.version,
                            links: (k.links ?? []).map((l: Goal) => ({
                                kind: l.kind,
                                id: l.id,
                            })),
                        });
                        setModal("links");
                    }}>{t("V\u00EDnculos")}</button>)}
              {selected.capabilities.update && (<>
                  <button onClick={() => {
                        setDraft(k);
                        setModal("kr-edit");
                    }}>{t("Editar")}</button>
                  {!k.archived && (<button onClick={() => {
                            setDraft({
                                ...k,
                                value: ["MILESTONE", "BINARY"].includes(k.resultType)
                                    ? String(k.currentValue === (k.resultType === "BINARY" ? "1" : "100"))
                                    : k.currentValue,
                                comment: "",
                            });
                            setModal("progress");
                        }}>{t("Atualizar progresso")}</button>)}
                </>)}
              </div>}
            </div>))}
          </div>}
          </section>
          <section className="goals-section">
          <h3>{t("Objetivos filhos")}</h3>
          {selected.children.length ? <div className="goals-list goals-children">{selected.children.map((g: Goal) => row(g))}</div> : <p className="muted goals-empty-line">{t("Nenhum objetivo filho.")}</p>}
          </section>
          {selected.capabilities.history !== false && <section className="goals-section">
          <h3>{t("Atividade")}</h3>
          {!history.length && <p className="muted goals-empty-line">{t("Nenhuma atividade registrada.")}</p>}
          {history.length > 0 && <div className="goals-activity">
          {history.map((h) => (<div className="audit-row" key={h.id}>
              <span>
                {t(ACTIVITY[h.action] ?? "Objetivo alterado")}
                {h.comment && <p>{h.comment}</p>}
                {h.progressUpdate && <p>{h.progressUpdate.previousValue} → {h.progressUpdate.value}{" · " + t("Confiança") + ": " + t(h.progressUpdate.confidenceLevel === "HIGH" ? "Alta" : h.progressUpdate.confidenceLevel === "MEDIUM" ? "Média" : h.progressUpdate.confidenceLevel === "LOW" ? "Baixa" : "Não informada")}</p>}
              </span>
              <time dateTime={h.at}>{formatInstant(h.at)}</time>
            </div>))}
          </div>}
          </section>}
        </div>) : (<>
          <div className="collection-toolbar goals-toolbar">
            <div className="goals-mobile-reading">
              <button className="goals-mobile-reading-trigger" type="button" popoverTarget={mobileViewsId}
                  aria-label={t("Exibição") + " · " + activeMode[1]} aria-haspopup="dialog">
                <ActiveModeIcon size={16} aria-hidden="true" />
                <span>{activeMode[1]}</span><ChevronDown size={13} aria-hidden="true" />
              </button>
              <div className="formal-popover goals-mobile-reading-menu" id={mobileViewsId} ref={mobileViews} popover="auto" role="dialog" aria-label={t("Exibição")}>
                {menuModes(coreModes)}
                <div className="formal-menu-section">{menuModes([...secondaryModes])}</div>
                {readingSettings}
              </div>
            </div>
            <div className="formal-view-switch goals-views" role="group" aria-label={t("Exibição")}>
              {coreModes.map(([key, label, Icon]) => <button key={key}
                  aria-pressed={activeMode[0] === key} onClick={() => changeReadingMode(key)}>
                  <Icon size={16} aria-hidden="true" />{label}
              </button>)}
            </div>
            <div className="toolbar-spacer"/>
            <button className="goals-filter-toggle" aria-label={t("Filtrar")} aria-haspopup="dialog"
                type="button" popoverTarget={filtersId} data-filtered={filterCount > 0}>
              <Filter size={16} aria-hidden="true" />
              <span className="goals-filter-label">{t("Filtrar")}</span>
              {filterCount > 0 && <b className="goals-filter-count" aria-hidden="true">{filterCount}</b>}
            </button>
            <button className="goals-search-toggle" aria-label={t("Pesquisar objetivos")} aria-expanded={searchOpen} onClick={() => setSearchOpen((v) => !v)}>
              <Search size={16}/>
            </button>
            <div className="goals-desktop-options">
              <button className="goals-desktop-options-trigger" type="button" popoverTarget={desktopViewsId}
                  title="Mais opções de objetivos" aria-label="Mais opções de objetivos" aria-haspopup="dialog" data-selected={usingSecondaryView}>
                {usingSecondaryView ? <><ActiveModeIcon size={16} aria-hidden="true" /><span>{activeMode[1]}</span><ChevronDown size={13} aria-hidden="true" /></>
                    : <Ellipsis size={19} aria-hidden="true" />}
              </button>
              <div className="formal-popover goals-desktop-menu" id={desktopViewsId} ref={desktopViews} popover="auto" role="dialog" aria-label="Mais opções de objetivos">
                {menuModes([...secondaryModes])}
                {readingSettings}
              </div>
            </div>
            {caps.create && <button className="primary goals-mobile-add" aria-label={t("Adicionar objetivo")} title={t("Adicionar objetivo")} onClick={() => edit()}>
              <Plus size={19} aria-hidden="true" />
            </button>}
            {searchOpen && (<label className="goals-search">
                <Search size={16}/>
                <input aria-label={t("Pesquisar objetivos")} autoFocus placeholder={t("Pesquisar objetivos\u2026")} value={search} onChange={(e) => setSearch(e.target.value)}/>
              </label>)}
          </div>
          <div className="formal-popover goals-filter-menu" id={filtersId} ref={filterMenu} popover="auto" role="dialog" aria-label={t("Filtrar")}>
              <div className="goals-filter-head">
                <strong>{t("Filtrar")}</strong>
                <button aria-label={t("Fechar filtros")} onClick={() => filterMenu.current?.hidePopover()}>
                  <X size={16} aria-hidden="true" />
                </button>
              </div>
              {!guest && <Field label="Tipo de meta"><Select value={goalKind} onChange={setGoalKind} options={goalKindOptions(t)} empty="Todos os tipos"/></Field>}
              {!guest && !!formal.data?.units.length && <Field label="Unidade formal"><Select value={unitId} onChange={setUnitId} options={formal.data.units.map((u) => [u.id, u.name])} empty={t("Todas")}/></Field>}
              <Field label="Estado">
                <Select value={lifecycle} onChange={setLifecycle} options={LIFE} empty={t("Todos")}/>
              </Field>
              <Field label="Saúde">
                <Select value={health} onChange={setHealth} options={HEALTH} empty={t("Todas")}/>
              </Field>
              <Field label="Período">
                <Select value={period} onChange={setPeriod} options={periods.map((p) => [p.id, p.title])} empty={t("Todos")}/>
              </Field>
              <Field label="Categoria">
                <Select value={category} onChange={setCategory} options={[["TEAM",t("Equipe")],["COMPANY",t("Organização")],["INDIVIDUAL",t("Individual")]]} empty={t("Todas")}/>
              </Field>
              {!guest && <Field label="Proprietário">
                <Select value={ownerId} onChange={setOwnerId} options={filterOwners} empty={t("Todos")}/>
              </Field>}
              <button onClick={clearFilters}>{t("Limpar filtros")}</button>
          </div>
          {!guest && !!visible.length && <div className="goals-board-overview">
            <div className="goals-board-kpis" aria-label="Situação dos objetivos">
              <div><strong>{visible.length}</strong><span>{activePeriod?.title ?? "Objetivos do recorte"}</span></div>
              {healthCounts.map(({ key, label, count }) => {
                const Icon = HEALTH_ICONS[key];
                return <div key={key} data-health={key} className="goals-board-kpi-status" title={label + " · " + count}>
                  {Icon && <Icon size={15} aria-hidden="true" />}
                  <strong>{count}</strong><span>{label}</span>
                </div>;
              })}
              <div className="goals-board-distribution" aria-hidden="true">
                {healthCounts.map(({ key, count }) => count > 0 && <i key={key} data-health={key} style={{ flex: count }} />)}
              </div>
            </div>
          </div>}
          {guest && sharedKeyResults.length > 0 && <div className="goals-list"><h3>{t("Resultados-chave compartilhados")}</h3>{sharedKeyResults.map(k => <button className="goals-row" key={k.id} onClick={() => c.navigate("/goals/key-results/" + k.id)}><Target size={17}/><span><strong>{k.title}</strong><small>{k.currentValue} / {k.targetValue} {k.unit}</small></span></button>)}</div>}
          {!visible.length && loadFailed ? null : !visible.length && guest && sharedKeyResults.length ? <p>{t("Nenhum objetivo compartilhado com você.")}</p> : !visible.length ? (<div className="goals-empty">
              <span className="goals-empty-icon" aria-hidden="true">
                <Target size={28} strokeWidth={1.65} />
              </span>
              <div className="goals-empty-copy">
                <h3>
                  {goals.length || filtered
                    ? t("Nenhum objetivo neste filtro") : t("Nenhum objetivo ainda")}
                </h3>
                <p>
                  {filtered
                    ? t("Nenhum objetivo corresponde \u00E0 sele\u00E7\u00E3o. Ajuste ou limpe os filtros para ver outros objetivos.") : guest ? t("Os objetivos compartilhados com você aparecem aqui.") : t("Defina objetivos para acompanhar o que \u00E9 mais importante para sua organiza\u00E7\u00E3o.")}
                </p>
              </div>
              {filtered ? <button onClick={clearFilters}>{t("Limpar filtros")}</button> : caps.create && (<button onClick={() => edit()}>
                  <Plus size={16}/>{t("Adicionar objetivo")}</button>)}
            </div>) : grouping ? <div className="goals-group-board" data-lens={grouping}>
              {patternCatalog.error && <p role="alert">{patternCatalog.error}</p>}
              {grouping === "position" && !patternCatalog.data && !patternCatalog.error ? <p role="status">{t("Carregando padrões de cargo…")}</p>
                : [...grouped.entries()].sort(([,a],[,b])=>a.title.localeCompare(b.title,"pt-BR")).map(([id, group]) => {
                    const unit = formal.data?.units.find((item) => item.id === id);
                    const person = c.members.find((item) => item.id === id);
                    const profile = patternCatalog.data?.items.find((item) => item.profile.id === id)?.profile;
                    return <section key={id} aria-label={group.title} className="goals-group-section">
                        <header>
                          {grouping === "unit" ? <Building2 size={20} /> : grouping === "person" ? <Users size={20} /> : <BriefcaseBusiness size={20} />}
                          <span><h3>{group.title}</h3><small>
                            {grouping === "unit" && unit && formal.data?.levels.find((item) => item.id === unit.levelId)?.name}
                            {grouping === "person" && person && formal.data?.units.find((item) => item.id === formal.data?.positions.find((seat) => seat.memberId === person.id)?.unitId)?.name}
                            {grouping === "position" && profile && "Padrão de cargo"}
                          </small></span>
                          <span className="goals-group-count">{group.items.length} {group.items.length === 1 ? "objetivo" : "objetivos"}</span>
                        </header>
                        <div>{group.items.map((goal) => <div key={goal.id}>{boardCard(goal)}</div>)}</div>
                    </section>;
                })}
              {grouping === "position" && <button onClick={() => c.navigate("/goals/patterns")}>{t("Ver padrões por cargo")}</button>}
            </div> : view === "timeline" ? <Timeline items={visible} periods={periods} navigate={c.navigate} />
              : view === "hierarchy" && !guest ? <div className={quickGoal ? "goals-hierarchy-context" : undefined}>
                <section className="goals-cascade" aria-label={t("Desdobramento de objetivos")}>
                  {goalBranches.get("")?.length ? <ul>{goalBranches.get("")?.map((goal) => branch(goal, true))}</ul>
                      : <p className="goals-empty-line">{t("Não há objetivos neste recorte da hierarquia.")}</p>}
                </section>
                {quickGoal && quickDetails(quickGoal)}
              </div> : <div className="goals-list">
                {(view === "hierarchy" ? visible.filter((g) => !g.parentId || !visible.some((p) => p.id === g.parentId)) : visible).map((g) => row(g))}
              </div>}
        </>)}
      {modal && (<Modal title={{
                new: t("Adicionar objetivo"),
                edit: t("Editar objetivo"),
                period: t("Adicionar per\u00EDodo"),
                "period-edit": t("Editar per\u00EDodo"),
                kr: t("Adicionar resultado-chave"),
                "kr-edit": t("Editar resultado-chave"),
                progress: t("Atualizar progresso"),
                "progress-goal": t("Atualizar progresso geral"),
                links: t("V\u00EDnculos"),
                config: t("Configurar progresso"),
                assign: t("Atribui\u00E7\u00F5es"),
            }[modal] ?? ""} key={modal} context={c} busy={busy} requestExit={modalExit} state={modalState} close={() => !busy && setModal("")}>
          <form className="edit-form" onSubmit={submit}><div className="goals-form-fields">
            {versionConflict && <div className="notice" role="alert">
                <p>{t("Este registro mudou. Seu rascunho continua no formulário e não foi salvo. Atualize os dados sem fechar; copie o que deseja manter, feche e reabra o formulário para revisar a versão atual.")}</p>
                <button type="button" disabled={refreshing} onClick={() => setTick(v => v + 1)}>{t("Atualizar dados sem fechar")}</button>
              </div>}
            {error && (<div className="notice" role="alert">
                {error}
              </div>)}
            {modal === "new" && reviewing && <section aria-label={t("Revise antes de criar")}>
              <h3>{t("Revise antes de criar")}</h3>
              <p>{draft.title} · {ownerOptions.find(([id]) => id === draft.ownerType + ":" + draft.ownerId)?.[1]}</p>
              <p>{periods.filter(p => draft.periodIds?.includes(p.id)).map(p => p.title).join(" · ")}</p>
              <p>{draft.privacy === "PRIVATE" ? "Visibilidade privada" : "Visibilidade da organização"}</p>
              {draft.formalUnitId && <p>{t("Unidade formal")}: {formal.data?.units.find(u => u.id === draft.formalUnitId)?.name}</p>}
              {draft.parentId && <p>{t("Desdobramento de {parent}.", {parent: optionsGoals.find(([id]) => id === draft.parentId)?.[1] ?? ""})}</p>}
              {draft.goalKind === "METRIC" && <p>{draft.measure?.indicator}: {draft.measure?.initialValue} → {draft.measure?.targetValue} {draft.measure?.unit}</p>}
              <button type="button" onClick={() => setReviewing(false)}>{t("Voltar ao objetivo")}</button>
            </section>}
            {(modal === "new" || modal === "edit") && !reviewing && (<>
                <Field label="Título obrigatório">
                  <input autoFocus required placeholder={t("Adicionar t\u00EDtulo")} maxLength={200} value={draft.title} onChange={(e) => update("title", e.target.value)}/>
                </Field>
                  <RichEditor placeholder={t("Clique para adicionar uma descri\u00E7\u00E3o\u2026")} value={draft.descriptionRich ?? draft.description ?? ""} onChange={(value) => update("descriptionRich", value)} pending={busy} error={error || undefined}/>
                {modal==="new"&&<>
                  <GoalKindPicker value={draft.goalKind ?? "OKR"} onChange={(kind) => update("goalKind", kind)} />
                  {draft.goalKind==="CHECKLIST"&&<Field label="Entregas · uma por linha">
                    <textarea required rows={4} value={draft.steps??""} onChange={event=>update("steps",event.target.value)}/>
                  </Field>}
                  {draft.goalKind==="METRIC"&&<div className="guided-metric-fields">
                    <Field label="Indicador"><input required value={draft.measure?.indicator??""} onChange={e=>update("measure",{...draft.measure,indicator:e.target.value})}/></Field>
                    <Field label="Unidade de medida"><input required value={draft.measure?.unit??""} onChange={e=>update("measure",{...draft.measure,unit:e.target.value})}/></Field>
                    <Field label="Valor inicial"><input type="number" min="0" step="any" required value={draft.measure?.initialValue??""} onChange={e=>update("measure",{...draft.measure,initialValue:e.target.value})}/></Field>
                    <Field label="Alvo"><input type="number" min="0" step="any" required value={draft.measure?.targetValue??""} onChange={e=>update("measure",{...draft.measure,targetValue:e.target.value})}/></Field>
                  </div>}
                  <GoalDraftPreview kind={draft.goalKind ?? "OKR"} measure={draft.measure} steps={draft.steps} />
                </>}
                {goalModes.data?.formalUnit!==false&&!!formal.data?.units.length&&<Field label="Unidade formal"><Select value={draft.formalUnitId??""}
                    onChange={v=>update("formalUnitId",v||null)} options={formal.data.units.map(u=>[u.id,u.name])} empty="Sem unidade vinculada"/></Field>}
                {goalModes.data?.cascade!==false&&<Field label="Objetivo superior"><Select value={draft.parentId??""} onChange={v=>update("parentId",v||null)}
                    options={optionsGoals} empty="Sem desdobramento"/></Field>}
                <Field label="Proprietário obrigatório">
                  <select required value={draft.ownerId ? draft.ownerType + ":" + draft.ownerId : ""} onChange={(e) => {
                    const [ownerType, ownerId] = e.target.value.split(":");
                    update("ownerType", ownerType);
                    update("ownerId", ownerId);
                    update("ownerViaRoleId", null);
                }}>
                    <option value="">{t("Selecionar propriet\u00E1rio")}</option>
                    {ownerOptions.map(([id, name]) => (<option key={id} value={id}>
                        {name}
                      </option>))}
                  </select>
                </Field>
                {draft.ownerType === "MEMBER" &&
                    activeOccupancies(draft.ownerId).length > 0 && (<Field label="Por meio do papel">
                      <Select value={draft.ownerViaRoleId ?? ""} onChange={(v) => update("ownerViaRoleId", v || null)} options={activeOccupancies(draft.ownerId).map((o) => [
                        o.roleId!,
                        c.structure.nodes.find((n) => n.entityId === o.roleId)
                            ?.name ?? t("Papel"),
                    ])} empty={t("Atribui\u00E7\u00E3o pessoal")}/>
                    </Field>)}
                <div className="goals-form-grid">
                  <div className="goals-form-pair">
                    <Field label="Períodos obrigatórios">
                      <PeriodPicker periods={periods.filter((p) => !p.archived)} value={draft.periodIds} onChange={(v) => update("periodIds", v)}/>
                      <small className="goals-period-help">{t("Os per\u00EDodos s\u00E3o definidos para toda a organiza\u00E7\u00E3o pelos administradores.")}{" "}
                        {caps.periodManage&&<button type="button" onClick={() => modalExit.current(() => {
                    setModal("");
                    c.navigate("/goals/settings");
                })}>{t("Gerenciar per\u00EDodos")}</button>}
                      </small>
                    </Field>
                    <Field label="Categoria">
                      <Select value={draft.category} onChange={(v) => update("category", v)} options={[
                    ["TEAM", t("Equipe")],
                    ["COMPANY", t("Organiza\u00E7\u00E3o")],
                    ["INDIVIDUAL", t("Individual")],
                ]}/>
                    </Field>
                  </div>
                  <div className="goals-form-pair">
                    <Field label="Visibilidade">
                      <Select value={draft.privacy} onChange={(v) => update("privacy", v)} options={[
                    ["PUBLIC", t("P\u00FAblico na organiza\u00E7\u00E3o")],
                    ["PRIVATE", t("Privado")],
                ]}/>
                    </Field>
                    <Field label="Saúde">
                      <Select value={draft.health} onChange={(v) => update("health", v)} options={HEALTH}/>
                    </Field>
                  </div>
                </div>
                {modal === "new" && <GuidedPreview title={t("Como o objetivo vai aparecer")}>
                  <dl className="guided-facts guided-facts-row">
                    <div><dt>{t("Proprietário")}</dt><dd>{ownerOptions.find(([id]) => id === draft.ownerType + ":" + draft.ownerId)?.[1] ?? t("Selecionar proprietário")}</dd></div>
                    <div><dt>{t("Visibilidade")}</dt><dd>{draft.privacy === "PRIVATE" ? t("Privado") : t("Público na organização")}</dd></div>
                    {draft.formalUnitId && <div><dt>{t("Unidade formal")}</dt><dd>{formal.data?.units.find((unit) => unit.id === draft.formalUnitId)?.name}</dd></div>}
                    {draft.parentId && <div><dt>{t("Objetivo superior")}</dt><dd>{optionsGoals.find(([id]) => id === draft.parentId)?.[1]}</dd></div>}
                  </dl>
                </GuidedPreview>}
              </>)}
            {(modal === "period" || modal === "period-edit") && (<>
                <Field label="Título">
                  <input required value={draft.title} onChange={(e) => update("title", e.target.value)}/>
                </Field>
                <Field label="Início">
                  <input required type="date" value={draft.startsOn} onChange={(e) => update("startsOn", e.target.value)}/>
                </Field>
                {modal === "period" ? <Field label="Duração em meses">
                  <input type="number" required min="1" max="120" step="1" value={draft.frequency ?? ""}
                    onChange={(e) => update("frequency", e.target.value ? e.target.valueAsNumber : undefined)} />
                </Field> : <Field label="Fim">
                  <input required type="date" min={draft.startsOn} value={draft.endsOn} onChange={(e) => update("endsOn", e.target.value)}/>
                </Field>}
                <GoalPeriodPreview startsOn={draft.startsOn} months={modal === "period" ? draft.frequency : undefined}
                  endsOn={modal === "period-edit" ? draft.endsOn : undefined} />
                {modal === "period-edit" && (<label>
                    <input type="checkbox" checked={draft.archived} onChange={(e) => update("archived", e.target.checked)}/>{t("Arquivado")}</label>)}
              </>)}
            {(modal === "kr" || modal === "kr-edit") && (<>
                <Field label="Título">
                  <input required maxLength={200} value={draft.title} onChange={(e) => update("title", e.target.value)}/>
                </Field>
                  <RichEditor value={draft.descriptionRich ?? draft.description ?? ""} onChange={(value) => update("descriptionRich", value)} pending={busy} error={error || undefined}/>
                {modal === "kr" && (<Field label="Tipo">
                    <Select value={draft.resultType} onChange={(v) => update("resultType", v)} options={[
                        ["QUANTITATIVE", t("Quantitativo")],
                        ["PERCENTAGE", t("Percentual")],
                        ["MILESTONE", t("Marco")],
                        ["BINARY", t("Bin\u00E1rio")],
                        ["CUSTOM", t("Escala personalizada")],
                    ]}/>
                  </Field>)}
                {draft.resultType === "CUSTOM" && <p>{t("A escala personalizada usa valor inicial, meta e unidade definidos por voc\u00EA. O progresso \u00E9 linear entre in\u00EDcio e meta; tamb\u00E9m aceita metas decrescentes.")}</p>}
                {!["MILESTONE", "BINARY"].includes(draft.resultType) && (<>
                    {modal === "kr" && (<Field label="Valor inicial">
                        <input required inputMode="decimal" value={draft.initialValue} onChange={(e) => update("initialValue", e.target.value)}/>
                      </Field>)}
                    <Field label="Meta">
                      <input required inputMode="decimal" value={draft.targetValue} onChange={(e) => update("targetValue", e.target.value)}/>
                    </Field>
                    <Field label="Unidade">
                      <input maxLength={50} value={draft.unit} onChange={(e) => update("unit", e.target.value)}/>
                    </Field>
                  </>)}
                <Field label="Saúde">
                  <Select value={draft.health} onChange={(v) => update("health", v)} options={HEALTH}/>
                </Field>
                <label>
                  <input type="checkbox" checked={draft.excluded} onChange={(e) => update("excluded", e.target.checked)}/>{t("Excluir do c\u00E1lculo")}</label>
                {modal === "kr-edit" && (<label>
                    <input type="checkbox" checked={draft.archived} onChange={(e) => update("archived", e.target.checked)}/>{t("Arquivado")}</label>)}
              </>)}
            {(modal === "progress" || modal === "progress-goal") && (<>
                <p>{draft.title}</p>
                <Field label="Valor atual">
                  {["MILESTONE", "BINARY"].includes(draft.resultType) ? (<Select value={draft.value} onChange={(v) => update("value", v)} options={[
                        ["false", t("N\u00E3o conclu\u00EDdo")],
                        ["true", t("Conclu\u00EDdo")],
                    ]}/>) : (<input required inputMode="decimal" value={draft.value} onChange={(e) => update("value", e.target.value)}/>)}
                </Field>
                <Field label="Saúde">
                  <Select value={draft.health} onChange={(v) => update("health", v)} options={HEALTH}/>
                </Field>
                {modal === "progress" && <Field label="Confiança">
                  <Select value={draft.confidenceLevel ?? ""} onChange={(v) => update("confidenceLevel", v || null)} options={[["LOW", t("Baixa")], ["MEDIUM", t("Média")], ["HIGH", t("Alta")]]} empty={t("Não informada")}/>
                </Field>}
                <Field label="Comentário">
                  <textarea maxLength={1000} value={draft.comment} onChange={(e) => update("comment", e.target.value)}/>
                </Field>
              </>)}
            {modal === "links" && (<>
                <p>{t("Vincular um recurso n\u00E3o concede acesso a ele. A lista respeita suas permiss\u00F5es atuais.")}</p>
                {!linkOptions.length && (<p>{t("Nenhum recurso acess\u00EDvel dispon\u00EDvel.")}</p>)}
                {linkOptions.map((l) => (<label key={l.kind + l.id}>
                    <input type="checkbox" checked={draft.links.some((v: Goal) => v.id === l.id && v.kind === l.kind)} onChange={(e) => update("links", e.target.checked
                        ? [...draft.links, { kind: l.kind, id: l.id }]
                        : draft.links.filter((v: Goal) => v.id !== l.id || v.kind !== l.kind))}/>
                    {l.title} · {l.kind === "TASK" ? t("Tarefa") : t("Projeto")}
                  </label>))}
              </>)}
            {modal === "config" && (<>
                <Field label="Fonte de progresso">
                  <Select value={draft.source} onChange={(v) => update("source", v)} options={SOURCES}/>
                </Field>
                {[
                    ["manualProgress", t("Progresso manual")],
                    ["krWeight", t("Peso dos resultados-chave")],
                    ["childWeight", t("Peso dos objetivos filhos")],
                ].map(([k, label]) => (<Field key={k} label={label}>
                    <input required inputMode="decimal" value={draft[k]} onChange={(e) => update(k, e.target.value)}/>
                  </Field>))}
                {["keyResults", "children"].map((group) => (<fieldset key={group}>
                    <legend>
                      {group === "keyResults"
                        ? t("Resultados-chave") : t("Objetivos filhos")}
                    </legend>
                    {draft[group].map((i: Goal, index: number) => (<div className="goals-weight-row" key={i.id}>
                        <Field label={i.title} literal>
                          <input required inputMode="decimal" value={i.weight} onChange={(e) => update(group, draft[group].map((r: Goal, n: number) => n === index
                            ? { ...r, weight: e.target.value }
                            : r))}/>
                        </Field>
                        <label>
                          <input type="checkbox" checked={i.excluded} onChange={(e) => update(group, draft[group].map((r: Goal, n: number) => n === index
                            ? { ...r, excluded: e.target.checked }
                            : r))}/>{t("Excluir")}</label>
                      </div>))}
                  </fieldset>))}
                <GoalSourcesPreview source={draft.source} manual={draft.manualProgress}
                  krWeight={draft.krWeight} childWeight={draft.childWeight}
                  keyResults={draft.keyResults} children={draft.children}
                  archived={new Set([
                    ...(selected?.keyResults ?? []), ...(selected?.children ?? []),
                  ].filter((item: Goal) => item.archived || item.lifecycle === "ARCHIVED").map((item: Goal) => item.id))} />
              </>)}
            {modal === "assign" && (<>
                <p>{t("Atribui\u00E7\u00F5es funcionais de objetivos e resultados-chave s\u00E3o independentes da ocupa\u00E7\u00E3o de pap\u00E9is.")}</p>
                {draft.assignments.map((a: Goal, index: number) => (<fieldset key={index}>
                    <legend>{t("Atribuição {number}", { number: formatNumber(index + 1) })}</legend>
                    <Field label="Membro">
                      <Select value={a.memberId} onChange={(v) => update("assignments", draft.assignments.map((r: Goal, n: number) => n === index
                        ? { ...r, memberId: v, viaRoleId: null }
                        : r))} options={c.members
                        .filter((m) => m.status === "ACTIVE")
                        .map((m) => [m.id, m.displayName])} empty={t("Selecionar membro")}/>
                    </Field>
                    <Field label="Função">
                      <Select value={a.functionalRole} onChange={(v) => update("assignments", draft.assignments.map((r: Goal, n: number) => n === index ? { ...r, functionalRole: v } : r))} options={[
                        ["LEAD", t("Respons\u00E1vel")],
                        ["CONTRIBUTOR", t("Contribuidor")],
                        ["FOLLOWER", t("Observador")],
                    ]}/>
                    </Field>
                    <Field label="Por meio do papel">
                      <Select value={a.viaRoleId ?? ""} onChange={(v) => update("assignments", draft.assignments.map((r: Goal, n: number) => n === index ? { ...r, viaRoleId: v || null } : r))} options={activeOccupancies(a.memberId).map((o) => [
                        o.roleId!,
                        c.structure.nodes.find((n) => n.entityId === o.roleId)
                            ?.name ?? t("Papel"),
                    ])} empty={t("Atribui\u00E7\u00E3o pessoal")}/>
                    </Field>
                    <Field label="Resultado-chave">
                      <Select value={a.keyResultId ?? ""} onChange={(v) => update("assignments", draft.assignments.map((r: Goal, n: number) => n === index
                        ? { ...r, keyResultId: v || null }
                        : r))} options={selected?.keyResults.map((k: Goal) => [
                        k.id,
                        k.title,
                    ]) ?? []} empty={t("Objetivo inteiro")}/>
                    </Field>
                    <button type="button" onClick={() => update("assignments", draft.assignments.filter((_: unknown, n: number) => n !== index))}>{t("Remover atribui\u00E7\u00E3o")}</button>
                  </fieldset>))}
                <button type="button" onClick={() => update("assignments", [
                    ...draft.assignments,
                    {
                        memberId: "",
                        functionalRole: "CONTRIBUTOR",
                        keyResultId: null,
                        viaRoleId: null,
                    },
                ])}>{t("Adicionar atribui\u00E7\u00E3o")}</button>
              </>)}
            </div><div className="form-actions">
              <button type="button" disabled={busy} onClick={() => modalExit.current()}>{t("Cancelar")}</button>
              <button className="primary" disabled={busy || versionConflict ||
                ((modal === "new" || modal === "edit") &&
                    (!draft.title?.trim() ||
                        !draft.ownerId ||
                        !draft.periodIds?.length))}>
                {busy ? t("Salvando\u2026") : modal === "new" ? (!reviewing && (draft.formalUnitId || draft.parentId || c.path.includes("new=1")) ? "Revisar objetivo" : t("Criar")) : t("Salvar")}
              </button>
            </div>
          </form>
        </Modal>)}
    </section>);
}
export const feature: FeatureDefinition = {
    ...goalsMetadata,
    Component: ({context}) => /^\/goals\/contracts(?:[/?]|$)/.test(context.path) ? <GoalContracts key={context.organizationId} context={context} />
      : context.path.startsWith("/goals/patterns") ? <GoalPatterns context={context} /> : <Goals context={context} />,
    sidebar: Sidebar,
};
