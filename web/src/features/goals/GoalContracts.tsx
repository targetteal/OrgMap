import { ArrowLeft, ArrowUpRight, Check, ClipboardCheck, GitPullRequest, Plus } from "lucide-react";
import { useState, type FormEvent } from "react";
import type {
  ContractCommand, ContractItem, ContractOffer, ContractOrigin, ContractPlan, ContractPlanSummary,
  ContractRule, ContractTerms,
} from "../../../../packages/contracts/goal-contracting";
import { RequestError } from "../../api";
import type { FeatureContext } from "../../feature-contract";
import { useLocalization } from "../../localization";
import { traceRoute } from "../../traceability";
import { resourcePath, str, useResource } from "../formal/shared";
import "./goal-contracts.css";

const path = "/goals/contracts";
const statuses = { DRAFT: "Rascunho", NEGOTIATING: "Em negociação", REVIEW: "Em revisão coletiva", ACTIVE: "Vigente" };
const origins: Record<ContractOrigin, string> = {
  DIRECTION: "Direção recebida", TEAM: "Proposta do time", PARTNERSHIP: "Acordo entre áreas",
};
const rules: Record<ContractRule, string> = {
  ACCEPT: "Pedir aceite", ACKNOWLEDGE: "Pedir ciência", CAPACITY: "Pedir decisão de capacidade",
};
const confirmLabel: Record<ContractRule, string> = {
  ACCEPT: "Aceitar proposta", ACKNOWLEDGE: "Registrar ciência", CAPACITY: "Autorizar capacidade",
};
const errorMessages: Record<string, string> = {
  GOAL_CONTRACT_PENDING: "Confirme as entregas indispensáveis antes de enviar o plano.",
  GOAL_CONTRACT_PARTICIPANT: "Há uma pessoa indisponível ou fora do plano. Confira quem participa antes de continuar.",
  GOAL_CONTRACT_STATE: "O plano avançou ou esta ação já foi registrada. Confira o estado atual.",
  GOAL_CONTRACT_CAPACITY_NOTE: "Descreva a capacidade que você está autorizando.",
  GOAL_CONTRACT_LIMIT: "Este plano já tem 100 propostas. Use outro plano para agrupar as próximas.",
  VERSION_CONFLICT: "Há uma versão mais recente. Confira o que mudou antes de reenviar sua resposta.",
};
type Save = (command: ContractCommand) => Promise<boolean>;
type Period = { id: string; title: string; archived: boolean };
type NamedGoal = { id: string; title: string; lifecycle: string };

function activeRound(plan: ContractPlan) {
  return plan.reviews.slice().reverse().find((round) => round.publishedAt);
}
function fieldValues(event: FormEvent<HTMLFormElement>) {
  event.preventDefault();
  return new FormData(event.currentTarget);
}
function readTerms(data: FormData): ContractTerms {
  return { title: str(data, "title"), outcome: str(data, "outcome"), support: str(data, "support"), dueOn: str(data, "dueOn") };
}
function TermsFields({ terms }: { terms?: ContractTerms }) {
  return <>
    <label>Título da proposta<input name="title" defaultValue={terms?.title} required maxLength={180} /></label>
    <label>Resultado ou entrega esperada<textarea name="outcome" defaultValue={terms?.outcome} required maxLength={4000} rows={3} /></label>
    <div className="contract-fields-row">
      <label>Prazo<input name="dueOn" type="date" defaultValue={terms?.dueOn} required /></label>
      <label>Apoio ou capacidade combinada<input name="support" defaultValue={terms?.support} maxLength={2000} /></label>
    </div>
  </>;
}

