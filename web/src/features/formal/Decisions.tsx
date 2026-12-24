import { memberAuthorities } from "./member-authorities";
import { errorMessage } from "../../api";
import { governanceVocabulary } from "../../governance-vocabulary";
import { createContext, useContext, useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  ArrowRightLeft,
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Link2,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";
import type { FeatureContext } from "../../feature-contract";
import { useResource, resourcePath } from "./shared";
import { HelpTip } from "./FieldHelp";
import "./decisions.css";

const base = "/structure-decisions";
const kinds = {
  UNIT: "Unidade",
  POSITION: "Posição",
  ROLE: "Papel",
  CIRCLE: "Círculo",
};
const KindNames = createContext(kinds);
const modes = {
  APPROVE: "Aprovar",
  CONSENT: "Consentir",
  CONSULT: "Dar parecer",
  INFORM: "Ser informado",
};
const status = {
  OPEN: "Em análise",
  CHANGED: "Estrutura alterada",
  BLOCKED: "Com objeção",
  APPROVED: "Concluída",
  READY: "Pronta para aplicar",
  CANCELLED: "Cancelada",
};
const verbs: Record<string, string> = {
  AGREE: "Concordou",
  OBJECT: "Apresentou objeção",
  COMMENT: "Deu parecer",
  REVISE: "Reabriu a decisão",
  CANCEL: "Cancelou",
  CREATE: "Fez a proposta",
  APPLY: "Aplicou a mudança",
};
type Person = { id: string; name: string };
type Ref = Person & {
  kind: keyof typeof kinds;
  parentId: string | null;
  people: Person[];
};
type Basis = { refId: string; mode: keyof typeof modes };
type Part = Basis & { people: Person[]; name: string };
const relations = {
  COOPERATION: {
    name: "Cooperação",
    question: "Como colaboram?",
    target: "Trabalha com",
    verb: "coopera com",
    help: "Duas partes trabalham juntas. Podem cooperar entre si e com outras equipes.",
  },
  DEPENDENCY: {
    name: "Dependência",
    question: "O que uma equipe precisa da outra?",
    target: "Depende de",
    verb: "depende de",
    help: "Escolha a equipe que precisa de uma entrega e depois quem fornece. A dependência pode ser mútua.",
  },
  ACCOUNTABILITY: {
    name: "Prestação de contas",
    question: "Sobre o que presta contas?",
    target: "Presta contas a",
    verb: "presta contas a",
    help: "Um grupo apresenta o que fez a outro. Quem recebe a prestação de contas não ganha chefia nem poder de aprovação.",
  },
  REPORTING: {
    name: "Reporte entre grupos",
    question: "O que está sob supervisão?",
    target: "Reporta-se a",
    verb: "reporta-se a",
    help: "Use para uma linha de supervisão entre grupos. O vínculo não move a equipe no mapa nem muda permissões ou o reporte das posições.",
  },
  REPRESENTATION: {
    name: "Representação",
    question: "Em que assunto?",
    target: "Representada por",
    verb: "é representada por",
    help: "Escolha uma equipe e o papel ou a posição que fala em nome dela. O vínculo acompanha o ocupante e não concede poder de aprovação.",
  },
};
const groupRef = (r: Ref) => r.kind === "UNIT" || r.kind === "CIRCLE";
type Rule = {
  relation?: keyof typeof relations;
  enforceTransfer?: boolean;
  subunitReview?: "APPROVE" | "CONSENT";
  enforceScenario?: boolean;
  maxCents?: number | null;
  id: string;
  version: number;
  subject: string;
  description: string;
  scopeId: string | null;
  kind: "AUTHORITY" | "LINK";
  refId: string;
  startsOn: string | null;
  endsOn: string | null;
  history?: {
    refName?: string;
    people?: Person[];
    at: string;
    actorId: string;
    subject: string;
    refId: string;
  }[];
};
const holds = {
  AREA_CHANGED: "As regras de entrada ou saída mudaram",
  EXPIRED: "Prazo da autoridade encerrado",
  NOT_STARTED: "Autoridade ainda sem vigência",
  RETIRED: "Autoridade retirada",
  REPLACED: "Regra de decisão alterada",
  OVERLAP: "Mais de uma regra para este assunto",
  VACANT: "Sem responsável disponível",
  STRUCTURE: "Estrutura alterada",
};
type Decision = {
  sequential?: boolean;
  followUp?: {amountCents:number; task:string};
  holdReason?: keyof typeof holds;
  scenarioReview?: { id: string };
  hasSource?: boolean;
  basis?: { version: number; amountCents?: number };
  ruleSubject?: string;
  id: string;
  version: number;
  round: number;
  title: string;
  description: string;
  scopeId: string | null;
  sourceId: string | null;
  sourceName?: string;
  destinationId: string | null;
  authorId: string;
  status: keyof typeof status;
  participants: Part[];
  responses: { memberId: string; answer: string; note: string }[];
  events: {
    action: string;
    actorId: string;
    actorName?: string;
    sourceName?: string;
    at: string;
    note: string;
    round: number;
    carried?:boolean;
    amountCents?:number;
    participants?: Part[];
    description?: string;
  }[];
};
function activeStage(d: Decision) {
  return d.participants.find(p => required(p) && p.people.some(member =>
    !d.responses.some(r => r.memberId === member.id && r.answer === "AGREE")));
}
type Data = {
  today: string;
  refs: Ref[];
  rules: Rule[];
  decisions: Decision[];
  memberId: string;
  canManage: boolean;
  canTransfer: boolean;
};
type Start = {
  scenario?: boolean;
  suggestion?: boolean;
  scope?: string;
  dest?: string;
  move?: boolean;
  copy?:Rule;
  view?: "guide" | "read" | "reuse" | "capacity" | "rules" | "list" | "rule" | "link" | "propose" | "detail";
  item?: string;
  seed?: Rule;
};
const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
const names = (r?: Ref) =>
  r?.people.map((x) => x.name).join(", ") ||
  (r?.kind === "UNIT" ? "Sem titular" : r?.kind === "CIRCLE" ? "Sem participantes" : "Sem ocupante");
const required = (b: Basis) => b.mode === "APPROVE" || b.mode === "CONSENT";
const money = (v: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(
    v / 100,
  );
const cents = (s: string) => Math.round(Number(s) * 100);
const valid = (r: Rule, d: Data) =>
  (!r.startsOn || d.today >= r.startsOn) && (!r.endsOn || d.today <= r.endsOn);
const label = (r?: Ref) => r?.name || "Referência indisponível";
export const showDecision = (start: Start) =>
  window.dispatchEvent(new CustomEvent("orgmap-decision", { detail: start }));
export function MemberAuthorities({ c, memberId, memberName, circleIds }: {
  c: FeatureContext; memberId: string; memberName: string; circleIds: string[];
}) {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const refresh = () => setTick(value => value + 1);
    window.addEventListener("orgmap-decision-change", refresh);
    return () => window.removeEventListener("orgmap-decision-change", refresh);
  }, []);
  const { data, error } = useResource<Data>(c, base, tick);
  if (error) return <p role="alert">Não foi possível consultar quem decide.</p>;
  if (!data) return null;
  const rows = memberAuthorities(memberId, circleIds, data.refs, data.rules, data.today);
  if (!rows.length) return null;
  const refs = new Map(data.refs.map(ref => [ref.id, ref]));
  const seats = data.refs.filter(ref => (ref.kind === "POSITION" || ref.kind === "ROLE") &&
    ref.people.some(person => person.id === memberId));
  const entry = (rule: Rule) => {
    const target = refs.get(rule.refId);
    const scope = rule.scopeId ? refs.get(rule.scopeId) : null;
    const parent = scope?.parentId && refs.get(scope.parentId);
    const basis = scope && seats.filter(ref => ref.id === scope.id || ref.parentId === scope.id);
    return <details key={rule.id}>
      <summary>
        <span>
          <strong>{rule.subject}</strong>
          <span>{target ? names(target) : "Referência indisponível"}</span>
          <small>{label(target)} · {rule.scopeId ? label(scope || undefined) : "Toda a organização"}</small>
        </span>
        <ChevronRight size={16} aria-hidden="true"/>
      </summary>
      <div>
        {!!basis?.length && <p>Vínculo de {memberName} · {basis.map(ref => ref.name).join(", ")}</p>}
        {parent && <p>Onde vale · {parent.name} → {scope?.name}</p>}
        {rule.description && <p>{rule.description}</p>}
        {rule.maxCents != null && <p>Até {money(rule.maxCents)} por proposta.</p>}
        {rule.endsOn && <p>Vale até {rule.endsOn.split("-").reverse().join("/")}.</p>}
        <button type="button" onClick={() => showDecision({view:"rules", item:rule.id,
          scope:rule.scopeId || undefined})}>Consultar regra</button>
      </div>
    </details>;
  };
  return <section className="member-authorities" aria-label="Quem decide por assunto">
    <h3>Quem decide por assunto
      <HelpTip topic="quem decide por assunto">Veja as regras em vigor nas equipes e funções desta pessoa e as que valem para toda a organização. A responsabilidade acompanha a função quando muda o ocupante.</HelpTip>
    </h3>
    {rows.slice(0, 4).map(entry)}
    {rows.length > 4 && <details className="member-more-rules">
      <summary>Outros assuntos ({rows.length - 4})<ChevronRight size={16}/></summary>
      {rows.slice(4).map(entry)}
    </details>}
  </section>;
}


