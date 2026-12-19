import { useEffect, useRef, useState } from "react";
import type { FeatureContext } from "../../feature-contract";
import {
  organizationContext,
  type OrganizationContext,
  type ContextUpdate,
  type Declaration,
} from "./transport";

const names: Record<Declaration, string> = {
  unknown: "Sem método declarado",
  hierarchy: "Hierarquia",
  o2: "Organizações Orgânicas (O2)",
  holacracy: "Holacracia",
  sociocracy: "Sociocracia",
  hybrid: "Modelo híbrido",
};

export function ContextPanel({ c }: { c: FeatureContext }) {
  const [data, setData] = useState<OrganizationContext>();
  const [editing, setEditing] = useState<"practice" | "declaration" | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const active = useRef<AbortController | null>(null);
  const box = useRef<HTMLDivElement>(null);

  async function load(update?: ContextUpdate) {
    active.current?.abort();
    const ac = new AbortController();
    active.current = ac;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await organizationContext(c, ac.signal, update);
      if (ac.signal.aborted) return;
      setData(result);
      setEditing(null);
      if (update)
        setNotice(
          "practice" in update
            ? result.practice
              ? "Relato privado salvo."
              : "Relato privado removido."
            : "Declaração compartilhada atualizada.",
        );
      if (box.current) box.current.scrollTop = 0;
    } catch (e) {
      if (!ac.signal.aborted)
        setError(
          e instanceof Error && !(e instanceof TypeError)
            ? e.message
            : "Não foi possível conectar ao OrgMap.",
        );
    } finally {
      if (!ac.signal.aborted) setBusy(false);
    }
  }
  // The parent remounts this panel on every change to the authenticated focus.
  useEffect(() => {
    void load();
    return () => active.current?.abort();
  }, []);
  function edit(target: typeof editing) {
    setEditing(target);
    setError("");
    setNotice("");
    if (box.current) box.current.scrollTop = 0;
  }
  return (
    <div
      role="region"
      aria-label="Contexto da organização"
      ref={box}
      className="lu-log lu-context"
      aria-busy={busy}
    >
      {error && (
        <div role="alert">
          {error}{" "}
          <button type="button" disabled={busy} onClick={() => void load()}>
            Recarregar
          </button>
        </div>
      )}
      {(busy || notice) && (
        <p role="status">
          {busy ? (data ? "Atualizando…" : "Consultando contexto…") : notice}
        </p>
      )}
      {data && (
        <>
          <strong>{data.circle}</strong>
          {editing ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (busy) return;
                const form = e.currentTarget;
                const text = form.querySelector("textarea")!.value.trim();
                const base = {
                  circleId: data.circleId,
                  revision: data.revision,
                };
                if (editing === "practice")
                  void load({ ...base, practice: text });
                else if (data.canManage)
                  void load({
                    ...base,
                    declared: form.querySelector("select")!
                      .value as Declaration,
                    agreement: text,
                  });
              }}
            >
              {editing === "declaration" && (
                <label>
                  Método declarado
                  <select
                    autoFocus
                    defaultValue={data.declared}
                    disabled={busy}
                  >
                    {Object.entries(names).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                {editing === "practice" ? "Meu relato privado" : "Acordo local"}
                <textarea
                  autoFocus={editing === "practice"}
                  rows={4}
                  maxLength={600}
                  disabled={busy}
                  defaultValue={
                    editing === "practice" ? data.practice : data.agreement
                  }
                />
              </label>
              <p>
                {editing === "practice"
                  ? "Só você vê este relato no OrgMap. A Lume o envia ao modelo ao conversar neste círculo. Limpar e salvar remove o relato do contexto. Conversas anteriores permanecem no histórico."
                  : "Visível a quem usa a Lume neste círculo. A declaração não altera permissões nem configura o processo."}
              </p>
              <button className="lu-save" disabled={busy} type="submit">
                {editing === "practice" ? "Salvar relato" : "Salvar declaração"}
              </button>
              <button type="button" disabled={busy} onClick={() => edit(null)}>
                Cancelar
              </button>
            </form>
          ) : (
            <>
              <p>
                {data.access}
                <br />
                {data.participant
                  ? "Participação habilitada para propostas"
                  : "Sem participação habilitada para propostas"}
              </p>
              <section>
                <b>Declarada</b>
                <p>
                  {names[data.declared]}
                  {data.agreement && " · " + data.agreement}
                </p>
                {data.canManage && (
                  <button type="button" onClick={() => edit("declaration")}>
                    Editar declaração
                  </button>
                )}
              </section>
              <section>
                <b>Configurada</b>
                <p>{data.configuration}</p>
              </section>
              <section>
                <b>Praticada</b>
                <small>Seu relato privado</small>
                <p>
                  {data.practice || "Como as decisões acontecem no dia a dia?"}
                </p>
                <button type="button" onClick={() => edit("practice")}>
                  {data.practice ? "Editar relato" : "Adicionar relato"}
                </button>
              </section>
              {data.guide && (
                <section>
                  <b>Orientação da Lume</b>
                  <p>{data.guide}</p>
                </section>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
