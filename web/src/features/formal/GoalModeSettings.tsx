import { useState } from "react";
import type { FeatureContext } from "../../feature-contract";
import { Block, Feedback, resourcePath } from "./shared";
import { GuidedForm, GuidedPreview } from "./GuidedPreview";
export type GoalModes = {
  cascade: boolean;
  formalUnit: boolean;
  patterns: boolean;
};
const modesHelp = [
  { key: "cascade", label: "Desdobrar objetivos", effect: "Escolher um objetivo superior ao criar ou editar." },
  { key: "formalUnit", label: "Vincular a unidades formais", effect: "Escolher uma unidade do Organograma como contexto do objetivo." },
  { key: "patterns", label: "Criar padrões de meta por cargo", effect: "Reaproveitar uma meta ao atribuí-la a alguém que ocupa uma posição vinculada ao cargo." },
] as const;
export function GoalModeSettings({
  context: c,
  modes,
  refresh,
}: {
  context: FeatureContext;
  modes: GoalModes;
  refresh: () => void;
}) {
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  return (
    <Block title="Formas de vincular objetivos">
      <Feedback error={error} busy={busy} />
      <GuidedForm
        key={JSON.stringify(modes)}
        label="Salvar configuração"
        busy={busy}
        preview={(draft) => {
          const available = modesHelp.filter(({ key }) => draft ? draft.has(key) : modes[key]);
          return <GuidedPreview title="Disponível depois de salvar"
            hint="Os vínculos e padrões já criados continuam disponíveis.">
            {available.length ? <ul className="guided-effects">
              {available.map(({ key, effect }) => <li key={key}>{effect}</li>)}
            </ul> : <p>Foi desativada a criação de novos vínculos e padrões por estas opções.</p>}
          </GuidedPreview>;
        }}
        onSubmit={async (form) => {
          setBusy(true);
          setError("");
          try {
            const path = resourcePath(c, "/administration/settings");
            const { data } = await c.api<{
              version: number;
              settings: Record<string, unknown>;
            }>(path);
            await c.api(path, {
              method: "PUT",
              version: data.version,
              body: {
                settings: {
                  ...data.settings,
                  goalModes: {
                    cascade: form.has("cascade"),
                    formalUnit: form.has("formalUnit"),
                    patterns: form.has("patterns"),
                  },
                },
              },
            });
            refresh();
          } catch (error) {
            setError(
              error instanceof Error
                ? error.message
                : "Não foi possível salvar.",
            );
          } finally {
            setBusy(false);
          }
        }}
      >
        {modesHelp.map(({ key, label }) => <label key={key} className="guided-option">
          <input type="checkbox" name={key} defaultChecked={modes[key]} />{" "}{label}
        </label>)}
      </GuidedForm>
    </Block>
  );
}
