import { useState } from "react";
import type { FeatureContext } from "../../feature-contract";
import { Block, Feedback, Form, resourcePath } from "./shared";
export type GoalModes = {
  cascade: boolean;
  formalUnit: boolean;
  patterns: boolean;
};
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
      <Form
        key={JSON.stringify(modes)}
        label="Salvar configuração"
        busy={busy}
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
        <label>
          <input
            type="checkbox"
            name="cascade"
            defaultChecked={modes.cascade}
          />{" "}
          Desdobrar objetivos
        </label>
        <label>
          <input
            type="checkbox"
            name="formalUnit"
            defaultChecked={modes.formalUnit}
          />{" "}
          Vincular a unidades formais
        </label>
        <label>
          <input
            type="checkbox"
            name="patterns"
            defaultChecked={modes.patterns}
          />{" "}
          Criar padrões de meta por cargo
        </label>
        <p>
          As relações existentes continuam disponíveis. A configuração vale para
          novos vínculos e padrões.
        </p>
      </Form>
    </Block>
  );
}
