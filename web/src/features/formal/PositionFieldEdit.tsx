import { useState } from "react";
import type { FeatureContext } from "../../feature-contract";
import { Feedback, Form, Select, str, useSave } from "./shared";

type Field = {
  id: string;
  label: string;
  type: string;
  required: boolean;
  options: string[];
};
type Change = { definition: Omit<Field, "id">; clearInvalid: boolean };
type Preview = {
  incompatible: number;
  items: { id: string; title: string; before: unknown; after: unknown }[];
};
const types = [
  ["TEXT", "Texto"],
  ["NUMBER", "Número"],
  ["DATE", "Data"],
  ["CHOICE", "Seleção"],
  ["BOOLEAN", "Sim ou não"],
] as [string, string][];

export function PositionFieldEdit({
  context,
  field,
  refresh,
}: {
  context: FeatureContext;
  field: Field;
  refresh(): void;
}) {
  const [type, setType] = useState(field.type);
  const [review, setReview] = useState<{ change: Change; preview: Preview }>();
  const [notice, setNotice] = useState("");
  const [clear, setClear] = useState(false);
  const { save, busy, error } = useSave(context, refresh);
  const path = "/positions/fields/" + field.id;
  const value = (input: unknown) =>
    input === null ? "Em branco" : String(input);
  return (
    <details>
      <summary>Editar {field.label}</summary>
      <Feedback error={error} busy={busy} />
      {notice && <p role="status">{notice}</p>}
      {review ? (
        <div className="formal-stack">
          <strong>Impacto em {review.preview.items.length} fichas</strong>
          {!!review.preview.items.length && (
            <ul>
              {review.preview.items.map((item) => (
                <li key={item.id}>
                  {item.title} · {value(item.before)} → {value(item.after)}
                </li>
              ))}
            </ul>
          )}
          {!!review.preview.incompatible && (
            <label>
              <input
                type="checkbox"
                checked={clear}
                onChange={(e) => setClear(e.target.checked)}
              />
              Limpar valores incompatíveis nas fichas atuais. Os valores
              anteriores ficam no histórico.
            </label>
          )}
          <div className="formal-actions">
            <button onClick={() => setReview(undefined)}>
              Voltar à propriedade
            </button>
            <button
              className="primary"
              disabled={busy || (!!review.preview.incompatible && !clear)}
              onClick={async () => {
                if (
                  await save(
                    path,
                    { ...review.change, clearInvalid: clear },
                    { method: "PATCH" },
                  )
                ) {
                  setReview(undefined);
                  setNotice("Propriedade atualizada.");
                }
              }}
            >
              Aplicar alteração da propriedade
            </button>
          </div>
        </div>
      ) : (
        <Form
          label="Revisar alteração da propriedade"
          busy={busy}
          onSubmit={async (data) => {
            setClear(false);
            setNotice("");
            const change = {
              definition: {
                label: str(data, "name"),
                type,
                required: data.has("required"),
                options:
                  type === "CHOICE"
                    ? str(data, "options")
                        .split("\n")
                        .map((item) => item.trim())
                        .filter(Boolean)
                    : [],
              },
              clearInvalid: false,
            };
            const preview = await save<Preview>(path + "/preview", change);
            if (preview) setReview({ change, preview });
          }}
        >
          <label>
            Nome
            <input name="name" defaultValue={field.label} required />
          </label>
          <Select
            label="Tipo da propriedade"
            value={type}
            onChange={setType}
            options={types}
          />
          {type === "CHOICE" && (
            <label>
              Opções, uma por linha
              <textarea
                name="options"
                defaultValue={field.options.join("\n")}
                required
              />
            </label>
          )}
          <label>
            <input
              type="checkbox"
              name="required"
              defaultChecked={field.required}
            />{" "}
            Obrigatória para completar a ficha
          </label>
        </Form>
      )}
    </details>
  );
}