function TermsReadout({ terms, baseline }: { terms: ContractTerms; baseline?: ContractTerms }) {
  const { formatDate } = useLocalization();
  const rows = [
    { key: "title", label: "Título" },
    { key: "outcome", label: "Entrega esperada" },
    { key: "dueOn", label: "Prazo" },
    { key: "support", label: "Apoio combinado" },
  ] as const;
  const format = (key: keyof ContractTerms, value: string) => !value ? "Sem condição registrada" : key === "dueOn" ? formatDate(value) : value;
  return <dl className="contract-terms">
    {rows.filter(({ key }) => key !== "title" || (baseline && baseline.title !== terms.title)).map(({ key, label }) => (
      <div key={key} className={baseline && baseline[key] !== terms[key] ? "contract-changed" : undefined}>
        <dt>{label}</dt>
        <dd>{format(key, terms[key])}</dd>
        {baseline && baseline[key] !== terms[key] && <dd className="contract-previous">Antes · {format(key, baseline[key])}</dd>}
      </div>
    ))}
  </dl>;
}

function PlanCreator({ context, busy, periods, onCreate }: {
  context: FeatureContext;
  busy: boolean;
  periods: Period[];
  onCreate: (body: { title: string; periodId: string; participantIds: string[]; reviewerIds: string[] }) => void;
}) {
  const members = context.members.filter((m) => m.status === "ACTIVE" && m.memberType !== "GUEST" && m.id !== context.bootstrap.membership.id);
  const [reviewers, setReviewers] = useState(0);
  return <form className="contract-form" onSubmit={(event) => {
    const data = fieldValues(event);
    onCreate({
      title: str(data, "title"), periodId: str(data, "periodId"),
      participantIds: data.getAll("participant").map(String), reviewerIds: data.getAll("reviewer").map(String),
    });
  }} onChange={(event) => setReviewers(new FormData(event.currentTarget).getAll("reviewer").length)}>
    <div className="contract-fields-row">
      <label>Nome do plano<input name="title" required maxLength={180} placeholder="Ex.: Metas de Atendimento" /></label>
      <label>Período<select name="periodId" aria-label="Período" defaultValue="" required>
        <option value="">Escolher período</option>
        {periods.map((period) => <option key={period.id} value={period.id}>{period.title}</option>)}
      </select></label>
    </div>
    <fieldset className="contract-roster"><legend>Quem participa</legend>
      <p>Indique quem pode negociar entregas e quem precisa aprovar o plano inteiro. A coordenação fica com você.</p>
      <div className="contract-roster-scroll">
        {members.map((m) => <div key={m.id} className="contract-roster-row">
          <strong>{m.displayName}</strong>
          <label><input type="checkbox" name="participant" value={m.id} aria-label={m.displayName + " participa"} /> Participa</label>
          <label><input type="checkbox" name="reviewer" value={m.id} aria-label={m.displayName + " revisa"} /> Revisa</label>
        </div>)}
        {!members.length && <p>Convide outra pessoa da organização para participar da revisão.</p>}
      </div>
    </fieldset>
    <p className="contract-note">Toda pessoa revisora também participa do plano. {reviewers ? `A revisão terá ${reviewers} ${reviewers === 1 ? "pessoa" : "pessoas"}.` : "Escolha pelo menos uma pessoa revisora."}</p>
    <div className="contract-actions"><button className="primary" disabled={busy || !reviewers}>Criar plano</button></div>
  </form>;
}

