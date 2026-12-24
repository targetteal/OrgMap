import { useMemo, useState } from "react";
import { ArrowLeft, Archive, ArchiveRestore } from "lucide-react";
import type { FeatureContext } from "../../feature-contract";
import { CommentsThread } from "../platform/CommentsThread";
import { notificationWorkspacePath } from "../platform/notification-presentation";
import { deliberationService, type DeliberationDetail, type DeliberationRound } from "./model";
import { formats, isFormat } from "./formats";
import { destinationName, errorText, formatName, statusKey, type T } from "./view";
import { VoteBox } from "./VoteBox";
import { Results } from "./Results";

export function DetailPage({
  c,
  detail,
  t,
  formatError,
  formatInstant,
  reload,
  inChannel = false,
}: {
  c: FeatureContext;
  detail: DeliberationDetail;
  t: T;
  formatError: (value: unknown) => string;
  formatInstant: (value: string | Date | null | undefined, includeTime?: boolean) => string;
  reload: () => void;
  inChannel?: boolean;
}) {
  const service = useMemo(() => deliberationService(c), [c]);
  const deliberation = detail.deliberation;
  const round = detail.rounds[detail.rounds.length - 1];
  const status = statusKey(detail);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [deadline, setDeadline] = useState("");
  const [confirm, setConfirm] = useState<"close"|"cancel"|"extend"|null>(null);
  const [transfer, setTransfer] = useState("");
  const [editVote, setEditVote] = useState(false);
  const [shareUrl, setShareUrl] = useState("");
  const roundPath = "/" + deliberation.id + "/rounds/" + round?.id;
  const active = round?.state === "OPEN" && !round.effectiveClosed;
  const draft = round?.state === "DRAFT" && !deliberation.archivedAt;
  const canManage = detail.canManage && !inChannel;
  const canOutcome = round?.state === "CLOSED" && !round.cancelled && canManage;

  const [outcomeText, setOutcomeText] = useState(round?.outcome?.content ?? "");
  const [reviewAt, setReviewAt] = useState(round?.outcome?.reviewAt ?? "");

  async function act(fn: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await fn();
      setConfirm(null);
      setEditVote(false);
      reload();
    } catch (reason) {
      setError(errorText(reason, t, formatError));
    } finally {
      setBusy(false);
    }
  }

  async function archive(archived: boolean) {
    await act(() =>
      service.post("/" + deliberation.id + "/archive", { archived }),
    );
  }

  async function share() {
    const link = new URL(notificationWorkspacePath("/deliberations/" + deliberation.id,c.organizationId),location.origin).href;
    setShareUrl(link);
    try { await navigator.clipboard.writeText(link); c.notify(t("Link copiado")); } catch { /* The address stays available for manual copying. */ }
  }

  return (
    <div className="delib-shell">
      {!inChannel && <button type="button" className="delib-back" onClick={() => c.navigate("/deliberations")}>
        <ArrowLeft size={15} /> {t("Voltar para deliberações")}
      </button>}
      <header className="delib-head delib-head--compact">
        <div>
          <div className="delib-card-top">
            <span className={"delib-tag delib-tag--" + status.tone}>{t(status.key)}</span>
            {round && <span className="delib-tag delib-tag--method">{formatName(round,t)}</span>}
          </div>
          <h1>{deliberation.title}</h1>
          {deliberation.restricted && <p className="delib-meta">{t("Só quem pode votar, quem conduz a consulta e os proprietários da organização podem ver a pergunta e o resultado.")}</p>}
          <p className="delib-meta">{destinationName(c,deliberation,t)} · {deliberation.createdByName}</p>
          {deliberation.publishedAt && (
            <p className="delib-meta">
              {t("Publicada em {date}", { date: formatInstant(deliberation.publishedAt, false) })}
            </p>
          )}
        </div>
        {!inChannel && <div className="delib-actions">
        {deliberation.publishedAt && <button className="delib-secondary" onClick={() => void share()}>{t("Copiar link")}</button>}
        {canManage && !active && !round?.cancelled && (
          <button
            type="button"
            className="delib-secondary"
            disabled={busy}
            onClick={() => void archive(!deliberation.archivedAt)}
          >
            {deliberation.archivedAt ? <ArchiveRestore size={15} /> : <Archive size={15} />}
            {deliberation.archivedAt ? t("Desarquivar") : t("Arquivar")}
          </button>
        )}
        </div>}
      </header>
      {shareUrl && <label className="delib-field">{t("Link da deliberação")}<input readOnly value={shareUrl} onFocus={event => event.currentTarget.select()}/></label>}
      {!inChannel && round?.channelCardStatus === "PENDING" && <p className="delib-meta" role="status">{t("Publicando no canal…")}</p>}
      {!inChannel && round?.channelCardStatus === "UNCONFIRMED" && <p className="delib-meta" role="status">
        {t("A publicação no canal não foi confirmada.")}
      </p>}
      {!inChannel && round?.channelCardResultStatus === "PENDING" && <p className="delib-meta" role="status">
        {t("Atualizando o resultado no canal…")}
      </p>}
      {!inChannel && round?.channelCardResultStatus === "UNCONFIRMED" && <p className="delib-meta" role="status">
        {t("A atualização do card não foi confirmada.")}
      </p>}
      {!inChannel && round?.channelCardHref && <p className="delib-meta">
        <a href={round.channelCardHref}>{t("Ver card no canal")}</a>
      </p>}
      <div className="delib-detail-grid">
      <div className="delib-maincol">
      {round?.outcome && <section className="delib-outcome"><h2>{t("Resultado publicado")}</h2>
        <p>{round.outcome.content}</p>
        {round.outcome.reviewAt && <p className="delib-meta">{t("Revisão sugerida: {date}", {date:round.outcome.reviewAt})}</p>}
      </section>}
      {deliberation.description && (
        <section className="delib-block">
          <h2>{t("Contexto")}</h2>
          <p className="delib-context">{deliberation.description}</p>
        </section>
      )}

      {round && (
        <section className="delib-block delib-round">
          <div className="delib-round-head">
            <h2>{formatName(round,t)}</h2>
            <span className="delib-meta">
              {t("Participantes elegíveis: {count}", { count: round.voterCount })}
            </span>
          </div>
          {round.closesAt && round.state !== "CLOSED" && (
            <p className="delib-meta">
              {t("Prazo: {date}", { date: formatInstant(round.closesAt, true) })}
            </p>
          )}
          {!round.closesAt && round.state === "OPEN" && (
            <p className="delib-meta">{t("Sem prazo")}</p>
          )}

          {draft && canManage && <div className="delib-actions">
            <button className="delib-secondary" onClick={() => c.navigate("/deliberations/" + deliberation.id + "?edit=1")}>{t("Editar rascunho")}</button>
            <button className="delib-primary" disabled={busy} onClick={() => deliberation.restricted
              ? c.navigate("/deliberations/" + deliberation.id + "?edit=1")
              : void act(() => service.post(roundPath + "/open",{}))}>{deliberation.restricted ? t("Conferir público e abrir") : t("Abrir votação")}</button>
          </div>}
          {(draft || active) && canManage && <div className="delib-actions">
            {active && <button className="delib-secondary" onClick={() => setConfirm("close")}>{t("Encerrar votação")}</button>}
            {active && <button className="delib-secondary" onClick={() => setConfirm("extend")}>{t("Prorrogar prazo")}</button>}
            {(draft || round.submittedCount === 0) && <button className="delib-secondary" onClick={() => setConfirm("cancel")}>{t(draft ? "Descartar rascunho" : "Cancelar votação")}</button>}
          </div>}
          {confirm && <section className="delib-confirm" aria-label={t("Confirmar ação")}>
            {confirm === "extend" ? <label className="delib-field">{t("Novo prazo")}
              <input type="datetime-local" value={deadline} onChange={event => setDeadline(event.target.value)}/>
            </label> : <p>{t(confirm === "cancel" ? "A deliberação será arquivada como cancelada." : "O resultado será congelado ao encerrar a votação.")}
              {confirm === "close" && deliberation.publicationChannel && <> {t("O canal receberá um resumo dos votos ao encerrar.")}</>}
            </p>}
            <div className="delib-actions">
              <button className="delib-secondary" onClick={() => setConfirm(null)}>{t("Voltar")}</button>
              <button className="delib-primary" disabled={busy || confirm === "extend" && !deadline}
                onClick={() => void act(() => confirm === "extend"
                  ? service.patch(roundPath,{closesAt:new Date(deadline).toISOString()},round.version)
                  : service.post(roundPath + "/" + confirm,{}))}>{t("Confirmar ação")}</button>
            </div>
          </section>}
          {active && round.isEligible && (!round.myBallot || editVote) && <VoteBox
            key={round.id + ":" + (round.myBallot?.version ?? 0)}
            round={round} t={t} busy={busy}
            submit={response => act(() => service.put(roundPath + "/ballot",{response}))}
          />}
          {active && round.isEligible && round.myBallot && !editVote && <div className="delib-vote">
            <p role="status">{t("Voto registrado. Você pode alterar enquanto a rodada estiver aberta.")}</p>
            <p>{ballotSummary(round)}</p>
            <button className="delib-secondary" onClick={() => setEditVote(true)}>{t("Alterar voto")}</button>
          </div>}
          {active && !round.isEligible && <section className="delib-vote">
            <h3>{t("Você está acompanhando esta votação")}</h3>
            <p>{t("Só as pessoas elegíveis no destino votam.")}</p>
            <ul>{round.options.map(option => <li key={option.key}>{option.label}</li>)}</ul>
          </section>}

          {round.effectiveClosed && !round.cancelled && (
            <>
              {round.state === "OPEN" && canManage && (
                <button
                  type="button"
                  className="delib-primary"
                  disabled={busy}
                  onClick={() =>
                    void act(() =>
                      service.post("/" + deliberation.id + "/rounds/" + round.id + "/close", {}),
                    )
                  }
                >
                  {t("Consolidar encerramento")}
                </button>
              )}
              <Results round={round} t={t} members={c.members} />
            </>
          )}

          {canOutcome && (
            <section className="delib-block delib-outcome-form">
              <h3>{round.outcome ? t("Atualizar resultado") : t("Publicar resultado")}</h3>
              <p className="delib-meta">{t("Publicar o resultado registra a conclusão da consulta. Mudanças na estrutura seguem o processo da organização.")}</p>
              <label className="delib-field">
                <span>{t("Resultado")}</span>
                <textarea
                  rows={3}
                  maxLength={4000}
                  value={outcomeText}
                  onChange={(event) => setOutcomeText(event.target.value)}
                />
              </label>
              <div className="delib-inline">
                <label className="delib-field">
                  <span>{t("Data de revisão (opcional)")}</span>
                  <input
                    type="date"
                    value={reviewAt}
                    onChange={(event) => setReviewAt(event.target.value)}
                  />
                </label>
                <button
                  type="button"
                  className="delib-primary"
                  disabled={busy || !outcomeText.trim()}
                  onClick={() =>
                    void act(() =>
                      service.put("/" + deliberation.id + "/rounds/" + round.id + "/outcome", {
                        content: outcomeText.trim(),
                        ...(reviewAt ? { reviewAt } : {}),
                      }),
                    )
                  }
                >
                  {round.outcome ? t("Atualizar resultado") : t("Publicar resultado")}
                </button>
              </div>
            </section>
          )}
        </section>
      )}

      {deliberation.publishedAt && <CommentsThread context={c} type="deliberation" resourceId={deliberation.id}/>}
      </div>
      <aside className="delib-aside">
        {round && isFormat(round.format) && <section className="delib-block">
          <h2>{t("Sobre este formato")}</h2><strong>{formatName(round,t)}</strong>
          <p>{t(formats[round.format].short)}</p><p>{t(formats[round.format].read)}</p>
        </section>}
        {round && deliberation.publishedAt && <section className="delib-block">
          <h2>{t("Quem participa")}</h2>
          <p>{t("{voted} de {count} votaram", { voted:round.submittedCount,count:round.eligibleCount })}</p>
          {round.eligible?.length > 0 && <details><summary>{t("Pessoas elegíveis")}</summary>
            <ul>{round.eligible.map(person => <li key={person.id}>{person.name}{person.voted ? " ✓" : ""}</li>)}</ul>
          </details>}
        </section>}
        {deliberation.sourceHref && <section className="delib-block">
          <h2>{t("Origem")}</h2><a href={deliberation.sourceHref}>{t("Abrir mensagem no canal")}</a>
        </section>}
        {!inChannel && c.bootstrap.membership.orgRole === "OWNER" && deliberation.publishedAt && <section className="delib-block">
          <h2>{t("Responsável")}</h2>
          <form onSubmit={event => { event.preventDefault(); void act(() => service.post("/" + deliberation.id + "/transfer",{memberId:transfer})); }}>
            <label className="delib-field">{t("Transferir responsabilidade")}
              <select value={transfer} onChange={event => setTransfer(event.target.value)}>
                <option value="">{c.members.find(member => member.id === deliberation.managedBy)?.displayName ?? deliberation.createdByName}</option>
                {c.members.filter(member => member.id !== deliberation.managedBy && member.status === "ACTIVE" && member.memberType !== "GUEST").map(member =>
                  <option value={member.id} key={member.id}>{member.displayName}</option>)}
              </select>
            </label>
            <button className="delib-secondary" disabled={busy || !transfer}>{t("Confirmar ação")}</button>
          </form>
        </section>}
      </aside>
      </div>

      {error && (
        <p role="alert" className="delib-alert">
          {error}
        </p>
      )}
    </div>
  );
}

function ballotSummary(round: DeliberationRound) {
  const ballot = round.myBallot?.response;
  if (!ballot) return "";
  const selected = ballot.option ? [ballot.option] : ballot.choices ?? ballot.order;
  if (selected) return selected.map((key: string) => round.options.find(option => option.key === key)?.label).join(" · ");
  return round.options.map(option => option.label + " (" + (ballot.scores?.[option.key] ?? ballot.points?.[option.key] ?? 0) + ")").join(" · ");
}