export function InContext({
  c,
  id,
  unit = false,
}: {
  c: FeatureContext;
  id: string;
  unit?: boolean;
}) {
  const [tick, set] = useState(0);
  useEffect(() => {
    const reload = () => set((t) => t + 1);
    window.addEventListener("orgmap-decision-change", reload);
    return () => window.removeEventListener("orgmap-decision-change", reload);
  }, []);
  const { data: d, error } = useResource<Data>(
    c,
    c.bootstrap.membership.memberType === "GUEST" ? null : base,
    tick,
  );
  if (!d)
    return error ? (
      <p role="alert">Não foi possível consultar as decisões.</p>
    ) : null;
  const rows = d.rules
    .filter(
      (x) => valid(x, d) && (x.scopeId === id || x.refId === id || !x.scopeId),
    )
    .sort(
      (a, b) =>
        Number(!a.scopeId) - Number(!b.scopeId) || a.kind.localeCompare(b.kind),
    );
  return (
    <section className="sd sd-context" aria-label="Decisões e relações">
      <div className="sd-bar">
        <b>Quem decide e colabora</b>
        <HelpTip topic="autoridades">
          Registre o que uma função pode decidir e como as equipes trabalham
          juntas. Isso não altera permissões de acesso.
        </HelpTip>
      </div>
      {rows.slice(0, 3).map((x) => (
        <button
          key={x.id}
          className="sd-row"
          onClick={() => showDecision({ scope: id, view: "rules", item: x.id })}
        >
          {x.kind === "LINK" ? <Link2 /> : <ShieldCheck />}
          <span>
            {x.subject}
            <small>
              {x.kind === "LINK" ? (
                <>
                  {label(d.refs.find((a) => a.id === x.scopeId))}{" "}
                  {relations[x.relation || "COOPERATION"].verb}{" "}
                  {label(d.refs.find((a) => a.id === x.refId))}
                </>
              ) : (
                <>
                  {label(d.refs.find((a) => a.id === x.refId))} ·{" "}
                  {names(d.refs.find((a) => a.id === x.refId))}
                </>
              )}
            </small>
          </span>
          <ChevronRight />
        </button>
      ))}
      <div className="sd-bar">
        <button
          className="sd-text"
          onClick={() => showDecision({ scope: id, view: "rules" })}
        >
          {rows.length
            ? "Ver relações"
            : d.canManage
              ? "Definir responsabilidades"
              : "Consultar responsabilidades"}{" "}
          <ChevronRight />
        </button>
        {unit && d.canTransfer && (
          <button
            className="sd-text"
            onClick={() =>
              showDecision({ scope: id, move: true, view: "propose" })
            }
          >
            <ArrowRightLeft />
            Transferir
          </button>
        )}
      </div>
    </section>
  );
}
export function DecisionsButton({ context: c }: { context: FeatureContext }) {
  const terms = governanceVocabulary(c.bootstrap);
  const [start, set] = useState<Start | null>(null);
  useEffect(() => {
    function handle(e: Event) {
      set((e as CustomEvent<Start>).detail);
    }
    window.addEventListener("orgmap-decision", handle);
    return () => window.removeEventListener("orgmap-decision", handle);
  }, []);
  return (
    <>
      <button
        type="button"
        title="Decisões e responsabilidades"
        aria-label="Decisões e responsabilidades"
        className="sd-trigger"
        onClick={() => set({})}
      >
        <ClipboardCheck size={19} />
      </button>
      {start &&
        createPortal(
          <KindNames.Provider value={{UNIT:terms.unit, POSITION:terms.position, CIRCLE:terms.circle, ROLE:terms.role}}>
            <Sheet c={c} start={start} close={() => set(null)} />
          </KindNames.Provider>,
          document.body,
        )}
    </>
  );
}
function Sheet({
  c,
  start,
  close,
}: {
  c: FeatureContext;
  start: Start;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [tick, reload] = useState(0),
    [page, P] = useState(start);
  const { data, error } = useResource<Data>(c, base, tick);
  const [err, E] = useState(""),
    [busy, B] = useState(false);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const change = (next: Start) => {
    P(next);
    E("");
    dialog.current?.scrollTo(0, 0);
  };
  async function send(
    path: string,
    body: unknown,
    method: string,
    next: (id: string) => Start,
  ) {
    if (busy) return;
    B(true);
    E("");
    try {
      const { data: r } = await c.api<{ id: string }>(
        resourcePath(c, base + path),
        { method, body },
      );
      reload((t) => t + 1);
      window.dispatchEvent(new Event("orgmap-decision-change"));
      change(next(r.id));
    } catch (e) {
      const code = (e as { code?: string }).code;
      dialog.current?.scrollTo(0, 0);
      E(
        code === "AUTHORITY_CHANGED"
          ? "A autoridade mudou ou expirou. A proposta não pode avançar. Cancele e prepare outra com a regra atual."
          : code === "VERSION_CONFLICT"
            ? "A estrutura ou a proposta mudou. Atualize e confira antes de continuar."
            : code === "VACANT_REFERENCE"
              ? "Há uma função sem ocupante. Preencha a vaga ou escolha outra função."
              : e instanceof Error
                ? errorMessage(e)
                : "Falha ao salvar. Tente novamente.",
      );
    } finally {
      B(false);
    }
  }
  const view = page.view || "list";
  const heading = {
    read: "Revisar vínculos",
    reuse: "Reaproveitar uma prática",
    guide: "Qual recurso usar?",
    capacity: "Disponibilidade semanal",
    list: "Minhas decisões",
    rules: "Quem decide e colabora",
    rule: page.item ? "Editar autoridade" : "Definir autoridade",
    link: "Vínculo de trabalho",
    propose: page.move
      ? "Transferir unidade"
      : page.suggestion
        ? "Enviar uma sugestão"
        : "Propor decisão",
    detail: "Acompanhar decisão",
  }[view];
  const home = (rules = false): Start => ({
    view: rules ? "rules" : "list",
    scope: start.scope,
  });
  const item = data?.decisions.find((x) => x.id === page.item);
  return (
    <dialog
      ref={dialog}
      className="sd sd-sheet"
      data-view={view}
      aria-labelledby="sd-title"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <header>
        {view !== "list" && view !== "rules" && (
          <button
            aria-label="Voltar"
            onClick={() => change(home(["rule","link","read","reuse"].includes(view)))}
          >
            <ArrowLeft />
          </button>
        )}
        <div>
          <small>
            {page.scope
              ? data?.refs.find((x) => x.id === page.scope)?.name
              : c.bootstrap.organization.name}
          </small>
          <h2 id="sd-title">{heading}</h2>
        </div>
        <button aria-label="Fechar decisões" onClick={close}>
          <X />
        </button>
      </header>
      {(err || error) && (
        <p role="alert">
          {err || error}{" "}
          <button
            className="sd-text"
            onClick={() => {
              reload((n) => n + 1);
              E("");
            }}
          >
            Atualizar
          </button>
        </p>
      )}
      {!data && !error && <p role="status">Consultando a estrutura…</p>}
      {data && (
        <fieldset key={view + page.item} disabled={busy}>
          {(view === "list" || view === "rules") && (
            <Directory d={data} page={page} change={change} home={home} />
          )}
          {(view === "rule" || view === "link") && (
            <EditRule d={data} page={page} send={send} home={home} />
          )}
          {view === "read" && data.canManage && <ReadLinks d={data} send={send} />}
          {view === "reuse" && data.canManage && <Reuse d={data} change={change} />}
          {view === "guide" && <NeedGuide d={data} change={change} />}
          {view === "capacity" && <Capacity c={c} d={data} />}
          {view === "propose" && (
            <Propose c={c} d={data} page={page} send={send} />
          )}
          {view === "detail" &&
            (item ? (
              <Respond
                key={item.version}
                c={c}
                d={data}
                item={item}
                send={send}
                close={close}
              />
            ) : (
              <p role="status">Consultando a decisão…</p>
            ))}
        </fieldset>
      )}
    </dialog>
  );
}
type Send = (
  path: string,
  body: unknown,
  method: string,
  next: (id: string) => Start,
) => Promise<void>;
function Picker({
  title,
  refs,
  value,
  onPick,
  optional = false,
  help,
  exclude = [],
}: {
  title: string;
  refs: Ref[];
  value: string;
  onPick: (v: string) => void;
  optional?: boolean;
  help: string;
  exclude?: string[];
}) {
  const [open, O] = useState(false),
    [q, Q] = useState("");
  const kinds = useContext(KindNames);
  const [count, C] = useState(24);
  const selected = refs.find((x) => x.id === value);
  const anchor = useRef<HTMLButtonElement>(null);
  const by = new Map(refs.map((x) => [x.id, x.name]));
  const rows = refs.filter(
    (x) =>
      !exclude.includes(x.id) &&
      fold(
        [x.name, kinds[x.kind], names(x), by.get(x.parentId || "")].join(" "),
      ).includes(fold(q)),
  );
  const score = (r: Ref) =>
    fold(r.name) === fold(q.trim())
      ? 0
      : fold(r.name).startsWith(fold(q.trim()))
        ? 1
        : 2;
  if (q.trim()) rows.sort((a, b) => score(a) - score(b));
  function pick(v: string) {
    onPick(v);
    O(false);
    Q("");
    anchor.current?.focus();
  }
  return (
    <div
      className="sd-pick"
      onKeyDown={(e) => {
        if (open && e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          O(false);
          anchor.current?.focus();
        }
      }}
    >
      <div className="sd-bar">
        <b>{title}</b>
        <HelpTip topic={title}>{help}</HelpTip>
      </div>
      <button
        type="button"
        ref={anchor}
        aria-expanded={open}
        aria-label={title}
        className="sd-row sd-select"
        onClick={() => O(!open)}
      >
        <span>
          {selected
            ? selected.name
            : optional
              ? "Toda a organização"
              : "Escolher na estrutura"}
          {selected && (
            <small>
              {kinds[selected.kind]} · {names(selected)}
            </small>
          )}
        </span>
        <ChevronDown />
      </button>
      {open && (
        <div className="sd-options">
          <input
            autoFocus
            aria-label={"Buscar em " + title}
            placeholder="Buscar equipe, função ou pessoa"
            value={q}
            onChange={(e) => {
              Q(e.target.value);
              C(24);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                if (rows.length === 1) pick(rows[0].id);
              }
            }}
          />
          {optional && (
            <button type="button" className="sd-row" onClick={() => pick("")}>
              Toda a organização
            </button>
          )}
          {rows.slice(0, count).map((x) => (
            <button
              key={x.id}
              type="button"
              className="sd-row"
              data-ref={x.id}
              onClick={() => pick(x.id)}
            >
              <span>
                <small>
                  {[kinds[x.kind], by.get(x.parentId || "")]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
                {x.name}
                <small>{names(x)}</small>
              </span>
              {value === x.id && <Check />}
            </button>
          ))}
          {rows.length > count && (
            <button
              type="button"
              className="sd-text"
              onClick={() => C(count + 24)}
            >
              Mostrar mais
            </button>
          )}
          {!rows.length && <p>Nenhum resultado. Tente outro nome.</p>}
        </div>
      )}
    </div>
  );
}
function Directory({
  d,
  page,
  change,
  home,
}: {
  d: Data;
  page: Start;
  change: (s: Start) => void;
  home: (r?: boolean) => Start;
}) {
  const [q, Q] = useState(""),
    [all, A] = useState(!page.scope),
    [onlyHeld, setOnlyHeld] = useState(false),
    [amount, M] = useState("");
  const ref = (id?: string | null) => d.refs.find((r) => r.id === id);
  const rules = page.view === "rules";
  const matches = (...s: (string | undefined)[]) =>
    fold(s.join(" ")).includes(fold(q));
  const rows = d.rules.filter(
    (r) =>
      (all || !r.scopeId || [r.refId, r.scopeId].includes(page.scope || "")) &&
      matches(
        r.subject,
        r.description,
        ref(r.scopeId)?.name,
        ref(r.refId)?.name,
        names(ref(r.refId)),
      ),
  );
  if (page.item)
    rows.sort(
      (a, b) => Number(b.id === page.item) - Number(a.id === page.item),
    );
  const matching = d.decisions.filter(
    (r) =>
      (all || r.scopeId === page.scope) &&
      matches(r.title, r.description, r.ruleSubject, ref(r.scopeId)?.name),
  );
  const held = matching.filter(item => item.holdReason);
  const decisions = onlyHeld ? held : matching;
  return (
    <>
      <nav>
        <button aria-pressed={!rules} onClick={() => change(home())}>
          Decisões
        </button>
        <button aria-pressed={rules} onClick={() => change(home(true))}>
          Responsabilidades
        </button>
      </nav>
      <p>
        {rules
          ? "Descubra o que cada função pode decidir e como as equipes colaboram."
          : "Consulte as propostas que você iniciou ou das quais participa."}
      </p>
      {!rules && <div className="sd-bar"><button className="sd-text" onClick={()=>change({view:"capacity"})}>Disponibilidade semanal</button><button className="sd-text" onClick={()=>change({view:"guide"})}>Qual recurso usar?</button></div>}
      <div className="sd-search">
        <Search />
        <input
          aria-label="Pesquisar"
          placeholder={rules ? "Assunto, equipe ou pessoa" : "Título ou equipe"}
          value={q}
          onChange={(e) => Q(e.target.value)}
        />
      </div>
      {!rules && (onlyHeld || held.length > 0) && (
        <label className="sd-check">
          <input type="checkbox" checked={onlyHeld} onChange={e => setOnlyHeld(e.target.checked)}/>
          Só decisões em espera ({held.length})
        </label>
      )}
      {rules && rows.some((r) => r.maxCents != null) && (
        <label>
          Consultar valor em reais
          <input
            type="number"
            min="0"
            step="0.01"
            value={amount}
            onChange={(e) => M(e.target.value)}
            placeholder="Ex. 2500"
          />
        </label>
      )}
      {page.scope && (
        <label className="sd-check">
          <input type="checkbox" checked={all} onChange={() => A(!all)} />{" "}
          Incluir outras equipes
        </label>
      )}
      <div className="sd-bar">
        {rules ? (
          d.canManage && (
            <>
              <button
                className="sd-text"
                onClick={() => change({ ...home(), view: "rule" })}
              >
                <Plus />
                Autoridade
              </button>
              <button
                className="sd-text"
                onClick={() => change({ ...home(), view: "link" })}
              >
                <Link2 />
                Relacionar equipes
              </button>
            </>
          )
        ) : (
          <button
            className="sd-text"
            onClick={() => change({ ...home(), view: "propose" })}
          >
            <Plus />
            Propor decisão
          </button>
        )}
      </div>
      {rules && d.canManage && <details><summary>Mais formas de configurar</summary>
        <button className="sd-text" onClick={()=>change({view:"read"})}>Revisar vínculos de um texto</button>
        <button className="sd-text" onClick={()=>change({view:"reuse"})}>Reaproveitar uma prática</button>
      </details>}
      {rules
        ? rows.map((x) => (
            <section className="sd-block" key={x.id}>
              <small>
                {x.kind === "LINK"
                  ? relations[x.relation || "COOPERATION"].name
                  : "Autoridade"}{" "}
                · {x.scopeId ? label(ref(x.scopeId)) : "Toda a organização"}
              </small>
              <h3>{x.subject}</h3>
              {x.subunitReview && <p className="sd-tip">
                {x.subunitReview === "CONSENT" ? "Consentimento" : "Aprovação"} para entrada e saída de subunidades. Inicie a transferência pelo mapa.
              </p>}
              {x.enforceTransfer && (
                <p className="sd-tip">
                  Aprovação obrigatória para mover esta unidade.
                </p>
              )}
              {x.maxCents != null && (
                <div className="sd-tip">
                  Até {money(x.maxCents)}
                  {amount !== "" && (
                    <b>
                      {cents(amount) > x.maxCents
                        ? "Acima do limite"
                        : cents(amount) < 0
                          ? "Valor inválido"
                          : "Dentro do limite"}
                    </b>
                  )}
                </div>
              )}
              <p>{x.description}</p>
              <div className="sd-basis">
                {x.kind === "LINK" ? <Link2 /> : <ShieldCheck />}
                <span>
                  {x.kind === "LINK" && <>{label(ref(x.scopeId))} {relations[x.relation || "COOPERATION"].verb} </>}
                  {label(ref(x.refId))}
                  <small>{names(ref(x.refId))}</small>
                </span>
              </div>
              {(x.startsOn || x.endsOn) && (
                <p>
                  {valid(x, d) ? "Vigente" : "Fora da vigência"} ·{" "}
                  {x.startsOn || "Sem início"} → {x.endsOn || "Sem término"}
                </p>
              )}
              <div className="sd-bar">
                {valid(x, d) &&
                  x.kind === "AUTHORITY" && !x.enforceScenario && !x.subunitReview &&
                  !!ref(x.refId)?.people.length &&
                  (x.maxCents == null ||
                    !amount ||
                    (cents(amount) >= 0 && cents(amount) <= x.maxCents)) && (
                    <button
                      className="sd-text"
                      onClick={() =>
                        change({
                          scope: x.scopeId || undefined,
                          view: "propose",
                          move: x.enforceTransfer,
                          seed: x,
                        })
                      }
                    >
                      {x.enforceTransfer
                        ? "Propor transferência"
                        : "Usar em uma proposta"}{" "}
                      <ChevronRight />
                    </button>
                  )}
                {d.canManage && (
                  <button
                    className="sd-text"
                    aria-label={"Editar " + x.subject}
                    onClick={() =>
                      change({
                        view: x.kind === "LINK" ? "link" : "rule",
                        item: x.id,
                      })
                    }
                  >
                    <Pencil />
                    Editar
                  </button>
                )}
              </div>
              {x.history && x.history.length > 1 && (
                <details>
                  <summary>Versões anteriores</summary>
                  {x.history.slice(0, -1).map((h) => (
                    <p key={h.at}>
                      {new Date(h.at).toLocaleDateString("pt-BR")} · {h.subject}{" "}
                      · {h.refName || label(ref(h.refId))}{" "}
                      {h.people?.map((p) => p.name).join(", ")}
                    </p>
                  ))}
                </details>
              )}
            </section>
          ))
        : decisions.map((x) => {
            const mine = x.participants.filter((p) =>
              p.people.some((a) => a.id === d.memberId),
            );
            const pending =
              x.status === "OPEN" &&
              mine.some(
                (p) =>
                  p.mode !== "INFORM" &&
                  (!x.sequential || !required(p) || activeStage(x) === p) &&
                  !x.responses.some(
                    (r) =>
                      r.memberId === d.memberId &&
                      (r.answer === "COMMENT") === (p.mode === "CONSULT"),
                  ),
              );
            return (
              <button
                key={x.id}
                className="sd-row"
                onClick={() =>
                  change({
                    view: "detail",
                    item: x.id,
                    scope: x.scopeId || undefined,
                  })
                }
              >
                <span>
                  <small>
                    {x.holdReason ? "Em espera · " + holds[x.holdReason] : pending ? "Sua vez" : (x.scenarioReview && x.status === "READY" ? "Aprovações registradas" : status[x.status])} · Rodada {x.round}
                  </small>
                  {x.title}
                  <small>
                    {mine
                      .map((p) => modes[p.mode] + " · " + p.name)
                      .join(" / ") || "Você propôs"}
                  </small>
                </span>
                <ChevronRight />
              </button>
            );
          })}
      {!(rules ? rows : decisions).length && (
        <p className="sd-tip">
          {q
            ? "Nenhum resultado para esta busca."
            : !rules && onlyHeld ? "Nenhuma decisão em espera neste recorte." : rules
              ? "Ainda não há responsabilidades registradas aqui."
              : "Você ainda não participa de decisões neste contexto."}
        </p>
      )}
    </>
  );
}
function EditRule({
  d,
  page,
  send,
  home,
}: {
  d: Data;
  page: Start;
  send: Send;
  home: (rules: boolean) => Start;
}) {
  const rule = d.rules.find((r) => r.id === page.item);
  const link = page.view === "link";
  const scenario = !!(rule?.enforceScenario || page.scenario);
  const [scope, S] = useState(rule?.scopeId || page.scope || ""),
    [id, I] = useState(rule?.refId || ""),
    [del, D] = useState(false),
    [subject, T] = useState(rule?.subject || page.copy?.subject || (scenario ? "Aprovar cenários do organograma" : ""));
  const [relation, setRelation] = useState<keyof typeof relations>(
    rule?.relation || "COOPERATION",
  );
  const spec = relations[relation];
  const [from, F] = useState(rule?.startsOn || ""),
    [until, U] = useState(rule?.endsOn || "");
  const invalidDates = !!from && !!until && from > until;
  const current = d.refs.find((x) => x.id === id);
  const [protect, setProtect] = useState(!!rule?.enforceTransfer);
  const [area, setArea] = useState<Rule["subunitReview"]>(rule?.subunitReview);
  const fixed = !!area || protect || scenario;
  const otherArea = d.rules.find(x => x.scopeId === scope && x.subunitReview && x.id !== rule?.id);
  const isUnit = d.refs.some((x) => x.id === scope && x.kind === "UNIT");
  const otherPolicy = d.rules.find(
    (x) => x.enforceTransfer && x.scopeId === scope && x.id !== rule?.id,
  );
  const duplicate = d.rules.find(
    (x) =>
      x.id !== rule?.id &&
      (fixed || ((!until || !x.startsOn || x.startsOn <= until) &&
        (!from || !x.endsOn || x.endsOn >= from))) &&
      !link &&
      x.kind === "AUTHORITY" &&
      fold(x.subject.trim()).replace(/\s+/g, " ") === fold(subject.trim()).replace(/\s+/g, " ") &&
      (!x.scopeId || !scope || x.scopeId === scope),
  );
  const path = "/rules" + (rule ? "/" + rule.id : "");
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    void send(
      path,
      {
        kind: link ? "LINK" : "AUTHORITY",
        subject,
        description: fd.get("detail"),
        scopeId: scope || null,
        refId: id,
        ...(link ? { relation } : {}),
        enforceTransfer: protect,
        subunitReview: area,
        enforceScenario: scenario,
        maxCents: fd.get("max") ? cents(String(fd.get("max"))) : null,
        startsOn: fd.get("start") || null,
        endsOn: fd.get("end") || null,
        ...(rule ? { version: rule.version } : {}),
      },
      rule ? "PATCH" : "POST",
      () => home(true),
    );
  }
  return (
    <form onSubmit={submit}>
      {page.copy && <p className="sd-tip">Rascunho a partir de {d.refs.find(r=>r.id===page.copy?.scopeId)?.name}. Revise o texto e escolha quem decide nesta equipe.</p>}
      {link && (
        <>
          <label>
            Tipo de vínculo
            <select
              value={relation}
              onChange={(e) => {
                const value = e.target.value as keyof typeof relations;
                setRelation(value);
                if (value !== "COOPERATION") {
                  if (!d.refs.some((r) => r.id === scope && groupRef(r))) S("");
                  if (current && groupRef(current) !== (value !== "REPRESENTATION"))
                    I("");
                }
              }}
            >
              {Object.entries(relations).map(([k, x]) => (
                <option key={k} value={k}>
                  {x.name}
                </option>
              ))}
            </select>
          </label>
          <small>{spec.help}</small>
        </>
      )}
      <label>
        {link ? spec.question : "O que pode decidir?"}
        <input
          required
          maxLength={180}
          name="subject"
          value={subject}
          onChange={(e) => T(e.target.value)}
          placeholder={
            relation === "ACCOUNTABILITY" ? "Ex. Uso do fundo coletivo" : link
              ? "Ex. Distribuir pedidos"
              : "Ex. Conceder descontos de até 10%"
          }
        />
      </label>
      {scenario ? (
        <p className="sd-note">Vale para o organograma inteiro quando Governança está desativada. Cada cenário precisa de aprovação. Se uma unidade tiver uma regra própria de transferência, ela também será exigida.</p>
      ) : rule?.enforceTransfer || rule?.subunitReview ? (
        <div className="sd-note">
          <small>Unidade protegida</small>
          <b>{label(d.refs.find((x) => x.id === scope))}</b>
        </div>
      ) : (
        <Picker
          refs={
            link && relation !== "COOPERATION"
              ? d.refs.filter(groupRef)
              : d.refs
          }
          title={link ? "Origem" : "Onde se aplica"}
          value={scope}
          onPick={(v) => {
            S(v);
            if (link && v === id) I("");
            setProtect(false);
            setArea(undefined);
          }}
          optional={!link}
          help="A escolha delimita o assunto. Não inclui subequipes automaticamente."
        />
      )}
      <Picker
        refs={
          link && relation !== "COOPERATION"
            ? d.refs.filter((r) => groupRef(r) === (relation !== "REPRESENTATION"))
            : d.refs
        }
        title={link ? spec.target : "Quem decide"}
        value={id}
        onPick={I}
        exclude={link ? [scope] : []}
        help="Uma unidade representa seu titular. Um círculo reúne as pessoas nos papéis diretos. A responsabilidade acompanha a função se o ocupante mudar."
      />
      {current && (
        <div className="sd-tip">
          <b>
            {link && scope
              ? label(d.refs.find((r) => r.id === scope)) +
                " " +
                spec.verb +
                " "
              : ""}
            {current.name}
          </b>
          <p>
            {link ? "Pessoas de referência" : "Responsável hoje"} ·{" "}
            {names(current)}
          </p>
          {!link &&
            !fixed &&
            "Este registro orienta propostas. Não concede acesso nem cria aprovações obrigatórias."}
        </div>
      )}
      {!link &&
        isUnit && !area &&
        (otherPolicy ? (
          <p className="sd-note">
            A transferência desta unidade já é regida por “{otherPolicy.subject}
            ”.
          </p>
        ) : (
          <div className="sd-tip">
            <label className="sd-protect">
              <input
                type="checkbox"
                checked={protect}
                disabled={!!rule?.enforceTransfer}
                onChange={(e) => setProtect(e.target.checked)}
              />
              Exigir aprovação para mover esta unidade
            </label>
            <small>
              {protect
                ? "A mudança só será aplicada após aprovação de quem decide. Se a função ficar vaga, a unidade permanece onde está. Para liberar a edição direta, retire a regra."
                : "Ative para impedir a mudança da unidade superior pela ficha ou por cenários. As subunidades mantêm suas próprias regras."}
            </small>
          </div>
        ))}
      {!link && isUnit && !protect && !otherArea && (
        <label>Entrada e saída de subunidades
          <select value={area || ""} onChange={event => setArea(event.target.value as Rule["subunitReview"] || undefined)}>
            {!rule?.subunitReview && <option value="">Não exigir resposta desta área</option>}
            <option value="APPROVE">Exigir aprovação</option>
            <option value="CONSENT">Exigir consentimento</option>
          </select>
          <small>{area
            ? "Ao mover uma subunidade direta, cada área envolvida mantém sua regra. Todas as pessoas indicadas precisam responder. Para voltar à transferência livre, retire a regra."
            : "Vale para transferências entre áreas. Não altera a forma de decidir nas equipes abaixo."}</small>
        </label>
      )}
      {duplicate && (
        <p role="alert">
          “{duplicate.subject}” já vale {duplicate.scopeId ? "em " + label(d.refs.find(x => x.id === duplicate.scopeId)) : "em toda a organização"} nesse período.
          A regra indica {label(d.refs.find(x => x.id === duplicate.refId))}.
          Edite a regra existente ou escolha outro período ou área.
        </p>
      )}
      <label>
        Limites e orientações
        <textarea
          name="detail"
          maxLength={4000}
          defaultValue={rule?.description ?? page.copy?.description}
        />
      </label>
      {!link && !fixed && (
        <details open={rule?.maxCents != null}>
          <summary>Definir limite de valor</summary>
          <label>
            Até quanto pode decidir (R$)?
            <input
              type="number"
              step="0.01"
              name="max"
              min="0"
              max="9999999999.99"
              defaultValue={rule?.maxCents != null ? rule.maxCents / 100 : ""}
            />
          </label>
          <small>
            O limite inclui o valor indicado e vale para propostas iniciadas por
            esta autoridade.
          </small>
        </details>
      )}
      {!fixed && (
        <details open={!!(rule?.startsOn || rule?.endsOn)}>
          <summary>Definir período de validade</summary>
          <div className="sd-bar">
            <label>
              Início
              <input
                type="date"
                name="start"
                value={from}
                onChange={(e) => F(e.target.value)}
              />
            </label>
            <label>
              Fim
              <input
                type="date"
                name="end"
                aria-invalid={invalidDates}
                value={until}
                onChange={(e) => U(e.target.value)}
              />
            </label>
          </div>
        </details>
      )}
      <footer>
        {!fixed && invalidDates && (
          <small role="alert">O fim não pode ser anterior ao início.</small>
        )}
        {rule && (
          <button
            type="button"
            className="sd-danger"
            onClick={() =>
              del
                ? send(path, { version: rule.version }, "DELETE", () =>
                    home(true),
                  )
                : D(true)
            }
          >
            {del ? "Confirmar retirada" : "Retirar"}
          </button>
        )}
        <button
          disabled={
            !id ||
            !!duplicate ||
            !subject.trim() ||
            (!fixed && invalidDates) ||
            (link && (!scope || scope === id))
          }
          className="sd-main"
        >
          Salvar
        </button>
      </footer>
    </form>
  );
}
type SourcePage = { id: string; title: string };
function SourcePicker({
  c,
  selected,
  choose,
}: {
  c: FeatureContext;
  selected?: SourcePage;
  choose: (p?: SourcePage) => void;
}) {
  const [open, O] = useState(false),
    [query, Q] = useState("");
  const { data, error } = useResource<{ pages: SourcePage[] }>(
    c,
    open && !selected
      ? base + "/sources?query=" + encodeURIComponent(query.trim())
      : null,
  );
  return (
    <details
      open={open || !!selected}
      onToggle={(e) => O(e.currentTarget.open)}
    >
      <summary>
        {selected
          ? "Página de referência · " + selected.title
          : "Vincular uma página da Base"}
      </summary>
      <small>
        O vínculo não altera o acesso à página. Registre na proposta o que deve
        ser aprovado. A página pode mudar depois.
      </small>
      {selected ? (
        <button
          type="button"
          className="sd-text"
          onClick={() => {
            choose();
            Q("");
            O(true);
          }}
        >
          Retirar referência
        </button>
      ) : (
        <>
          <input
            type="search"
            aria-label="Buscar página compartilhada"
            maxLength={180}
            placeholder="Buscar pelo título"
            value={query}
            onChange={(e) => Q(e.target.value)}
          />
          <div className="sd-page-list">
            {error ? (
              <p role="alert">Não foi possível consultar a Base.</p>
            ) : !data ? (
              <small>Buscando páginas…</small>
            ) : !data.pages.length ? (
              <small>
                Nenhuma página compartilhada disponível para esta busca. Páginas
                pessoais ficam de fora.
              </small>
            ) : (
              data.pages.map((x) => (
                <button
                  className="sd-row"
                  type="button"
                  key={x.id}
                  onClick={() => choose(x)}
                >
                  <Link2 />
                  <span>{x.title}</span>
                </button>
              ))
            )}
          </div>
        </>
      )}
    </details>
  );
}
function DecisionSource({
  c,
  decisionId,
  close,
}: {
  c: FeatureContext;
  decisionId: string;
  close: () => void;
}) {
  const [tick, refresh] = useState(0);
  useEffect(() => {
    const update = () => refresh((n) => n + 1);
    window.addEventListener("focus", update);
    return () => window.removeEventListener("focus", update);
  }, []);
  const { data, error } = useResource<{ page: SourcePage | null; outdated?: boolean }>(
    c,
    base + "/decisions/" + decisionId + "/source",
    tick,
  );
  const source = data?.page;
  return (
    <div className="sd-note">
      <small>Página de referência</small>
      {data?.outdated && <p role="alert">A página mudou desde a rodada. Para continuar, quem fez a proposta deve revisar as duas etapas.</p>}
      {source ? (
        <button
          type="button"
          className="sd-text"
          onClick={() => {
            close();
            c.navigate("/knowledge/" + source.id);
          }}
        >
          <Link2 />
          {source.title}
        </button>
      ) : (
        <span>
          {error
            ? "Não foi possível conferir o acesso."
            : data
              ? "Página indisponível ou sem acesso."
              : "Conferindo acesso…"}
        </span>
      )}
    </div>
  );
}
function Propose({
  c,
  d,
  page,
  send,
}: {
  c: FeatureContext;
  d: Data;
  page: Start;
  send: Send;
}) {
  const [source, chooseSource] = useState<SourcePage>();
  const [preview, review] = useState<{ title: string; description: string }>();

  const [scope, S] = useState(page.scope || ""),
    [dest, D] = useState(page.dest || "");
  const by = (id?: string | null) => d.refs.find((r) => r.id === id);
  const parent = by(scope)?.parentId;
  const move = page.move;
  const policy = move
    ? d.rules.find((x) => x.enforceTransfer && x.scopeId === scope)
    : undefined;
  const seed = policy || page.seed;
  const boundary = (id?:string | null) =>
    id && move ? d.rules.find(x => x.subunitReview && x.scopeId === id) : undefined;
  const local = [boundary(parent), boundary(dest)].filter((x): x is Rule => !!x);
  const [accepted, accept] = useState("");
  const signature = JSON.stringify([scope, parent, dest, ...local.map(x => [x.id,x.version])]);
  const locked = new Map<string,Basis["mode"]>();
  if (policy) locked.set(policy.refId, "APPROVE");
  let incompatible = false;
  for (const rule of local) {
    if (locked.has(rule.refId) && locked.get(rule.refId) !== rule.subunitReview) incompatible = true;
    locked.set(rule.refId, rule.subunitReview!);
  }
  function defaults(to:string):Basis[] {
    if (seed) return [{refId: seed.refId, mode:"APPROVE"}];
    if (!move || boundary(parent) || boundary(to)) return [];
    return [parent,to].filter((id):id is string => !!id && !!by(id)?.people.length)
      .map(refId => ({refId,mode:"APPROVE"}));
  }
  const [extra, P] = useState(() => defaults(dest));
  const parts:Basis[] = [...Array.from(locked, ([refId,mode]) => ({refId,mode})),
    ...extra.filter(part => !locked.has(part.refId))];
  const audience = Array.from(
    new Map<string, string>(
      parts.flatMap(
        (p) =>
          by(p.refId)?.people.map((m) => [m.id, m.name] as [string, string]) ||
          [],
      ),
    ).values(),
  );
  const [ordered, setOrdered] = useState(false);
  const stages = parts.filter(required);
  const sequential = ordered && stages.length > 1;
  const [track, setTrack] = useState(false);
  const canTrack = sequential && source && !seed && !move && parts.length===2 && parts.every(p => p.mode==="APPROVE");
  const follow = track && canTrack;
  const vacant = parts.some((x) => !by(x.refId)?.people.length);
  const ids = new Set(
    parts
      .filter(required)
      .flatMap((x) => by(x.refId)?.people.map((p) => p.id) || []),
  );
  const shared = sequential && stages.reduce((n,stage) => n + (by(stage.refId)?.people.length ?? 0),0) !== ids.size;
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    if (page.suggestion && !preview) {
      const title = String(fd.get("title") || "").trim();
      const description = String(fd.get("description") || "").trim();
      if (!title || !description) return;
      review({ title, description });
      e.currentTarget.closest("dialog")?.scrollTo(0, 0);
      return;
    }
    void send(
      "/decisions",
      {
        scopeId: scope || null,
        destinationId: dest || null,
        ...(sequential ? {sequential} : {}),
        ...(follow ? {followUp:{task:fd.get("task"),amountCents:cents(String(fd.get("total")))}} : {}),
        ...(local.length ? {areaRules:local.map(({id,version}) => ({id,version}))} : {}),
        ...(source ? { pageId: source.id } : {}),
        title: move
          ? (label(by(scope)) + " → " + label(by(dest))).slice(0, 180)
          : fd.get("title"),
        description: fd.get("description"),
        ...(seed
          ? {
              basis: {
                id: seed.id,
                version: seed.version,
                amountCents: fd.get("amount")
                  ? cents(String(fd.get("amount")))
                  : null,
              },
            }
          : {}),
        participants: parts.map((p) => ({
          ...p,
          expectedMemberIds: by(p.refId)?.people.map((x) => x.id) ?? [],
        })),
      },
      "POST",
      (item) => ({ item, view: "detail", scope }),
    );
  }
  return (
    <form onSubmit={submit}>
      {preview && (
        <section className="sd-block">
          <h3>Confira o que será enviado</h3>
          <div className="sd-note">
            <b>{preview.title}</b>
            <p>{preview.description}</p>
          </div>
          <small>Quem vai receber</small>
          <b>{audience.join(", ")}</b>
          <p>
            Seu nome aparece como autor da sugestão. A página pessoal continua
            privada. Nenhum link ou trecho dela será anexado.
          </p>
          <footer>
            <button type="button" onClick={() => review(undefined)}>
              Voltar e editar
            </button>
            <button
              className="sd-main"
              type="submit"
              disabled={!ids.size || vacant}
            >
              Enviar sugestão
            </button>
          </footer>
        </section>
      )}
      <div className="sd-fields" hidden={!!preview}>
        {page.suggestion && (
          <p className="sd-tip">
            Escreva apenas o que deseja compartilhar. O título, o texto e o link
            da sua página ficam com você. Quem receber verá seu nome.
          </p>
        )}
        {move ? (
          <>
            <div className="sd-tip">
              <small>Unidade superior atual</small>
              <b>{parent ? label(by(parent)) : "Topo da estrutura"}</b>
            </div>
            <Picker
              title="Mover para"
              value={dest}
              refs={d.refs.filter(
                (r) => r.kind === "UNIT" && r.id !== parent && r.id !== scope,
              )}
              onPick={(v) => {
                D(v);
                accept("");
                const old = new Set(defaults(dest).map(p => p.refId));
                P([...defaults(v), ...extra.filter(p => !old.has(p.refId) && p.refId !== v && p.refId !== parent)]);
              }}
              help="Escolha a nova unidade superior. O mapa só muda quando a proposta aprovada for aplicada."
            />
            {dest && !!local.length && (
              <section className="sd-block" aria-label="Regras das áreas">
                <h3>Quem precisa responder?</h3>
                {local.map(rule => <div className="sd-tip" key={rule.id}>
                  <small>{rule.scopeId === parent ? "Saída" : "Entrada"} · {label(by(rule.scopeId))}</small>
                  <strong>{rule.subunitReview === "CONSENT" ? "Consentimento" : "Aprovação"} · {label(by(rule.refId))}</strong>
                  <p>{names(by(rule.refId))}</p>
                  <small>{rule.subject}</small>
                </div>)}
                {incompatible ? <p role="alert">A mesma função recebeu exigências diferentes. Revise as regras das áreas antes de mover a unidade.</p> :
                 <label className="sd-protect">
                   <input type="checkbox" checked={accepted === signature}
                     onChange={e => accept(e.target.checked ? signature : "")}/>
                   Aplicar as regras indicadas nesta transferência
                 </label>}
                <small>As regras internas de cada equipe continuam iguais.</small>
              </section>
            )}
            {dest && (
              <div className="sd-tip">
                <b>
                  {label(by(scope))} → {label(by(dest))}
                </b>
                <p>
                  Acompanham a mudança ·{" "}
                  {
                    d.refs.filter(
                      (x) => x.parentId === scope && x.kind === "POSITION",
                    ).length
                  }{" "}
                  posições e{" "}
                  {
                    d.refs.filter(
                      (x) => x.parentId === scope && x.kind === "UNIT",
                    ).length
                  }{" "}
                  unidades diretas.
                </p>
                {!boundary(dest) && !by(dest)?.people.length &&
                  "A unidade de destino está sem titular. Confira os participantes."}
              </div>
            )}
          </>
        ) : (
          <>
            <label>
              {page.suggestion
                ? "O que você sugere?"
                : "O que precisa ser decidido?"}
              <input
                required
                name="title"
                maxLength={180}
                defaultValue={page.seed?.subject}
              />
            </label>
            <Picker
              title="Equipe ou função"
              refs={d.refs}
              value={scope}
              onPick={S}
              optional
              help="Indica a que parte da organização a decisão se refere."
            />
          </>
        )}
        {page.seed?.maxCents != null && (
          <label>
            Valor da proposta (R$)
            <input
              type="number"
              name="amount"
              min="0"
              step="0.01"
              max={page.seed.maxCents / 100}
              required
            />
            <small>
              Limite de {money(page.seed.maxCents)} · {page.seed.subject}
            </small>
          </label>
        )}
        <label>
          {page.suggestion
            ? "Explique a mudança que você propõe"
            : "Contexto da proposta"}
          <textarea
            required={page.suggestion}
            name="description"
            maxLength={4000}
            defaultValue={page.seed?.description}
            placeholder="O que muda e por quê?"
          />
        </label>
        {!page.suggestion && (
          <SourcePicker c={c} selected={source} choose={chooseSource} />
        )}
        <section className="sd-block">
          <div className="sd-bar">
            <h3>Quem participa?</h3>
            <HelpTip topic="formas de participação">
              Aprovar e consentir exigem resposta explícita de cada pessoa. Uma
              objeção interrompe a rodada. Parecer é opcional. Informados
              acompanham sem votar.
            </HelpTip>
          </div>
          {policy && (
            <div className="sd-tip">
              <strong>Aprovação obrigatória</strong>
              <p>
                {policy.subject} · {label(by(policy.refId))}
              </p>
              <small>
                Esta regra acompanha a unidade. Você pode incluir mais pessoas
                na decisão.
              </small>
            </div>
          )}
          {parts.map((p) => (
            <div className="sd-member" key={p.refId}>
              <span>
                {label(by(p.refId))}
                <small>{names(by(p.refId))}</small>
              </span>
              <select
                disabled={locked.has(p.refId)}
                aria-label={"Participação de " + label(by(p.refId))}
                value={p.mode}
                onChange={(e) =>
                  P(
                    extra.map((x) =>
                      x === p
                        ? { ...x, mode: e.target.value as Basis["mode"] }
                        : x,
                    ),
                  )
                }
              >
                {Object.entries(modes).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={locked.has(p.refId)}
                aria-label={"Retirar " + label(by(p.refId))}
                onClick={() => P(extra.filter((x) => x !== p))}
              >
                <X />
              </button>
            </div>
          ))}
          <Picker
            title="Adicionar participante"
            refs={d.refs}
            value=""
            exclude={parts.map((x) => x.refId)}
            onPick={(refId) => P([...extra, { refId, mode: "APPROVE" }])}
            help="Escolha funções. A mesma pessoa confirma uma única vez por rodada, mesmo que ocupe vários papéis."
          />
        </section>
        {stages.length > 1 && <section className="sd-block">
          <label className="sd-check">
            <input type="checkbox" checked={ordered} onChange={e => setOrdered(e.target.checked)} />
            Decidir em sequência
          </label>
          {sequential ? <>
            <ol>{stages.map(stage => <li key={stage.refId}>{label(by(stage.refId))}</li>)}</ol>
            <small>Cada grupo só decide depois que todos do anterior concordarem. Uma objeção interrompe a rodada.</small>
            {shared && <p role="alert">Há alguém em mais de uma etapa. Escolha funções com pessoas diferentes ou desative a sequência.</p>}
          </> : <small>Por enquanto, todos podem responder ao mesmo tempo.</small>}
        </section>}
        {canTrack && <section className="sd-block">
          <label className="sd-check"><input type="checkbox" checked={track} onChange={e=>setTrack(e.target.checked)} />Separar documento e valor</label>
          <small>A primeira etapa valida a página. A segunda aprova o valor com base nela. Alterar apenas o valor preserva a análise da página.</small>
          {follow && <>
            <label>Valor (R$)<input name="total" type="number" required min="0.01" step="0.01" /></label>
            <label>Providência após aprovação<input name="task" required maxLength={180} placeholder="Ex. registrar o pedido de compra" /></label>
            <small>Você poderá registrar a conclusão aqui. O OrgMap não executa pagamentos nem concede acesso à página.</small>
          </>}
        </section>}
        <div className="sd-tip">
          {vacant
            ? "Preencha a vaga ou retire a função sem ocupante."
            : !ids.size
              ? "Escolha quem aprova ou consente para enviar."
              : Array.from(ids).length +
                " " +
                (ids.size === 1
                  ? "confirmação necessária"
                  : "confirmações necessárias") +
                ". Pareceres são opcionais."}
        </div>
        <footer>
          <button
            className="sd-main"
            disabled={
              !ids.size ||
              vacant ||
              shared || (move && !dest) || incompatible ||
              (!!local.length && accepted !== signature) ||
              (!!policy &&
                !parts.some(
                  (x) => x.refId === policy.refId && x.mode === "APPROVE",
                ))
            }
          >
            {page.suggestion ? "Revisar sugestão" : "Enviar proposta"}
          </button>
        </footer>
      </div>
    </form>
  );
}
function Respond({
  c,
  d,
  item: x,
  send,
  close,
}: {
  c: FeatureContext;
  d: Data;
  item: Decision;
  send: Send;
  close: () => void;
}) {
  const [note, N] = useState(""),
    [desc, T] = useState(x.description),
    [cancel, C] = useState(false);
  const author = x.authorId === d.memberId;
  const [editing, edit] = useState(false);
  const [total, setTotal] = useState(String((x.followUp?.amountCents ?? 0)/100));
  const view = (id: string) =>
    c.members.find((m) => m.id === id)?.displayName || "Participante anterior";
  const fresh = (id: string) => d.refs.find((r) => r.id === id);
  const currentParent = x.scopeId ? (fresh(x.scopeId)?.parentId ?? null) : null;
  const parentChanged =
    !!x.destinationId && x.status === "CHANGED" && currentParent !== x.sourceId;
  const origin = (id: string | null) =>
    id ? fresh(id)?.name || "Unidade indisponível" : "Topo da estrutura";
  const alreadyMoved = !!x.destinationId && currentParent === x.destinationId;
  const [confirmed, confirmSource] = useState<{ from: string | null } | null>(
    null,
  );
  const mine = x.participants.filter((p) =>
    p.people.some((o) => o.id === d.memberId),
  );
  const missing = x.participants.filter((p) => !fresh(p.refId)?.people.length);
  const authorityHold = x.holdReason && x.holdReason !== "VACANT" && x.holdReason !== "STRUCTURE"
    ? x.holdReason : null;
  const open = x.status === "OPEN" && !x.holdReason && !editing,
    locked =
      !authorityHold && !x.scenarioReview && !alreadyMoved &&
      !missing.length &&
      (x.status === "CHANGED" || x.status === "BLOCKED" || editing);
  const done = x.status === "APPROVED" || x.status === "CANCELLED";
  const stage = x.sequential ? activeStage(x) : undefined;
  const waiting = stage && !mine.includes(stage) && mine.some(required) &&
    !x.responses.some(r => r.memberId === d.memberId && r.answer === "AGREE");
  const pending =
    !waiting && mine.some(required) &&
    !x.responses.some(
      (r) => r.memberId === d.memberId && r.answer !== "COMMENT",
    );
  const consult =
    mine.some((p) => p.mode === "CONSULT") &&
    !x.responses.some(
      (r) => r.memberId === d.memberId && r.answer === "COMMENT",
    );
  const action = (a: string) =>
    send(
      "/decisions/" + x.id + "/actions",
      {
        version: x.version,
        action: a,
        note,
        ...(a === "REVISE"
          ? {
              description: desc,
              ...(x.followUp ? {amountCents:cents(total)} : {}),
              ...(x.destinationId ? { expectedSourceId: currentParent } : {}),
            }
          : {}),
      },
      "POST",
      () => {
        edit(false);
        if (a === "APPLY" && x.destinationId) {
          close();
          c.navigate("/organograma?item=" + x.scopeId);
          c.refresh();
        }
        return { view: "detail", item: x.id, scope: x.scopeId || undefined };
      },
    );
  return (
    <>
      <div className="sd-tip">
        <small>
          Rodada {x.round} · {x.holdReason ? "Em espera" : (x.scenarioReview && x.status === "READY" ? "Aprovações registradas" : status[x.status])}
        </small>
        <h3>{x.title}</h3>
        {x.basis && (
          <small>
            Autoridade · {x.ruleSubject} · versão {x.basis.version}{" "}
            {x.basis.amountCents != null ? money(x.basis.amountCents) : ""}
          </small>
        )}
        <p>{x.description}</p>
        <small>Proposta de {view(x.authorId)}</small>
      </div>
      {x.scenarioReview && <div className="sd-note">
        <p>{x.status === "APPROVED" ? "Cenário aplicado ao organograma."
          : x.status === "CANCELLED" ? "A proposta foi cancelada e o mapa não foi alterado."
          : x.status === "BLOCKED" || x.status === "CHANGED"
          ? "Prepare outra versão no organograma. A discussão desta versão será preservada."
          : "A aprovação não altera o mapa. Quem propôs precisa aplicar o cenário no organograma."}</p>
        <button className="sd-text" onClick={() => {
          close();
          c.navigate("/organograma?view=history&scenario=" + x.scenarioReview!.id);
        }}>Ver cenário no organograma</button>
      </div>}
      {x.hasSource && <DecisionSource c={c} decisionId={x.id} close={close} />}
      {x.followUp && <section className="sd-block">
        <h3>{x.status==="APPROVED" ? "Providência concluída" : "Providência após aprovação"}</h3>
        <strong>{x.followUp.task} · {money(x.followUp.amountCents)}</strong>
        <small>1. Conferir a página · 2. Aprovar o valor. A conclusão é registrada por quem fez a proposta.</small>
        {author && !done && !x.holdReason && (x.status==="OPEN" || x.status==="READY") &&
          <button className="sd-text" onClick={()=>edit(!editing)}>{editing ? "Voltar à proposta" : "Revisar documento ou valor"}</button>}
        {author && locked && <>
          <label>Valor revisado (R$)<input type="number" value={total} min="0.01" step="0.01" onChange={e=>setTotal(e.target.value)} /></label>
          <small>Se apenas o valor mudou, mantemos a aprovação do documento. Mudar a página ou a proposta reinicia as duas etapas.</small>
        </>}
      </section>}
      {parentChanged && (
        <div className="sd-note">
          <b>Esta unidade mudou de lugar</b>
          <small>Na proposta · {x.sourceName || origin(x.sourceId)}</small>
          <small>Agora · {origin(currentParent)}</small>
          <small>Destino proposto · {origin(x.destinationId)}</small>
          {alreadyMoved ? (
            <p>
              O destino já é o atual. Cancele esta proposta para encerrar a
              pendência.
            </p>
          ) : (
            author && (
              <label className="sd-protect">
                <input
                  type="checkbox"
                  checked={confirmed?.from === currentParent}
                  onChange={(e) =>
                    confirmSource(
                      e.target.checked ? { from: currentParent } : null,
                    )
                  }
                />
                Usar a origem atual e pedir novas confirmações
              </label>
            )
          )}
        </div>
      )}
      {authorityHold && (
        <div role="alert" className="sd-note">
          <strong>{holds[authorityHold]}</strong>
          <p>Esta proposta mantém o histórico, mas não aceita novas respostas.
            {author ? " Confira a regra vigente antes de cancelar e criar outra proposta. As aprovações não serão transferidas." :
              " A pessoa que iniciou a proposta precisa revisar a regra."}</p>
        </div>
      )}
      {!authorityHold && x.status === "CHANGED" && !alreadyMoved && !!missing.length && (
        <div role="alert">
          <strong>Decisão em espera</strong>
          <p>
            Sem responsável disponível em{" "}
            {missing.map((p) => p.name).join(", ")}. Confira a atribuição na
            estrutura. Quando houver um responsável, reabra a proposta para
            pedir novas confirmações.
          </p>
        </div>
      )}
      {!authorityHold && !x.scenarioReview && x.status === "CHANGED" && !alreadyMoved && !missing.length && (
        <p role="alert">
          A estrutura mudou. Confira quem ocupa cada função agora. A nova rodada
          pedirá todas as confirmações novamente.
        </p>
      )}
      {x.responses
        .filter((r) => r.note)
        .map((r) => (
          <div key={r.memberId + r.answer} className="sd-note">
            <small>
              {view(r.memberId)} · {verbs[r.answer]}
            </small>
            {r.note}
          </div>
        ))}
      <section className="sd-block">
        <h3>{x.sequential ? "Ordem das decisões" : "Participação nesta rodada"}</h3>
        {open && stage && <p className="sd-tip">Agora é a vez de {stage.name}. {waiting ? "Você poderá decidir quando as etapas anteriores terminarem." : "Só depois da última etapa a decisão será concluída."}</p>}
        {x.participants.map((p) => (
          <div className="sd-basis" key={p.refId}>
            <span>
              {x.sequential && required(p) ? (x.participants.filter(required).indexOf(p)+1)+". " : ""}{p.name}
              <small>
                {modes[p.mode]} · {p.people.map((v) => v.name).join(", ")}
              </small>
              {x.status === "CHANGED" && (
                <small>Agora · {names(fresh(p.refId))}</small>
              )}
            </span>
            {p.people.every((o) =>
              x.responses.some(
                (r) =>
                  r.memberId === o.id &&
                  r.answer === (required(p) ? "AGREE" : "COMMENT"),
              ),
            ) && <Check aria-label="Respondido" />}
          </div>
        ))}
      </section>
      {open && mine.length > 0 && (
        <p>
          Você participa por {mine.map((p) => p.name).join(", ")}.{" "}
          {pending
            ? "Sua confirmação é necessária."
            : consult
              ? "Seu parecer é opcional."
              : "Você pode acompanhar esta rodada."}
        </p>
      )}
      {author && locked && (
        <label>
          Proposta revisada
          <textarea
            value={desc}
            maxLength={4000}
            onChange={(e) => T(e.target.value)}
          />
        </label>
      )}
      {((open && (pending || consult)) || (author && locked)) && (
        <label>
          {locked
            ? "Como a revisão resolve o problema?"
            : "Justificativa ou parecer"}
          <textarea
            value={note}
            maxLength={2000}
            onChange={(e) => N(e.target.value)}
            placeholder={
              locked
                ? "Explique o que mudou"
                : "Obrigatório para objeções e pareceres"
            }
          />
        </label>
      )}
      <details>
        <summary>Histórico da decisão</summary>
        {x.events.map((ev, i) => (
          <div className="sd-note" key={i}>
            <small>
              {new Date(ev.at).toLocaleString("pt-BR")} · Rodada {ev.round}
            </small>
            <b>
              {ev.actorName || view(ev.actorId)} ·{" "}
              {verbs[ev.action] || ev.action}
            </b>
            {ev.amountCents && <small>{money(ev.amountCents)} · {ev.carried ? "Análise da página mantida" : "Revisar as duas etapas"}</small>}
            {ev.sourceName && <small>Origem · {ev.sourceName}</small>}
            <p>{ev.note || ev.description}</p>
            {ev.participants?.map((p) => (
              <small key={p.refId}>
                {p.name} · {p.people.map((a) => a.name).join(", ")}
              </small>
            ))}
          </div>
        ))}
      </details>
      {author && !done && (
        <button
          className="sd-danger"
          onClick={() => (cancel ? action("CANCEL") : C(true))}
        >
          {cancel ? "Confirmar cancelamento" : "Cancelar proposta"}
        </button>
      )}
      {!done && (
        <footer>
          {open && consult && (
            <button
              className="sd-text"
              disabled={!note.trim()}
              onClick={() => action("COMMENT")}
            >
              Enviar parecer
            </button>
          )}
          {open && pending && (
            <>
              <button
                className="sd-danger"
                disabled={!note.trim()}
                onClick={() => action("OBJECT")}
              >
                Apresentar objeção
              </button>
              <button className="sd-main" onClick={() => action("AGREE")}>
                {mine.some((p) => p.mode === "CONSENT")
                  ? "Sem objeção"
                  : "Aprovar"}
              </button>
            </>
          )}
          {author && locked && (
            <button
              className="sd-main"
              disabled={
                !note.trim() || (x.followUp && !(cents(total)>0)) ||
                (parentChanged && confirmed?.from !== currentParent)
              }
              onClick={() => action("REVISE")}
            >
              Enviar nova rodada
            </button>
          )}
          {author && !editing && !x.holdReason && !x.scenarioReview && x.status === "READY" && (
            <button className="sd-main" onClick={() => action("APPLY")}>
              {x.followUp ? "Registrar conclusão" : "Aplicar transferência"}
            </button>
          )}
        </footer>
      )}
    </>
  );
}

