import { useState } from "react";
import type { FeatureContext } from "../../feature-contract";
import { Feedback, Form, str, useSave } from "./shared";

type Level = { id: string; name: string; depth: number };
type Unit = { id: string; name: string; levelId: string };

export function LevelSettings({
  context,
  levels,
  units,
  revision,
  refresh,
}: {
  context: FeatureContext;
  levels: Level[];
  units: Unit[];
  revision: number;
  refresh(): void;
}) {
  const [removing, setRemoving] = useState<string>();
  const [notice, setNotice] = useState("");
  const { save, busy, error } = useSave(context, refresh);
  const freeDepth = Array.from({ length: 16 }, (_, n) => n).find(
    (n) => !levels.some((l) => l.depth === n),
  );
  async function move(index: number, direction: number) {
    const ids = levels.map((l) => l.id);
    [ids[index], ids[index + direction]] = [ids[index + direction], ids[index]];
    if (await save("/organogram/levels/order", { ids }, { version: revision }))
      setNotice("Ordem dos níveis atualizada.");
  }
  return (
    <section aria-label="Níveis do organograma" className="formal-stack">
      <Feedback error={error} busy={busy} />
      {notice && <p role="status">{notice}</p>}
      {freeDepth !== undefined && (
        <Form
          label="Criar nível"
          busy={busy}
          onSubmit={async (form) => {
            if (
              await save("/organogram/levels", {
                name: str(form, "name"),
                depth: Number(str(form, "depth")),
              })
            )
              setNotice("Nível criado.");
          }}
        >
          <label>
            Nome do nível
            <input name="name" required maxLength={180} />
          </label>
          <label>
            Ordem (começa em 0)
            <input
              name="depth"
              type="number"
              required
              min={0}
              max={15}
              defaultValue={freeDepth}
            />
          </label>
        </Form>
      )}
      {levels.map((level, index) => {
        const linked = units.filter((unit) => unit.levelId === level.id);
        return (
          <div className="formal-stack" key={level.id}>
            <Form
              key={level.name}
              label={"Renomear " + level.name}
              busy={busy}
              onSubmit={(form) =>
                void save(
                  "/organogram/levels/" + level.id,
                  { name: str(form, "name"), depth: level.depth },
                  { method: "PATCH", version: revision },
                )
              }
            >
              <label>
                Nível {level.depth}
                <input name="name" required defaultValue={level.name} />
              </label>
            </Form>
            <div className="formal-actions">
              <button
                aria-label={"Subir " + level.name}
                disabled={!index || busy}
                onClick={() => void move(index, -1)}
              >
                Subir
              </button>
              <button
                aria-label={"Descer " + level.name}
                disabled={index === levels.length - 1 || busy}
                onClick={() => void move(index, 1)}
              >
                Descer
              </button>
              <button
                aria-label={"Revisar remoção de " + level.name}
                onClick={() =>
                  setRemoving(removing === level.id ? undefined : level.id)
                }
              >
                Revisar remoção
              </button>
            </div>
            {removing === level.id && (
              <div role="status">
                {linked.length ? (
                  <>
                    <p>
                      Mova as unidades que usam este nível antes de removê-lo.
                    </p>
                    <ul>
                      {linked.map((unit) => (
                        <li key={unit.id}>{unit.name}</li>
                      ))}
                    </ul>
                  </>
                ) : (
                  <>
                    <p>Nenhuma unidade usa este nível.</p>
                    <button
                      disabled={busy}
                      onClick={async () => {
                        if (
                          await save(
                            "/organogram/levels/" + level.id,
                            undefined,
                            { method: "DELETE", version: revision },
                          )
                        ) {
                          setRemoving(undefined);
                          setNotice("Nível removido.");
                        }
                      }}
                    >
                      Remover nível {level.name}
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}
