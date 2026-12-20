import { useState } from "react";
import type { FeatureContext } from "../../feature-contract";
import {
  Block,
  Feedback,
  Form,
  Select,
  Workspace,
  nil,
  str,
  useResource,
  useSave,
  type ProfileDigest,
} from "./shared";

type Pattern = {
  id: string;
  profile: { id: string; title: string };
  title: string;
  measure: {
    indicator: string;
    unit: string;
    initialValue: string;
    targetValue: string;
  };
  version: number;
  occupancy: { members: string[] } | null;
};
export function GoalPatterns({ context: c }: { context: FeatureContext }) {
  const [tick, setTick] = useState(0),
    [id, select] = useState("");
  const profiles = useResource<{ items: ProfileDigest[] }>(
    c,
    c.bootstrap.modules.positions ? "/positions" : null,
    tick,
  );
  const patterns = useResource<{ items: Pattern[] }>(
    c,
    c.bootstrap.modules.positions ? "/goals/patterns" : null,
    tick,
  );
  const periods = useResource<{
    items: { id: string; title: string; archived: boolean }[];
  }>(c, "/goal-periods");
  const selected = patterns.data?.items.find((p) => p.id === id);
  const { save, error, busy } = useSave(c, () => setTick((t) => t + 1));
  const owner = c.bootstrap.membership.orgRole === "OWNER";
  return (
    <Workspace>
      <div className="formal-toolbar">
        <button onClick={() => c.navigate("/goals")}>Voltar a Objetivos</button>
      </div>
      <Feedback
        error={error || profiles.error || patterns.error || periods.error}
        busy={busy}
      />
      {!c.bootstrap.modules.positions ? (
        <Block title="Padrões de metas">
          <p>Ative Cargos para definir padrões a partir de uma ficha.</p>
        </Block>
      ) : (
        <>
          <Block title="Padrões por cargo">
            <Select
              label="Padrão"
              options={[
                ["", "Novo padrão"],
                ...(patterns.data?.items ?? []).map((p): [string, string] => [
                  p.id,
                  p.title + " · " + p.profile.title,
                ]),
              ]}
              value={id}
              onChange={select}
            />
            {owner && (
              <Form
                key={selected?.id + ":" + selected?.version}
                label={selected ? "Salvar nova versão" : "Criar padrão"}
                busy={busy}
                onSubmit={async (form) => {
                  const response = await save<{ id: string }>(
                    "/goals/patterns" + (selected ? "/" + selected.id : ""),
                    {
                      profileId: selected?.profile.id ?? str(form, "profile"),
                      title: str(form, "title"),
                      measure: {
                        indicator: str(form, "indicator"),
                        unit: str(form, "unit"),
                        initialValue: str(form, "initial"),
                        targetValue: str(form, "target"),
                      },
                    },
                    {
                      method: selected ? "PATCH" : "POST",
                      version: selected?.version,
                    },
                  );
                  if (response) select(response.id);
                }}
              >
                {selected ? (
                  <p>
                    Cargo · {selected.profile.title} · versão {selected.version}
                  </p>
                ) : (
                  <Select
                    label="Cargo"
                    name="profile"
                    required
                    options={[
                      ["", "Selecione"],
                      ...(profiles.data?.items ?? [])
                        .filter((p) => !p.archived)
                        .map((p): [string, string] => [p.id, p.title]),
                    ]}
                  />
                )}
                <label>
                  Título
                  <input name="title" required defaultValue={selected?.title} />
                </label>
                <label>
                  Indicador
                  <input
                    name="indicator"
                    required
                    defaultValue={selected?.measure.indicator}
                  />
                </label>
                <label>
                  Unidade de medida
                  <input
                    name="unit"
                    required
                    defaultValue={selected?.measure.unit}
                  />
                </label>
                <label>
                  Valor inicial
                  <input
                    name="initial"
                    type="number"
                    step="any"
                    min={0}
                    required
                    defaultValue={selected?.measure.initialValue ?? "0"}
                  />
                </label>
                <label>
                  Alvo
                  <input
                    name="target"
                    type="number"
                    step="any"
                    min={0}
                    required
                    defaultValue={selected?.measure.targetValue}
                  />
                </label>
              </Form>
            )}
          </Block>
          {selected && owner && (
            <Block title="Criar meta individual a partir do padrão">
              <p>
                A meta recebe uma cópia da versão {selected.version} e continua
                independente quando o padrão mudar.
              </p>
              <Form
                key={selected.id}
                label="Criar meta individual"
                busy={busy}
                onSubmit={async (form) => {
                  const created = await save<{ id: string }>(
                    "/goals/patterns/" + selected.id + "/instantiate",
                    {
                      memberId: str(form, "member"),
                      periodId: str(form, "period"),
                      parentId: nil(form, "parent"),
                      privacy: str(form, "privacy"),
                    },
                  );
                  if (created) c.navigate("/goals/" + created.id);
                }}
              >
                <Select
                  label="Pessoa ocupante"
                  name="member"
                  required
                  options={[
                    ["", "Selecione"],
                    ...(selected.occupancy?.members ?? []).map(
                      (id): [string, string] => [
                        id,
                        c.members.find((m) => m.id === id)?.displayName ??
                          "Pessoa",
                      ],
                    ),
                  ]}
                />
                <Select
                  label="Período"
                  name="period"
                  required
                  options={[
                    ["", "Selecione"],
                    ...(periods.data?.items ?? [])
                      .filter((p) => !p.archived)
                      .map((p): [string, string] => [p.id, p.title]),
                  ]}
                />
                <Select
                  label="Visibilidade"
                  name="privacy"
                  options={[
                    ["PRIVATE", "Privada"],
                    ["PUBLIC", "Organização"],
                  ]}
                />
              </Form>
            </Block>
          )}
        </>
      )}
    </Workspace>
  );
}