type CapacityWeek = {
  version: number;
  total: number;
  review?: "CONTESTED" | "RECHECK" | "CONFIRMED";
  owner?: string;
  entries: { name: string; groupId: string; percent: number }[];
  history: {
    action: string;
    at: string;
    by: string;
    note: string;
    total: number;
    group?: string;
    percent?: number;
  }[];
};
function monday(value = new Date()) {
  value.setDate(value.getDate() - ((value.getDay() + 6) % 7));
  return [
    value.getFullYear(),
    String(value.getMonth() + 1).padStart(2, "0"),
    String(value.getDate()).padStart(2, "0"),
  ].join("-");
}
const capacityLabels: Record<string, string> = {
  ASSIGN: "Distribuição atualizada",
  SUGGEST: "Sugestão sem alteração do plano",
  CONTEST: "Sinal contestado",
  CONFIRMED: "Melhora confirmada",
  REOPEN: "Problema ainda presente",
};
function Capacity({ c, d }: { c: FeatureContext; d: Data }) {
  const [memberId, person] = useState(d.memberId),
    [week, setWeek] = useState(monday),
    [tick, reload] = useState(0);
  const [groupId, group] = useState(""),
    [message, notify] = useState(""),
    [busy, wait] = useState(false);
  const people = new Map(
    d.refs.flatMap((r) => r.people.map((m) => [m.id, m.name] as const)),
  );
  const self = memberId === d.memberId;
  const visible = self || d.canManage;
  const path = base + "/capacity";
  const { data: plan, error } = useResource<CapacityWeek>(
    c,
    visible ? path + "?memberId=" + memberId + "&week=" + week : null,
    tick,
  );
  const previous = plan?.entries.find((x) => x.groupId === groupId);
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const action = (e.nativeEvent as SubmitEvent).submitter?.getAttribute(
      "value",
    );
    if (busy || !action) return;
    wait(true);
    notify("");
    try {
      await c.api(resourcePath(c, path), {
        method: "POST",
        body: {
          memberId,
          week,
          version: plan?.version ?? 0,
          action,
          note: form.get("note") || "",
          ...(form.has("percent")
            ? { percent: Number(form.get("percent")), groupId }
            : {}),
          ...(action === "CHECK"
            ? { resolved: form.get("result") === "yes" }
            : {}),
        },
      });
      notify(
        action === "SUGGEST"
          ? "Sugestão enviada. A distribuição não mudou."
          : "Registro salvo.",
      );
      reload((i) => i + 1);
    } catch (err) {
      notify(errorMessage(err));
      reload((i) => i + 1);
    } finally {
      wait(false);
    }
  }
  return (
    <fieldset disabled={busy} className="sd-week">
      <p>
        Compare a dedicação prevista em cada equipe. Escolha um dia para ver a
        semana que começa na segunda-feira.
      </p>
      <div className="sd-week-fields">
        <label>
          Pessoa
          <select
            value={memberId}
            onChange={(e) => {
              person(e.target.value);
              group("");
              notify("");
            }}
          >
            <option value={d.memberId}>Eu</option>
            {[...people.entries()]
              .filter(([id]) => id !== d.memberId)
              .sort((a, b) => a[1].localeCompare(b[1]))
              .map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
          </select>
        </label>
        <label>
          Semana de
          <input
            type="date"
            value={week}
            onChange={(e) => {
              if (e.target.value) {
                setWeek(monday(new Date(e.target.value + "T12:00:00")));
                notify("");
                group("");
              }
            }}
          />
        </label>
      </div>
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      {plan && (
        <section className="sd-block">
          <div className="sd-bar">
            <h3>Dedicação prevista</h3>
            <strong>{plan.total}%</strong>
          </div>
          {plan.entries.map((x) => (
            <div key={x.groupId} className="sd-bar">
              <span>{x.name}</span>
              <b>{x.percent}%</b>
            </div>
          ))}
          {!plan.entries.length && (
            <small>Nenhuma distribuição registrada nesta semana.</small>
          )}
          {plan.total > 100 && (
            <p className="sd-tip">
              A soma supera a semana em {plan.total - 100} pontos percentuais.
              Confira se as atividades se sobrepõem.
            </p>
          )}
          {plan.review && (
            <p className="sd-tip">
              {plan.review === "CONTESTED"
                ? "Aguardando revisão de quem administra."
                : plan.review === "RECHECK"
                  ? "Ajuste feito por " +
                    plan.owner +
                    ". Falta a pessoa confirmar se a carga melhorou."
                  : "A pessoa confirmou que a carga melhorou."}
            </p>
          )}
        </section>
      )}
      {!visible && (
        <small>
          Você pode sugerir uma distribuição. Só a própria pessoa e quem
          administra a organização consultam o plano.
        </small>
      )}
      {self &&
        plan &&
        ((plan.total > 100 && !plan.review) ||
          plan.review === "RECHECK" ||
          (plan.total > 100 && plan.review === "CONFIRMED")) && (
          <form onSubmit={save} key={"check" + plan.version}>
            {plan.review === "RECHECK" && (
              <label>
                Depois do ajuste, como ficou sua carga?
                <select required name="result" defaultValue="">
                  <option value="">Escolha uma resposta</option>
                  <option value="no">O problema continua</option>
                  <option value="yes">A carga melhorou</option>
                </select>
              </label>
            )}
            <label>
              O que aconteceu na prática?
              <textarea
                name="note"
                required
                maxLength={600}
                placeholder="Explique o que precisa ser revisto ou o que melhorou."
              />
            </label>
            <button
              className="sd-main"
              value={plan.review === "RECHECK" ? "CHECK" : "CONTEST"}
            >
              {plan.review === "RECHECK"
                ? "Registrar retorno"
                : "Contestar sinal"}
            </button>
          </form>
        )}
      {(!visible || plan) && (
        <form onSubmit={save} key={memberId + week + tick}>
          <h3>{d.canManage ? "Distribuir a semana" : "Sugerir dedicação"}</h3>
          <Picker
            title="Equipe"
            value={groupId}
            onPick={group}
            refs={d.refs.filter(groupRef)}
            help="Selecione uma unidade ou um círculo. Cada equipe conta uma vez por semana."
          />
          <label>
            Dedicação (%)
            <input
              type="number"
              key={groupId}
              name="percent"
              min="0"
              max="100"
              defaultValue={previous?.percent}
              required
            />
          </label>
          {d.canManage && previous && (
            <small>
              O valor substitui o anterior. Use zero para retirar a equipe da
              semana.
            </small>
          )}
          <button
            className="sd-main"
            disabled={!groupId}
            value={d.canManage ? "ASSIGN" : "SUGGEST"}
          >
            {d.canManage ? "Salvar distribuição" : "Enviar sugestão"}
          </button>
        </form>
      )}
      {!!plan?.history.length && (
        <details>
          <summary>Histórico da semana</summary>
          {[...plan.history].reverse().map((event) => (
            <div key={event.at} className="sd-note">
              <small>
                {event.by} · {new Date(event.at).toLocaleString("pt-BR")}
              </small>
              <b>{capacityLabels[event.action]}</b>
              {event.group && (
                <span>
                  {event.group} · {event.percent}%
                </span>
              )}
              {event.note && <p>{event.note}</p>}
            </div>
          ))}
        </details>
      )}
    </fieldset>
  );
}

