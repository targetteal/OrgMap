import { useState } from "react";
import type { FeatureContext } from "../../feature-contract";
import type { MemberProfileRelation } from "../../member-hierarchy";
import {
  Feedback,
  Form,
  Select,
  nil,
  str,
  useResource,
  useSave,
} from "./shared";

type Seat = {
  id: string;
  label: string;
  memberId: string | null;
  memberName: string | null;
  reportsTo: string | null;
};
type Goal = { id: string; title: string; ownerId: string; ownerType: string };
type Entry = {
  id: string;
  startsAt: string;
  endsAt: string | null;
  displayName: string;
};
type Action = { memberId: string | null; source?: Seat; effectiveAt?: string };

export function OccupancyChange({
  context,
  seat,
  positions,
  goals,
  revision,
  refresh,
}: {
  context: FeatureContext;
  seat: Seat;
  positions: Seat[];
  goals: Goal[];
  revision: number;
  refresh(): void;
}) {
  const [review, setReview] = useState<Action | null>(null);
  const [success, setSuccess] = useState("");
  const timeline = useResource<{ items: Entry[] }>(
    context,
    "/organogram/positions/" + seat.id + "/occupancies",
    revision,
  );
  const directory = useResource<{ items: MemberProfileRelation[] }>(
    context,
    review ? "/administration/profiles" : null,
  );
  const { busy, error, save } = useSave(context, refresh);
  const members = context.members.filter(
    (m) => m.status === "ACTIVE" && m.memberType !== "GUEST",
  );
  const label = (id: string | null) =>
    members.find((m) => m.id === id)?.displayName ?? "Vaga";
  const possibleSources = positions.filter(
    (p) => p.id !== seat.id && p.memberId,
  );
  const relatedGoals = review
    ? goals.filter(
        (g) =>
          g.ownerType === "MEMBER" &&
          [review.memberId, seat.memberId].includes(g.ownerId),
      )
    : [];
  const directoryLead = directory.data?.items.find(
    (p) => p.value.memberId === review?.memberId,
  )?.value.managerId;
  const formalLead = positions.find((p) => p.id === seat.reportsTo);
  const date = (value: string) =>
    new Date(value).toLocaleString("pt-BR", {
      dateStyle: "short",
      timeStyle: "short",
    });
  function plan(form: FormData, transfer = false) {
    const start = str(form, "effectiveAt");
    const source = transfer
      ? possibleSources.find((p) => p.id === str(form, "source"))
      : undefined;
    if (transfer && !source) return;
    setSuccess("");
    setReview({
      memberId: source?.memberId ?? nil(form, "memberId"),
      source,
      effectiveAt: start ? new Date(start).toISOString() : undefined,
    });
  }
  const dateInput = (
    <label>
      Data e hora efetivas
      <input type="datetime-local" name="effectiveAt" />
    </label>
  );
  return (
    <div className="formal-stack">
      <Feedback error={error} busy={busy} />
      {success && <p role="status">{success}</p>}
      {review ? (
        <section
          className="formal-block"
          aria-label="Revisar efeitos da ocupação"
        >
          <h3>Revisar efeitos da ocupação</h3>
          <p>
            {seat.label}: {label(seat.memberId)} → {label(review.memberId)}
          </p>
          {review.source && <p>{review.source.label} passa a ficar vaga.</p>}
          <p>
            Vigência{" "}
            {review.effectiveAt ? date(review.effectiveAt) : "imediata"}.
          </p>
          <p>
            {positions.filter((p) => p.reportsTo === seat.id).length} posições
            reportam diretamente a esta posição.
          </p>
          {directoryLead && (
            <p>
              Reporta formalmente a{" "}
              {formalLead?.memberName ?? "uma posição sem ocupante"}. Gestão no
              diretório: {label(directoryLead)}.
              {directoryLead !== formalLead?.memberId &&
                " Os registros divergem."}
            </p>
          )}
          {!!relatedGoals.length && (
            <>
              <p>Objetivos individuais visíveis para revisar:</p>
              <ul>
                {relatedGoals.map((g) => (
                  <li key={g.id}>
                    <a href={"/goals/" + g.id}>{g.title}</a>
                  </li>
                ))}
              </ul>
            </>
          )}
          <div className="formal-actions">
            <button type="button" onClick={() => setReview(null)}>
              Voltar à edição
            </button>
            <button
              type="button"
              className="primary"
              disabled={busy}
              onClick={async () => {
                const path =
                  "/organogram/positions/" +
                  seat.id +
                  (review.source ? "/transfer" : "/occupancy");
                const result = await save(
                  path,
                  {
                    ...(review.source
                      ? { source: review.source.id }
                      : { memberId: review.memberId }),
                    ...(review.effectiveAt
                      ? { effectiveAt: review.effectiveAt }
                      : {}),
                  },
                  { version: revision },
                );
                if (result) {
                  setSuccess(
                    review.effectiveAt
                      ? "Movimentação agendada."
                      : "Ocupação atualizada.",
                  );
                  setReview(null);
                }
              }}
            >
              Confirmar movimentação
            </button>
          </div>
        </section>
      ) : (
        <>
          <Form label="Revisar ocupação" onSubmit={(form) => plan(form)}>
            <Select
              label="Pessoa ocupante"
              name="memberId"
              initial={seat.memberId ?? ""}
              options={[
                ["", "Vaga"],
                ...members.map((m): [string, string] => [m.id, m.displayName]),
              ]}
            />
            {dateInput}
          </Form>
          {!!possibleSources.length && (
            <details>
              <summary>Transferir ocupante de outra posição</summary>
              <Form
                label="Revisar transferência"
                onSubmit={(form) => plan(form, true)}
              >
                <Select
                  label="Posição de origem"
                  name="source"
                  required
                  options={[
                    ["", "Selecione"],
                    ...possibleSources.map((p): [string, string] => [
                      p.id,
                      (p.memberName ?? "") + " · " + p.label,
                    ]),
                  ]}
                />
                {dateInput}
              </Form>
            </details>
          )}
        </>
      )}
      <details>
        <summary>Histórico e movimentações previstas</summary>
        <Feedback error={timeline.error} />
        {timeline.data?.items.length ? (
          <ul>
            {timeline.data.items.map((item) => (
              <li key={item.id}>
                {item.displayName} · {date(item.startsAt)}
                {item.endsAt ? " até " + date(item.endsAt) : " em diante"}
                {Date.parse(item.startsAt) > Date.now() ? " · prevista" : ""}
              </li>
            ))}
          </ul>
        ) : (
          <p>Nenhuma ocupação registrada.</p>
        )}
      </details>
    </div>
  );
}
