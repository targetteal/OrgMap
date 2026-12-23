import { showDecision } from "./Decisions";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { FeatureContext } from "../../feature-contract";
import {
  Block,
  Feedback,
  Form,
  Select,
  nil,
  str,
  useResource,
  useSave,
  type OrganogramData,
} from "./shared";

type Frame = Pick<
  OrganogramData,
  "revision" | "positions" | "units" | "levels"
>;
type ApprovalRule = {
  id: string; version: number; refId: string; scopeId: string | null;
  enforceScenario?: boolean; enforceTransfer?: boolean; subject: string;
};
type ReviewDirectory = {
  canManage: boolean;
  rules: ApprovalRule[];
  refs: { id: string; name: string; people: { id: string; name: string }[] }[];
};
type Proposal = {
  mayApply?: boolean;
  structural?: boolean;
  id: string;
  state: string;
  revision: number;
  verdict: string | null;
  applyState: string;
};
type ScenarioList = {
  id: string;
  label: string;
  plannedFor: string;
  appliedAt?: string;
  proposal: Proposal;
};
type Scenario = {
  id: string;
  label: string;
  stale: boolean;
  previous?: { id: string; label: string };
  proposal: Proposal;
  data: {
    plannedFor: string;
    appliedAt?: string;
    before: Frame;
    after: Frame;
    changes: { units: string[]; positions: string[] };
  };
};
function ProposalStatus({ row, applied }: { row: Proposal; applied?: string }) {
  if (row.structural && !applied) return <span>{({
    OPEN: "Aguardando aprovação", BLOCKED: "Com objeção", CANCELLED: "Cancelado",
    CHANGED: "Responsabilidade alterada", READY: "Aprovado · pronto para aplicar",
  } as Record<string,string>)[row.state] ?? "Em análise"}</span>;
  const label = applied
    ? "Aplicado ao mapa"
    : row.revision !== 1
      ? "Proposta em uma revisão diferente"
      : row.applyState === "APPLIED" && row.verdict === "ADOPT"
        ? "Consentimento registrado"
        : row.verdict === "ADOPT"
          ? "Adotado · pendente em Governança"
          : row.verdict === "REVIEW_REQUIRED"
            ? "Revisão necessária"
            : row.state === "DRAFT"
              ? "Rascunho"
              : row.state === "REVIEW"
                ? "Em decisão"
                : row.state === "ESCALATED"
                  ? "Escalado"
                  : "Decisão registrada";
  return <span>{label}</span>;
}
function ScenarioMap({
  frame,
  changed,
}: {
  frame: Frame;
  changed: Scenario["data"]["changes"];
}) {
  const [selection, select] = useState("");
  const unit = frame.units.find((row) => row.id === selection);
  function branch(parent: string | null): ReactNode {
    return frame.units
      .filter((row) => row.parentId === parent)
      .map((row) => (
        <div className="formal-branch" key={row.id}>
          <button
            aria-pressed={selection === row.id}
            onClick={() => select(row.id)}
          >
            {row.name}
            {changed.units.includes(row.id) ? " · proposta de mudança" : ""}
          </button>
          {branch(row.id)}
        </div>
      ));
  }
  return (
    <div className="formal-columns">
      <div className="formal-stack" aria-label="Unidades do cenário">
        {branch(null)}
      </div>
      {unit && (
        <div className="formal-stack">
          <h3>{unit.name}</h3>
          {frame.positions
            .filter((row) => row.unitId === unit.id)
            .map((row) => {
              const manager = frame.positions.find(
                (item) => item.id === row.reportsTo,
              );
              return (
                <article className="formal-card" key={row.id}>
                  <strong>{row.label}</strong>
                  {changed.positions.includes(row.id) &&
                    " · proposta de mudança"}
                  <p>
                    {row.memberName ?? "Vaga"}
                    {manager ? " · Reporta para " + manager.label : ""}
                  </p>
                </article>
              );
            })}
        </div>
      )}
    </div>
  );
}
function ScenarioComparison({ scenario, model }: { scenario: Scenario; model: Frame }) {
  const { before, after, changes, appliedAt } = scenario.data;
  const frames = [
    { title: "Na elaboração", frame: before },
    { title: appliedAt ? "Após aplicar" : "Com a proposta", frame: after },
    ...(scenario.stale && !appliedAt ? [{ title: "No mapa hoje", frame: model }] : []),
  ];
  function describe(frame: Frame, id: string, kind: "unit" | "position") {
    const team = (key: string | null) => !key ? "Topo da estrutura" :
      frame.units.find(row => row.id === key)?.name ?? "Unidade indisponível";
    if (kind === "unit") {
      const row = frame.units.find(u => u.id === id);
      return row ? <><strong>{row.name}</strong><span>{row.parentId ? "Vinculada a " : ""}{team(row.parentId)}</span></> : "Unidade removida";
    }
    const row = frame.positions.find(p => p.id === id);
    if (!row) return "Posição removida";
    const manager = frame.positions.find(p => p.id === row.reportsTo);
    return <><strong>{row.label}</strong><span>{team(row.unitId)}</span>
      <span>{manager ? "Reporta para " + manager.label : "Sem reporte formal"}</span></>;
  }
  const entries = [
    ...changes.units.map(id => ({ kind: "unit" as const, id })),
    ...changes.positions.map(id => ({ kind: "position" as const, id })),
  ];
  return <section className="scenario-comparison" aria-label="Efeito da mudança">
    {entries.map(({ id, kind }) => <div key={kind + id}>
      {frames.map(({ title, frame }) => <div key={title}>
        <small>{title}</small>{describe(frame, id, kind)}
      </div>)}
    </div>)}
  </section>;
}

