import { useState, type ReactNode } from "react";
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
type Proposal = {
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
  const [current, select] = useState("");
  const [draft, setDraft] = useState<
    { id: number; kind: "unit" | "position" }[]
  >([{ id: 1, kind: "position" }]);
  const governance = c.bootstrap.modules.governance === true;
  const list = useResource<{ items: ScenarioList[] }>(
    c,
    governance ? "/organogram/scenarios" : null,
    tick,
  );
  const item = useResource<Scenario>(
    c,
    current ? "/organogram/scenarios/" + current : null,
    tick,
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
  return (
    <Block title="Cenários futuros">
      <Feedback error={error || list.error || item.error} busy={busy} />
      {!governance ? (
        <p>
          Ative Governança para preparar e consultar cenários vinculados a
          propostas.
        </p>
      ) : (
        <>
          {model.capabilities.manage &&
            (units.length > 0 || seats.length > 0) && (
              <details>
                <summary>Planejar uma mudança</summary>
                <Form
                  label="Criar cenário e proposta"
                  busy={busy}
                  onSubmit={async (form) => {
                    const move = (field: string, id: number) => {
                      const value = str(form, field + id);
                      return value === preserve ? undefined : value || null;
                    };
                    const data = {
                      label: str(form, "label"),
                      plannedFor: str(form, "plannedFor"),
                      circleId: str(form, "circle"),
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
                    if (result) select(result.id);
                  }}
                >
                  <div className="formal-toolbar">
                    <label>
                      Nome do cenário
                      <input name="label" maxLength={180} required />
                    </label>
                    <label>
                      Data prevista
                      <input name="plannedFor" type="date" required />
                    </label>
                    <Select
                      label="Círculo que decide"
                      name="circle"
                      required
                      options={[["", "Selecione"], ...circles]}
                    />
                  </div>
                  <label>
                    Motivo da proposta
                    <textarea name="reason" required maxLength={1000} />
                  </label>
                  {draft.map(({ id, kind }, index) => (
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
                                    ...row,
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
                          name={"target" + id}
                          required
                          options={[
                            ["", "Selecione"],
                            ...(kind === "unit" ? units : seats),
                          ]}
                        />
                        <label>
                          Novo nome ou título
                          <input
                            name={"name" + id}
                            maxLength={180}
                            placeholder="Preservar atual"
                          />
                        </label>
                        {kind === "position" && (
                          <Select
                            label="Unidade de destino"
                            name={"unit" + id}
                            options={[[preserve, "Preservar atual"], ...units]}
                          />
                        )}
                        <Select
                          label={
                            kind === "unit" ? "Unidade superior" : "Reporte"
                          }
                          name={"parent" + id}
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
                </Form>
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
                <ProposalStatus
                  row={scenario.proposal}
                  applied={scenario.data.appliedAt}
                />
                <button
                  onClick={() =>
                    c.navigate("/structure/proposals/" + scenario.proposal.id)
                  }
                >
                  Abrir proposta em Governança
                </button>
              </div>
              {!scenario.data.appliedAt && scenario.stale && (
                <p>
                  O mapa vigente mudou. Prepare um novo cenário a partir da
                  revisão atual.
                </p>
              )}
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
                !scenario.stale &&
                scenario.proposal.revision === 1 &&
                scenario.proposal.verdict === "ADOPT" &&
                scenario.proposal.applyState === "APPLIED" && (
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
      )}
    </Block>
  );
}