type Reading = {
  line: string;
  scopeId: string;
  refId: string;
  relation: string;
  subject: string;
};
function ReadLinks({ d, send }: { d: Data; send: Send }) {
  const teams = d.refs.filter(groupRef);
  const [text, write] = useState(""),
    [rows, review] = useState<Reading[]>([]);
  const team = (id: string) => teams.find((x) => x.id === id);
  const match = (name: string) => {
    const hits = teams.filter((t) => fold(t.name.trim()) === fold(name.trim()));
    return hits.length === 1 ? hits[0].id : "";
  };
  function parse(line: string): Reading {
    const [phrase, ...topic] = line.split(":");
    const words = phrase.trim().split(/\s+(coopera com|depende de)\s+/i);
    const exact = words.length === 3;
    return {
      line,
      scopeId: exact ? match(words[0]) : "",
      refId: exact ? match(words[2]) : "",
      relation: exact
        ? words[1].toLowerCase() === "coopera com"
          ? "COOPERATION"
          : "DEPENDENCY"
        : "",
      subject: topic.join(":").trim(),
    };
  }
  const lines = text
    .split("\n")
    .map((x) => x.trim())
    .filter(Boolean);
  const complete = (x: Reading) =>
    !!(
      team(x.scopeId) &&
      team(x.refId) &&
      x.scopeId !== x.refId &&
      x.relation &&
      x.subject.trim() &&
      x.subject.length <= 180
    );
  const pending = rows.filter((x) => !complete(x)).length;
  const repeated =
    new Set(
      rows.map((x) =>
        JSON.stringify([
          x.scopeId,
          x.refId,
          x.relation,
          fold(x.subject.trim()),
        ]),
      ),
    ).size !== rows.length;
  function field(x: Reading, k: keyof Reading, value: string) {
    review(rows.map((item) => (item === x ? { ...x, [k]: value } : item)));
  }
  return !rows.length ? (
    <section className="sd-block">
      <p>
        Use os nomes das equipes que já estão no mapa. Escreva uma relação por
        linha e indique o assunto depois dos dois-pontos.
      </p>
      <small>
        Use “coopera com” ou “depende de”. Se faltar algo você poderá completar
        na revisão. O texto é interpretado neste navegador.
      </small>
      <label>
        Relações entre equipes
        <textarea
          rows={6}
          maxLength={12000}
          value={text}
          onChange={(e) => write(e.target.value)}
          placeholder="Equipe A coopera com Equipe B: plantões"
        />
      </label>
      <button
        className="sd-main"
        disabled={!lines.length || lines.length > 30}
        onClick={() => review(lines.map(parse))}
      >
        Revisar relações
      </button>
      {lines.length > 30 && (
        <p role="alert">Revise até 30 linhas de cada vez.</p>
      )}
    </section>
  ) : (
    <>
      <p>
        {pending
          ? pending +
            " de " +
            rows.length +
            " com dados a conferir. Complete os campos antes de publicar."
          : "Confira as equipes e os assuntos. Os vínculos iguais já publicados serão mantidos."}
      </p>
      {rows.map((row, i) => (
        <details key={i} open={!complete(row) || undefined}>
          <summary>
            {i + 1}. {complete(row) ? row.subject : "Conferir esta linha"}
          </summary>
          <p>{row.line}</p>
          <div className="sd-block">
            <Picker
              title={"Origem da linha " + (i + 1)}
              value={row.scopeId}
              refs={teams}
              onPick={(id) => field(row, "scopeId", id)}
              help="Selecione quem coopera ou precisa da entrega."
            />
            <label>
              Relação
              <select
                value={row.relation}
                onChange={(e) => field(row, "relation", e.target.value)}
              >
                <option value="">Qual é o vínculo?</option>
                <option value="COOPERATION">Coopera com</option>
                <option value="DEPENDENCY">Depende de</option>
              </select>
            </label>
            <Picker
              title={"Destino da linha " + (i + 1)}
              value={row.refId}
              refs={teams}
              onPick={(id) => field(row, "refId", id)}
              help="Escolha a outra equipe. Se houver homônimos, confira o contexto no mapa."
            />
            <label>
              Assunto
              <input
                maxLength={180}
                value={row.subject}
                onChange={(e) => field(row, "subject", e.target.value)}
              />
            </label>
            {row.refId && row.scopeId === row.refId && (
              <p role="alert">Escolha equipes diferentes.</p>
            )}
          </div>
        </details>
      ))}
      {rows.filter(complete).map((x, i) => (
        <p className="sd-tip" key={i}>
          {team(x.scopeId)?.name}{" "}
          {x.relation === "COOPERATION" ? "coopera com" : "depende de"}{" "}
          {team(x.refId)?.name} · {x.subject}
        </p>
      ))}
      {repeated && !pending && (
        <p role="alert">
          Há duas linhas iguais. Diferencie os assuntos ou retire a repetição.
        </p>
      )}
      <footer>
        <button className="sd-text" onClick={() => review([])}>
          Voltar ao texto
        </button>
        <button
          className="sd-main"
          disabled={!!pending || repeated}
          onClick={() =>
            void send(
              "/links/batch",
              {
                rows: rows.map(({ line, ...row }) => ({
                  ...row,
                  from: team(row.scopeId)?.name,
                  to: team(row.refId)?.name,
                })),
              },
              "POST",
              (item) => ({ view: "rules", item }),
            )
          }
        >
          Publicar vínculos
        </button>
      </footer>
    </>
  );
}
function Reuse({ d, change }: { d: Data; change: (v: Start) => void }) {
  const [scope, choose] = useState(""),
    [topic, select] = useState(""),
    [source, pick] = useState("");
  const active = d.rules.filter(
    (r) =>
      r.kind === "AUTHORITY" &&
      (!r.startsOn || r.startsOn <= d.today) &&
      (!r.endsOn || r.endsOn >= d.today),
  );
  const candidates = active.filter(
    (r) =>
      !r.enforceScenario &&
      !r.enforceTransfer &&
      !r.subunitReview &&
      r.scopeId &&
      r.scopeId !== scope,
  );
  const normalized = (s: string) => fold(s.trim()).replace(/\s+/g, " ");
  const groups = new Map(
    candidates.map((r) => [normalized(r.subject), r.subject]),
  );
  const choices = candidates.filter((r) => normalized(r.subject) === topic);
  const local = active.find(
    (r) =>
      normalized(r.subject) === topic && (!r.scopeId || r.scopeId === scope),
  );
  const by = (id: string | null) => d.refs.find((r) => r.id === id);
  const selected = choices.find((r) => r.id === source);
  return (
    <>
      <p>
        Compare regras já usadas em outras equipes. Escolha uma como ponto de
        partida. O destino mantém suas exceções.
      </p>
      <Picker
        title="Equipe de destino"
        refs={d.refs.filter(groupRef)}
        value={scope}
        onPick={(id) => {
          choose(id);
          select("");
          pick("");
        }}
        help="O rascunho vale só para esta equipe. Quem decide será escolhido novamente."
      />
      {scope && (
        <label>
          Assunto
          <select
            value={topic}
            onChange={(e) => {
              select(e.target.value);
              pick("");
            }}
          >
            <option value="">Escolha um assunto</option>
            {[...groups].map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
      )}
      {scope && !groups.size && (
        <small>
          Não há autoridades vigentes em outras equipes para comparar.
        </small>
      )}
      {local && (
        <p className="sd-tip">
          A regra de {by(local.scopeId)?.name || "toda a organização"} continua
          valendo. Quem decide hoje é {by(local.refId)?.name}. Consulte a regra
          existente antes de propor uma mudança.
        </p>
      )}
      {choices.length > 1 && (
        <p>
          Há mais de uma prática para o mesmo assunto. Compare a origem, a
          função responsável e os limites.
        </p>
      )}
      {choices.map((r) => (
        <label key={r.id} className="sd-protect">
          <input
            type="radio"
            name="sourceRule"
            value={r.id}
            disabled={!!local}
            checked={source === r.id}
            onChange={() => pick(r.id)}
          />
          <span>
            {by(r.scopeId)?.name} · {by(r.refId)?.name}
            <small>{r.description || "Sem orientação adicional"}</small>
            <small>
              {r.maxCents != null
                ? "Até " + money(r.maxCents)
                : "Sem limite informado"}
            </small>
          </span>
        </label>
      ))}
      {selected && (
        <div className="sd-tip">
          Só o assunto e o texto serão copiados. Revise o texto, o limite e a
          vigência. Escolha a função responsável no destino antes de salvar.
        </div>
      )}
      <footer>
        <button className="sd-text" onClick={() => change({ view: "rules" })}>
          Manter como está
        </button>
        <button
          className="sd-main"
          disabled={!selected || !!local}
          onClick={() => change({ view: "rule", scope, copy: selected })}
        >
          Preparar rascunho
        </button>
      </footer>
    </>
  );
}
function NeedGuide({ d, change }: { d: Data; change: (v: Start) => void }) {
  const [need, type] = useState(""),
    [step, next] = useState(0),
    [choice, pick] = useState(""),
    [result, expect] = useState("");
  const choices: {
    id: string;
    label: string;
    detail: string;
    view?: Start["view"];
  }[] = [
    {
      id: "order",
      label: "Duas equipes precisam decidir em ordem",
      detail:
        "Abra uma proposta, escolha as duas funções e marque “Decidir em sequência”. Teste também uma objeção na primeira etapa.",
      view: "propose",
    },
    {
      id: "week",
      label: "Duas equipes disputam o tempo de uma pessoa",
      detail:
        "Compare a dedicação na mesma semana. Se houver sobreposição, registre o ajuste e peça à pessoa que confira o resultado.",
      view: "capacity",
    },
    {
      id: "who",
      label: "Precisamos saber quem pode decidir",
      detail:
        "Pesquise o assunto e confira o escopo. Quem ocupa a função pode mudar. A descrição da autoridade não concede acesso ao sistema.",
      view: "rules",
    },
    {
      id: "extra",
      label: "Precisamos de um efeito que o OrgMap ainda não realiza",
      detail:
        "Descreva o que outro sistema precisa fazer, quem autoriza e o que deve acontecer se o pedido se repetir. Leve o resumo para avaliação técnica antes de conceder acesso.",
    },
  ];
  const target = choices.find((x) => x.id === choice);
  const summary = [need, target?.label, target?.detail, result]
    .filter(Boolean)
    .join("\n\n");
  return (
    <>
      {step === 0 ? (
        <>
          <p>
            Descubra se uma função existente já resolve seu caso. Este roteiro
            usa apenas o que você digitar aqui, sem consultar páginas ou notas.
          </p>
          <label>
            O que sua equipe precisa fazer?
            <textarea
              value={need}
              onChange={(e) => type(e.target.value)}
              placeholder="Conte uma situação concreta, sem dados privados."
            />
          </label>
          <button
            className="sd-main"
            disabled={!need.trim()}
            onClick={() => next(1)}
          >
            Avaliar necessidade
          </button>
        </>
      ) : (
        <>
          <p className="sd-tip">{need}</p>
          {step === 1 && (
            <>
              <h3>O que precisa acontecer para o pedido estar resolvido?</h3>
              {choices.map((x) => (
                <button
                  key={x.id}
                  className="sd-row"
                  aria-pressed={choice === x.id}
                  onClick={() => pick(x.id)}
                >
                  {x.label}
                  {choice === x.id ? <Check /> : <ChevronRight />}
                </button>
              ))}
              {target && (
                <>
                  <section className="sd-block">
                    <h3>
                      {target.view
                        ? "Experimente o recurso disponível"
                        : "Avalie uma extensão"}
                    </h3>
                    <p>{target.detail}</p>
                    {target.view &&
                      (d.canManage || target.view !== "propose") && (
                        <button
                          className="sd-text"
                          onClick={() => change({ view: target.view })}
                        >
                          Abrir recurso
                        </button>
                      )}
                  </section>
                  <label>
                    Como verificar se funcionou?
                    <textarea
                      value={result}
                      onChange={(e) => expect(e.target.value)}
                      placeholder="Inclua um caso que deve passar e outro que deve ser recusado."
                    />
                  </label>
                </>
              )}
              <footer>
                <button className="sd-text" onClick={() => next(0)}>
                  Editar pedido
                </button>
                <button
                  className="sd-main"
                  disabled={!target || !result.trim()}
                  onClick={() => next(2)}
                >
                  Concluir avaliação
                </button>
              </footer>
            </>
          )}
          {step === 2 && (
            <>
              <h3>
                {target?.view
                  ? "Há um recurso para experimentar"
                  : "Pedido pronto para revisão técnica"}
              </h3>
              <p>{target?.detail}</p>
              <p>{result}</p>
              <p className="sd-tip">
                Nenhum plugin foi ativado. Nada foi enviado. Baixe o resumo para
                guardar esta avaliação antes de sair.
              </p>
              <a
                download="avaliacao-orgmap.txt"
                href={
                  "data:text/plain;charset=utf-8," + encodeURIComponent(summary)
                }
              >
                Baixar resumo
              </a>
              <button className="sd-text" onClick={() => next(1)}>
                Rever alternativas
              </button>
            </>
          )}
        </>
      )}
    </>
  );
}