type Change = {
  id: number;
  kind: "position" | "unit";
  target?: string;
  name?: string;
  parent?: string;
  unit?: string;
};

function copyChanges({ before, after, changes }: Scenario["data"]): Change[] {
  const rows: Change[] = [];
  for (const id of changes.units) {
    const old = before.units.find(u => u.id === id);
    const next = after.units.find(u => u.id === id);
    if (old && next) rows.push({ id: rows.length + 1, kind: "unit", target: id,
      name: old.name !== next.name ? next.name : undefined,
      parent: old.parentId !== next.parentId ? next.parentId ?? "" : undefined });
  }
  for (const id of changes.positions) {
    const old = before.positions.find(p => p.id === id);
    const next = after.positions.find(p => p.id === id);
    if (old && next) rows.push({ id: rows.length + 1, kind: "position", target: id,
      name: old.label !== next.label ? next.label : undefined,
      parent: old.reportsTo !== next.reportsTo ? next.reportsTo ?? "" : undefined,
      unit: old.unitId !== next.unitId ? next.unitId : undefined });
  }
  return rows;
}
export function OrganogramScenarios({
  context: c,
  model,
  tick,
  refresh,
}: {
  context: FeatureContext;
  model: OrganogramData;
  tick: number;
  refresh: () => void;
}) {
  const requested = new URL(c.path, "http://local").searchParams.get("scenario") ?? "";
  const [current, select] = useState(requested);
  useEffect(() => { if (requested) select(requested); }, [requested]);
  const [changes, setChanges] = useState<FormData>();
  const [round, reload] = useState(0);
  useEffect(() => {
    const update = () => reload(t => t + 1);
    window.addEventListener("orgmap-decision-change", update);
    window.addEventListener("focus", update);
    return () => {
      window.removeEventListener("orgmap-decision-change", update);
      window.removeEventListener("focus", update);
    };
  }, []);
  const editor = useRef<HTMLDetailsElement>(null);
  const [dirty, setDirty] = useState(false);
  const [origin, setOrigin] = useState<Scenario>();
  const [draft, setDraft] = useState<Change[]>([{ id: 1, kind: "position" }]);
  function reset() {
    setOrigin(undefined);
    setChanges(undefined);
    setDraft([{ id: 1, kind: "position" }]);
    setDirty(false);
    if (editor.current) {
      editor.current.querySelector("form")?.reset();
      editor.current.open = false;
    }
  }
  const governance = c.bootstrap.modules.governance === true;
  const list = useResource<{ items: ScenarioList[] }>(
    c,
    "/organogram/scenarios",
    tick + round,
  );
  const item = useResource<Scenario>(
    c,
    current ? "/organogram/scenarios/" + current : null,
    tick + round,
  );
  const { save, busy, error } = useSave(c, refresh);
  const units = model.units.map((u): [string, string] => [u.id, u.name]);
  const seats = model.positions.map((p): [string, string] => [
    p.id,
    p.label + " · " + (model.units.find((u) => u.id === p.unitId)?.name ?? ""),
  ]);
  const circles = c.structure.nodes
    .filter((node) => node.kind === "CIRCLE")
    .map((node): [string, string] => [node.entityId, node.name]);
  const scenario = item.data;
  const preserve = "@keep";
  const review = useResource<ReviewDirectory>(c, !governance && model.capabilities.manage ? "/structure-decisions" : null, tick + round);
  const policy = review.data?.rules.find(r => r.enforceScenario);
  const ref = (rule: ApprovalRule) => review.data?.refs.find(x => x.id === rule.refId);
  function affected(form?: FormData) {
    const ids = new Set<string>();
    for (const row of draft) {
      if (row.kind !== "unit") continue;
      const id = form?.get("target" + row.id) ?? row.target;
      const to = form?.get("parent" + row.id) ?? row.parent ?? preserve;
      if (typeof id === "string" && to !== preserve && (to || null) !== model.units.find(u => u.id === id)?.parentId) ids.add(id);
    }
    return (review.data?.rules ?? []).filter(r => r.enforceScenario || (r.enforceTransfer && r.scopeId && ids.has(r.scopeId)));
  }
  const approvalRules = affected(changes);
  const vacant = approvalRules.some(rule => !ref(rule)?.people.length);
  return (
    <Block title="Cenários futuros">
      <Feedback error={error || list.error || item.error} busy={busy} />
      {!governance && model.capabilities.manage && <section className="scenario-comparison">
        <div className="scenario-policy"><div>
          <small>Quem aprova as mudanças no mapa</small>
          <strong>{policy ? ref(policy)?.name : "Defina a função responsável pelos cenários"}</strong>
          <span>{policy ? ref(policy)?.people.map(p => p.name).join(", ") || "Preencha a função vaga antes de enviar." :
            "A aprovação acompanha a função quando a pessoa muda. Nenhuma chefia é escolhida automaticamente."}</span>
          {review.error && <p role="alert">Não foi possível consultar as responsabilidades.</p>}
          </div>
          {review.data?.canManage ? <button type="button" onClick={() => showDecision({ view: "rule", scenario: true, item: policy?.id })}>
            {policy ? "Editar responsabilidade" : "Definir quem aprova"}
          </button> : !policy && review.data && <p>Peça à administração para definir quem aprova.</p>}
        </div>
      </section>}
        <>
          {model.capabilities.manage && (governance || policy) &&
            (units.length > 0 || seats.length > 0) && (
              <details ref={editor}>
                <summary>{origin ? "Preparar nova versão" : "Planejar uma mudança"}</summary>
                {origin && <p>Partimos de “{origin.label}”. Confira os destinos no mapa atual e escolha uma nova data. A discussão anterior ficará na proposta de origem. Esta versão exige nova decisão.</p>}
                <Form
                  key={origin?.id ?? "new"}
                  onChange={(form) => { setDirty(true); setChanges(form); }}
                  id="scenario-plan"
                  busy={busy}
                  onSubmit={async (form) => {
                    const move = (field: string, id: number) => {
                      const value = str(form, field + id);
                      return value === preserve ? undefined : value || null;
                    };
                    const data = {
                      previousScenarioId: origin?.id,
                      label: str(form, "label"),
                      plannedFor: str(form, "plannedFor"),
                      ...(governance ? { circleId: str(form, "circle") } : {
                        approvals: affected(form).map(rule => ({
                          id: rule.id, version: rule.version, members: ref(rule)?.people.map(p => p.id) ?? [],
                        })),
                      }),
                      reason: str(form, "reason"),
                      units: draft
                        .filter((x) => x.kind === "unit")
                        .map((x) => ({
                          id: str(form, "target" + x.id),
                          name: nil(form, "name" + x.id) ?? undefined,
                          parentId: move("parent", x.id),
                        })),
                      positions: draft
                        .filter((x) => x.kind === "position")
                        .map((x) => ({
                          id: str(form, "target" + x.id),
                          label: nil(form, "name" + x.id) ?? undefined,
                          unitId: move("unit", x.id) ?? undefined,
                          reportsTo: move("parent", x.id),
                        })),
                    };
                    const result = await save<{ id: string }>(
                      "/organogram/scenarios",
                      data,
                      { version: Number(model.revision) },
                    );
                    if (result) { reset(); select(result.id); }
                  }}
                >
                  <div className="formal-toolbar">
                    <label>
                      Nome do cenário
                      <input name="label" defaultValue={origin ? (origin.label.slice(0, 155) + " · nova versão") : ""} maxLength={180} required />
                    </label>
                    <label>
                      Data prevista
                      <input name="plannedFor" type="date" required />
                    </label>
                    {governance && <Select
                      label="Círculo que decide"
                      name="circle"
                      required
                      options={[["", "Selecione"], ...circles]}
                    />}
                  </div>
                  <p>A data serve para o planejamento. Depois da aprovação, quem administra o organograma precisa aplicar a mudança.</p>
                  <label>
                    Motivo da proposta
                    <textarea name="reason" required maxLength={1000} />
                  </label>
                  {draft.map(({ id, kind, ...defaults }, index) => (
                    <div className="formal-card formal-stack" key={id}>
                      <strong>Mudança {index + 1}</strong>
                      <Select
                        label="Elemento"
                        options={[
                          ["position", "Posição"],
                          ["unit", "Unidade"],
                        ]}
                        value={kind}
                        onChange={(value) =>
                          setDraft(
                            draft.map((row) =>
                              row.id === id
                                ? {
                                    id,
                                    kind:
                                      value === "unit" ? "unit" : "position",
                                  }
                                : row,
                            ),
                          )
                        }
                      />
                      <div className="formal-toolbar" key={kind}>
                        <Select
                          label={
                            kind === "unit" ? "Unidade atual" : "Posição atual"
                          }
                          name={"target" + id} initial={defaults.target}
                          required
                          options={[
                            ["", "Selecione"],
                            ...(kind === "unit" ? units : seats),
                          ]}
                        />
                        <label>
                          Novo nome ou título
                          <input
                            name={"name" + id} defaultValue={defaults.name}
                            maxLength={180}
                            placeholder="Preservar atual"
                          />
                        </label>
                        {kind === "position" && (
                          <Select
                            label="Unidade de destino"
                            name={"unit" + id} initial={defaults.unit}
                            options={[[preserve, "Preservar atual"], ...units]}
                          />
                        )}
                        <Select
                          label={
                            kind === "unit" ? "Unidade superior" : "Reporte"
                          }
                          name={"parent" + id} initial={defaults.parent}
                          options={[
                            [preserve, "Preservar atual"],
                            [
                              "",
                              kind === "unit"
                                ? "Mover para a raiz"
                                : "Sem reporte",
                            ],
                            ...(kind === "unit" ? units : seats),
                          ]}
                        />
                      </div>
                      {draft.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setDraft(draft.filter((row) => row.id !== id))
                          }
                        >
                          Remover mudança {index + 1}
                        </button>
                      )}
                    </div>
                  ))}
                  {draft.length < 30 && (
                    <button
                      type="button"
                      onClick={() =>
                        setDraft([
                          ...draft,
                          {
                            kind: "position",
                            id: Math.max(...draft.map((x) => x.id)) + 1,
                          },
                        ])
                      }
                    >
                      Adicionar mudança
                    </button>
                  )}
                  {!governance && <div className="scenario-comparison">
                    {approvalRules.map(rule => <div key={rule.id}><div>
                      <small>{rule.subject}</small>
                      <strong>{ref(rule)?.name}</strong>
                      <span>{ref(rule)?.people.map(p => p.name).join(", ") || "Sem ocupante"}</span>
                    </div></div>)}
                    {vacant && <p role="alert">Preencha a função vaga no mapa antes de enviar.</p>}
                  </div>}
                  <button className="primary" disabled={busy || (!governance && vacant)}>
                    {governance ? "Criar cenário e proposta" : "Enviar cenário para aprovação"}
                  </button>
                </Form>
                {(origin || dirty) && <button disabled={busy} type="button" onClick={reset}>Descartar rascunho</button>}
              </details>
            )}
          <Select
            label="Cenário"
            options={[
              ["", "Selecione"],
              ...(list.data?.items ?? []).map((s): [string, string] => [
                s.id,
                s.label + " · " + s.plannedFor,
              ]),
            ]}
            value={current}
            onChange={select}
          />
          {scenario && (
            <>
              <div className="formal-row">
                <strong>{scenario.label}</strong>
                <time dateTime={scenario.data.plannedFor}>
                  {scenario.data.plannedFor}
                </time>
                {!scenario.data.appliedAt && scenario.stale
                  ? <span>Desatualizado · nova versão necessária</span>
                  : <ProposalStatus row={scenario.proposal} applied={scenario.data.appliedAt} />}
                {scenario.proposal.structural ? (
                  <button onClick={() => showDecision({ view: "detail", item: scenario.proposal.id })}>Acompanhar aprovação</button>
                ) : <button
                  onClick={() =>
                    c.navigate("/structure/proposals/" + scenario.proposal.id)
                  }
                >
                  Abrir proposta em Governança
                </button>}
              </div>
              {!scenario.data.appliedAt && scenario.stale && (
                <p>
                  O mapa vigente mudou. Prepare um novo cenário a partir da
                  revisão atual.
                </p>
              )}
              <ScenarioComparison scenario={scenario} model={model} />
              <div className="formal-row">
                {scenario.previous && <button type="button" onClick={() => select(scenario.previous!.id)}>
                  Ver cenário de origem · {scenario.previous.label}
                </button>}
                {model.capabilities.manage && !scenario.data.appliedAt && !origin && !dirty &&
                  <button type="button" disabled={busy} onClick={() => {
                    setDraft(copyChanges(scenario.data));
                    setOrigin(scenario);
                    setChanges(undefined);
                    if (editor.current) editor.current.open = true;
                    requestAnimationFrame(() => {
                      editor.current?.scrollIntoView({ block: "center" });
                      editor.current?.querySelector<HTMLInputElement>('input[name="label"]')?.focus();
                    });
                  }}>Preparar nova versão</button>}
              </div>
              <details open>
                <summary>Mapa proposto</summary>
                <ScenarioMap
                  frame={scenario.data.after}
                  changed={scenario.data.changes}
                />
              </details>
              <details>
                <summary>Mapa na data de elaboração</summary>
                <ScenarioMap
                  frame={scenario.data.before}
                  changed={{ units: [], positions: [] }}
                />
              </details>
              {model.capabilities.manage &&
                !scenario.data.appliedAt &&
                !scenario.stale && !(governance && scenario.proposal.structural) &&
                scenario.proposal.revision === 1 &&
                scenario.proposal.verdict === "ADOPT" &&
                (scenario.proposal.structural
                  ? scenario.proposal.mayApply && scenario.proposal.state === "READY"
                  : scenario.proposal.applyState === "APPLIED") && (
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() =>
                      void save(
                        "/organogram/scenarios/" + scenario.id + "/apply",
                        {},
                      )
                    }
                  >
                    Aplicar cenário ao mapa vigente
                  </button>
                )}
            </>
          )}
        </>
    </Block>
  );
}