function AddOffer({ plan, context, goalId, busy, onSave, onClose }: {
  plan: ContractPlan; context: FeatureContext; goalId: string | null; busy: boolean; onSave: Save; onClose: () => void;
}) {
  const [search, setSearch] = useState("");
  const goals = useResource<{ items: NamedGoal[] }>(context,
    "/goals?periodId=" + plan.periodId + "&limit=40" + (search.trim() ? "&search=" + encodeURIComponent(search.trim()) : ""),
  );
  const linked = useResource<{ title?: string; goal?: { title: string } }>(context, goalId ? "/goals/" + goalId : null);
  const linkedTitle = linked.data?.goal?.title ?? linked.data?.title;
  const choices = goals.data?.items.filter((goal) => goal.lifecycle !== "ARCHIVED" && goal.id !== goalId) ?? [];
  const [rule, setRule] = useState<ContractRule>("ACCEPT");
  return <form className="contract-form" onSubmit={async (event) => {
    const data = fieldValues(event);
    const saved = await onSave({
      action: "ADD", rule, origin: str(data, "origin") as ContractOrigin,
      required: data.has("required"), recipientId: str(data, "recipientId"),
      goalId: str(data, "goalId") || null, terms: readTerms(data),
    });
    if (saved) onClose();
  }}>
    <div className="contract-fields-row">
      <label>Origem<select name="origin" aria-label="Origem">{Object.entries(origins).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
      <label>Quem responde<select name="recipientId" aria-label="Quem responde" defaultValue="" required>
        <option value="">Escolher pessoa</option>
        {context.members.filter((m) => m.status === "ACTIVE" && plan.participantIds.includes(m.id) && m.id !== context.bootstrap.membership.id)
          .map((m) => <option key={m.id} value={m.id}>{m.displayName}</option>)}
      </select></label>
    </div>
    <div className="contract-fields-row">
      <label>Tipo de resposta<select name="rule" aria-label="Tipo de resposta" value={rule} onChange={(event) => setRule(event.currentTarget.value as ContractRule)}>
        {Object.entries(rules).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select></label>
      <label className="contract-check"><input name="required" type="checkbox" defaultChecked /> Indispensável para o plano</label>
    </div>
    <p className="contract-note">{rule === "CAPACITY" ? "A pessoa indica qual capacidade está liberando. Cada entrega ainda tem sua própria resposta."
      : rule === "ACKNOWLEDGE" ? "A pessoa confirma que recebeu a atribuição."
        : "A pessoa pode aceitar a entrega, recusar ou propor outros termos."}</p>
    <TermsFields />
    <fieldset className="contract-goal-picker"><legend>Vincular a um objetivo existente</legend>
      <label>Buscar objetivo do período<input type="search" value={search} onChange={(e) => setSearch(e.currentTarget.value)} /></label>
      <label>Objetivo relacionado<select name="goalId" aria-label="Objetivo relacionado" defaultValue={goalId ?? ""}>
        <option value="">Sem objetivo vinculado</option>
        {goalId && <option value={goalId}>{linkedTitle ?? "Objetivo de origem"}</option>}
        {choices.map((goal) => <option key={goal.id} value={goal.id}>{goal.title}</option>)}
      </select></label>
      <p className="contract-note">A proposta leva ao mesmo objetivo. O vínculo preserva a medição, as permissões e o histórico daquele resultado.</p>
    </fieldset>
    <div className="contract-actions">
      <button className="primary" disabled={busy}>Enviar proposta</button>
      <button type="button" onClick={onClose}>Cancelar</button>
    </div>
  </form>;
}

function ItemCard({ item, plan, person, memberId, busy, onSave, onGoal }: {
  item: ContractItem; plan: ContractPlan; person: (id: string) => string; memberId: string;
  busy: boolean; onSave: Save; onGoal: (id: string) => void;
}) {
  const [action, choose] = useState<"REVISE" | "CONFIRM" | "DECLINE" | "WITHDRAW" | null>(null);
  const [respondingTo, setRespondingTo] = useState<number>();
  const offer = item.offers.at(-1)!;
  const previous = item.offers.at(-2);
  const active = activeRound(plan)?.items.find((entry) => entry.itemId === item.id);
  const pending = !offer.decision && offer.pendingFor === memberId;
  const author = item.authorId === memberId;
  const party = author || item.recipientId === memberId;
  const editable = plan.state === "NEGOTIATING" && party && offer.decision?.type !== "WITHDRAWN";
  const mayRevise = editable && (pending || offer.decision?.type === "CONFIRMED" || (author && offer.decision?.type === "DECLINED"));
  const maySend = action === "REVISE" ? mayRevise
    : action === "WITHDRAW" ? editable && author : editable && pending;
  const state = !offer.decision ? "Aguarda resposta" : offer.decision.type === "WITHDRAWN" ? "Retirada"
    : offer.decision.type === "DECLINED" ? "Recusada" : item.rule === "ACKNOWLEDGE" ? "Ciência registrada"
      : item.rule === "CAPACITY" ? "Capacidade autorizada" : "Aceita";
  const actionLabel = action === "REVISE" ? "Enviar nova versão" : action === "CONFIRM" ? confirmLabel[item.rule]
    : action === "DECLINE" ? "Recusar proposta" : "Retirar proposta";
  function select(next: typeof action) {
    choose(next);
    setRespondingTo(offer.version);
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    const fields = fieldValues(event);
    if (!action || !maySend || respondingTo !== offer.version) return;
    const target = { itemId: item.id, offerVersion: respondingTo, note: str(fields, "note") };
    const ok = await onSave(action === "REVISE" ? { action, ...target, terms: readTerms(fields) } : { action, ...target });
    if (ok) choose(null);
  }
  return <article className="contract-card">
    <header className="contract-card-header">
      <div><p className="contract-note">{origins[item.origin]} · {item.required ? "Indispensável" : "Opcional"}</p>
        <h3>{offer.terms.title}</h3></div>
      <span className="contract-status" data-status={offer.decision?.type ?? "PENDING"}>{state}</span>
    </header>
    <p className="contract-version">Versão {offer.version} · {person(offer.sentBy)} enviou para {person(offer.pendingFor)}</p>
    {offer.note && <p className="contract-note">{offer.note}</p>}
    <TermsReadout terms={offer.terms} baseline={active && active.offerVersion !== offer.version ? active.terms : previous?.terms} />
    {active && active.offerVersion !== offer.version && <p className="contract-effective">No acordo vigente · versão {active.offerVersion}</p>}
    {offer.decision?.note && <p className="contract-note">{person(offer.decision.by)} · {offer.decision.note}</p>}
    {item.goalId && <button type="button" className="contract-link" onClick={() => onGoal(item.goalId!)}>
      Abrir objetivo vinculado <ArrowUpRight size={15} aria-hidden="true" />
    </button>}
    {previous && <details className="mare-disclosure quiet contract-history"><summary>Versões anteriores</summary>
      <ol>{item.offers.slice(0, -1).reverse().map((entry) => <OfferHistory key={entry.version} offer={entry} person={person} />)}</ol>
    </details>}
    {editable && !action && <div className="contract-actions">
      {pending && <button className="primary" disabled={busy} onClick={() => select("CONFIRM")}>{confirmLabel[item.rule]}</button>}
      {mayRevise && <button disabled={busy} onClick={() => select("REVISE")}>{pending ? "Contrapropor" : "Propor ajuste"}</button>}
      {pending && <button disabled={busy} onClick={() => select("DECLINE")}>Recusar</button>}
      {author && <button disabled={busy} onClick={() => select("WITHDRAW")}>Retirar proposta</button>}
    </div>}
    {action && <form className="contract-form contract-response" key={action} onSubmit={(event) => void submit(event)}>
      {!maySend && <p className="contract-note">Esta resposta deixou de estar disponível. O rascunho continua abaixo para consulta.</p>}
      {maySend && respondingTo !== offer.version && <div className="notice">
        <p>Seu rascunho está preservado. Confira a versão {offer.version} acima antes de responder.</p>
        <button type="button" onClick={() => setRespondingTo(offer.version)}>Usar versão atual</button>
      </div>}
      {action === "REVISE" && <TermsFields terms={offer.terms} />}
      <label>{action === "CONFIRM" && item.rule === "CAPACITY" ? "Capacidade autorizada" : action === "CONFIRM" ? "Comentário opcional" : "Motivo"}
        <textarea name="note" rows={2} maxLength={1000} required={action !== "CONFIRM" || item.rule === "CAPACITY"} />
      </label>
      <div className="contract-actions"><button className="primary" disabled={busy || !maySend || respondingTo !== offer.version}>{actionLabel}</button>
        <button type="button" onClick={() => choose(null)}>Cancelar</button></div>
    </form>}
  </article>;
}

function OfferHistory({ offer, person }: { offer: ContractOffer; person: (id: string) => string }) {
  return <li><strong>Versão {offer.version} · {person(offer.sentBy)}</strong>
    <TermsReadout terms={offer.terms} />
    {offer.decision && <p className="contract-note">Resposta de {person(offer.decision.by)}{offer.decision.note ? " · " + offer.decision.note : ""}</p>}
  </li>;
}

function PlanDetail({ context, plan, goalId, onSave, busy }: {
  context: FeatureContext; plan: ContractPlan; goalId: string | null; onSave: Save; busy: boolean;
}) {
  const [adding, setAdding] = useState(false);
  const [returning, setReturning] = useState(false);
  const { formatDate, formatInstant } = useLocalization();
  const memberId = context.bootstrap.membership.id;
  const coordinator = plan.coordinatorId === memberId;
  const canReview = plan.reviewerIds.includes(memberId);
  const person = (id: string) => context.members.find((m) => m.id === id)?.displayName ?? "Pessoa indisponível";
  const negotiating = plan.state === "DRAFT" || plan.state === "NEGOTIATING";
  const blockers = plan.items.filter((item) => item.required && !["CONFIRMED", "WITHDRAWN"].includes(item.offers.at(-1)?.decision?.type ?? ""));
  const ready = plan.items.some((item) => item.offers.at(-1)?.decision?.type === "CONFIRMED");
  const latest = plan.reviews.at(-1);
  const active = activeRound(plan);
  const submitted = latest && plan.state === "REVIEW";
  const reviewAction = submitted && canReview && !latest.decisions.some((decision) => decision.reviewerId === memberId);
  return <>
    <header className="contract-title">
      <div><p className="contract-note">{plan.periodTitle} · Coordenação de {person(plan.coordinatorId)}</p><h1>{plan.title}</h1></div>
      <span className="contract-status" data-status={plan.state}>{statuses[plan.state]}</span>
    </header>
    <div className="contract-overview">
      <div><strong>{plan.reviewerIds.map(person).join(", ")}</strong><span>Revisão coletiva</span></div>
      <div><strong>{active ? "Revisão " + active.number : "Aguardando publicação"}</strong><span>Acordo vigente</span></div>
    </div>
    {active && <details className="mare-disclosure quiet contract-card contract-effective" open={plan.state === "ACTIVE" || undefined}>
      <summary>Acordo vigente · revisão {active.number}</summary>
      <p className="contract-note">Firmado em {formatInstant(active.publishedAt!, false)}</p>
      {active.items.length ? <ul>{active.items.map((item) => <li key={item.itemId}>
        <strong>{item.terms.title}</strong> · versão {item.offerVersion} · até {formatDate(item.terms.dueOn)}
        <TermsReadout terms={item.terms} />
      </li>)}</ul> : <p>Nenhuma entrega desta revisão está atribuída a você.</p>}
      {coordinator && plan.state === "ACTIVE" && <div className="contract-actions"><button disabled={busy} onClick={() => void onSave({ action: "REOPEN", version: plan.version })}>Renegociar plano</button></div>}
    </details>}
    {submitted && <section className="contract-card contract-review" aria-labelledby="contract-review-title">
      <div className="contract-card-header"><h2 id="contract-review-title">Revisão coletiva · rodada {latest.number}</h2>
        <ClipboardCheck size={21} aria-hidden="true" /></div>
      <p>O acordo passa a valer quando todas as pessoas revisoras aprovarem esta rodada.</p>
      {latest.items.length > 0 && <ul>{latest.items.map((item) => <li key={item.itemId}>
        {item.terms.title} · versão {item.offerVersion}
      </li>)}</ul>}
      {(coordinator || canReview) && <ul className="contract-reviewers">{plan.reviewerIds.map((id) =>
        <li key={id}><strong>{person(id)}</strong><span>{latest.decisions.some((entry) => entry.reviewerId === id) ? "Aprovou" : "Aguardando decisão"}</span></li>)}
      </ul>}
      {reviewAction && !returning && <div className="contract-actions">
        <button className="primary" disabled={busy} onClick={() => void onSave({ action: "APPROVE", round: latest.number, note: "" })}>Aprovar plano</button>
        <button disabled={busy} onClick={() => setReturning(true)}>Devolver para ajustes</button>
      </div>}
      {reviewAction && returning && <form className="contract-form" onSubmit={async (event) => {
        const data = fieldValues(event);
        if (await onSave({ action: "RETURN", round: latest.number, note: str(data, "note") })) setReturning(false);
      }}>
        <label>O que precisa mudar?<textarea name="note" required maxLength={1000} rows={3} /></label>
        <div className="contract-actions"><button className="primary" disabled={busy}>Devolver para negociação</button>
          <button type="button" onClick={() => setReturning(false)}>Cancelar</button></div>
      </form>}
    </section>}
    <section className="contract-section" aria-labelledby="contract-items-title">
      <div className="contract-card-header"><h2 id="contract-items-title">Propostas e contribuições</h2>
        {negotiating && !adding && <button onClick={() => setAdding(true)}><Plus size={16} aria-hidden="true" /> Nova proposta</button>}
      </div>
      {adding && negotiating && <div className="contract-card">
        <h3>Preparar proposta</h3>
        <AddOffer plan={plan} context={context} goalId={goalId} busy={busy} onSave={onSave} onClose={() => setAdding(false)} />
      </div>}
      {!plan.items.length && !adding && <p className="contract-note">As propostas aparecem aqui quando forem enviadas.</p>}
      {plan.items.map((item) => <ItemCard key={item.id} item={item} plan={plan} person={person}
        memberId={memberId} onSave={onSave} busy={busy} onGoal={(id) => {
          const destination = traceRoute({ kind: "GOAL", id, title: "" }, path + "/" + plan.id);
          if (destination) context.navigate(destination);
        }} />)}
      {coordinator && negotiating && plan.items.length > 0 && <div className="contract-card contract-next">
        <div><strong>Enviar o plano para revisão coletiva</strong><p className="contract-note">{blockers.length
          ? `${blockers.length} ${blockers.length === 1 ? "proposta indispensável aguarda" : "propostas indispensáveis aguardam"} resolução.`
          : ready ? "As propostas confirmadas compõem esta rodada." : "Confirme pelo menos uma proposta para compor a rodada."}</p></div>
        <button className="primary" disabled={busy || !!blockers.length || !ready}
          onClick={() => void onSave({ action: "SUBMIT", version: plan.version })}>Enviar para revisão coletiva</button>
      </div>}
    </section>
    {(coordinator || canReview) && plan.reviews.length > 0 && <details className="mare-disclosure quiet contract-card contract-history">
      <summary>Histórico de revisões coletivas</summary>
      <ol>{plan.reviews.slice().reverse().map((round) => <li key={round.number}>
        <strong>Rodada {round.number}</strong>
        <ul>{round.decisions.map((entry) => <li key={entry.reviewerId}>
          {person(entry.reviewerId)} · {entry.type === "RETURN" ? "Devolveu" : "Aprovou"}{entry.note && " · " + entry.note}
        </li>)}</ul>
      </li>)}</ol>
    </details>}
  </>;
}

export function GoalContracts({ context }: { context: FeatureContext }) {
  const url = new URL(context.path, "https://local.invalid");
  const planId = url.pathname.split("/")[3];
  const goalId = url.searchParams.get("goal");
  const guest = context.bootstrap.membership.memberType === "GUEST";
  const [tick, setTick] = useState(0);
  const [creating, setCreating] = useState(false);
  const [mine, setMine] = useState(url.searchParams.has("minhas"));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [committed, setCommitted] = useState<ContractPlan>();
  const list = useResource<{ items: ContractPlanSummary[] }>(context, guest || planId ? null : path, tick);
  const detail = useResource<ContractPlan>(context, !guest && planId ? path + "/" + planId : null, tick);
  const shownPlan = !detail.error && committed && committed.id === planId && committed.version > (detail.data?.version ?? 0)
    ? committed : detail.data;
  const periods = useResource<{ items: Period[] }>(context, guest || !creating ? null : "/goal-periods");
  const available = periods.data?.items.filter((period) => !period.archived);
  const nextPath = (id?: string) => path + (id ? "/" + id : "") + (goalId ? "?goal=" + encodeURIComponent(goalId) : "");
  function navigate(next: string) {
    setError(""); setStatus(""); setCreating(false); setCommitted(undefined); context.navigate(next);
  }
  async function save(endpoint: string, body: unknown) {
    setBusy(true); setError(""); setStatus("");
    try {
      const result = await context.api<ContractPlan>(resourcePath(context, endpoint), { method: "POST", body });
      setCommitted(result.data);
      setTick((n) => n + 1);
      return result.data;
    } catch (failure) {
      const code = failure instanceof RequestError ? failure.code : "";
      setError(errorMessages[code] ?? (failure instanceof Error ? failure.message : "Não foi possível registrar a decisão."));
      if (code === "VERSION_CONFLICT" || code === "GOAL_CONTRACT_STATE") setTick((n) => n + 1);
      return null;
    } finally { setBusy(false); }
  }
  const rows = list.data?.items.filter((item) => !mine || item.pending > 0) ?? [];
  return <section className="goal-contracts">
    <div className="contract-actions contract-breadcrumb"><button className="contract-link" onClick={() =>
      navigate(planId ? nextPath() : goalId ? "/goals/" + goalId : "/goals")
    }><ArrowLeft size={16} aria-hidden="true" /> {planId ? "Planos de metas" : goalId ? "Voltar ao objetivo" : "Voltar a Objetivos"}</button></div>
    {(error || detail.error || list.error || periods.error) && <p className="notice" role="alert">{error || detail.error || list.error || periods.error}</p>}
    {status && <p className="contract-feedback" role="status"><Check size={16} aria-hidden="true" /> {status}</p>}
    {guest ? <p>Esta área está disponível para pessoas da organização.</p> : planId ? (
      shownPlan ? <PlanDetail key={planId} context={context} plan={shownPlan} goalId={goalId} busy={busy}
        onSave={async (command) => {
          const result = await save(path + "/" + planId + "/actions", command);
          if (result) setStatus(result.state === "ACTIVE" ? "Acordo publicado. Esta revisão já está vigente." : "Ação registrada.");
          return !!result;
        }} /> : !detail.error && <p role="status">Carregando plano…</p>
    ) : <>
      <header className="contract-title"><div><h1>Planos de metas</h1><p>Envie propostas, combine contribuições e revise as entregas do período em conjunto.</p></div>
        <button className="primary" onClick={() => setCreating(!creating)} aria-expanded={creating}><Plus size={16} aria-hidden="true" /> Novo plano</button>
      </header>
      {creating && <section className="contract-card"><h2>Preparar plano</h2>
        {available?.length ? <PlanCreator context={context} busy={busy} periods={available} onCreate={async (body) => {
          const result = await save(path, body);
          if (result) navigate(nextPath(result.id));
        }} /> : available ? <><p>Crie um período em Objetivos para abrir o plano.</p>
          <button onClick={() => navigate("/goals/settings")}>Gerenciar períodos</button></> : !periods.error && <p role="status">Carregando períodos…</p>}
      </section>}
      <div className="contract-tabs" aria-label="Filtrar planos">
        <button aria-pressed={!mine} onClick={() => setMine(false)}>Todos os planos</button>
        <button aria-pressed={mine} onClick={() => setMine(true)}>Minhas ações
          {!!list.data?.items.reduce((sum, item) => sum + item.pending, 0) &&
            <span>{list.data.items.reduce((sum, item) => sum + item.pending, 0)}</span>}
        </button>
      </div>
      {!list.data && !list.error && <p role="status">Carregando planos…</p>}
      {!!list.data && !rows.length && <p className="contract-note">{mine ? "Você não tem decisões pendentes." : "Os planos em que você participa aparecem aqui."}</p>}
      <ul className="contract-list">{rows.map((item) => <li key={item.id}>
        <button onClick={() => navigate(nextPath(item.id))}>
          <GitPullRequest size={18} aria-hidden="true" />
          <span><strong>{item.title}</strong><small>{item.periodTitle}{item.pending > 0 && ` · ${item.pending} ${item.pending === 1 ? "ação para você" : "ações para você"}`}</small></span>
          <span className="contract-status" data-status={item.state}>{statuses[item.state]}</span>
        </button>
      </li>)}</ul>
    </>}
  </section>;
}
