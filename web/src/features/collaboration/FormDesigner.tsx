import { useContext, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  GripVertical,
  Split,
  Trash2,
} from "lucide-react";
import type {
  FormLayout,
  FormRule,
} from "../../../../packages/contracts/collection-layout";
import { validFormLayout } from "../../../../packages/contracts/collection-layout";
import { statusChoices, type CollectionData } from "./CollectionData";
import { formLabel, formLayoutFor } from "./CollectionLayout";
import { LayoutChoice } from "./LayoutChoice";
import { PropertyScope } from "./PropertyScope";

type DesignerProps = {
  data: CollectionData;
  close: () => void;
  preview: (layout: FormLayout) => React.ReactNode;
};
type Operator = FormRule["test"];
const unary = (op: Operator) => op === "empty" || op === "filled";

function operands(
  data: CollectionData,
  field: string,
): [string, string][] | undefined {
  const prop = data.fields.find((f) => f.id === field);
  const spec = prop?.spec;
  if (field === "status" || spec?.kind === "status")
    return statusChoices(data.statusOptions).map((o) => [o.id, o.label]);
  if (spec?.kind === "select" || spec?.kind === "multiSelect")
    return spec.options.flatMap((s, i) =>
      prop?.presentation?.hidden?.includes(i) ? [] : [[String(i), s]],
    );
  if (spec?.kind === "checkbox")
    return [
      ["true", "Marcada"],
      ["false", "Desmarcada"],
    ];
}
function operators(data: CollectionData, id: string): [Operator, string][] {
  const list: [Operator, string][] = [
    ["filled", "está preenchida"],
    ["empty", "está vazia"],
  ];
  const kind = data.fields.find((f) => f.id === id)?.spec?.kind;
  if (!["person", "relation"].includes(kind ?? "")) {
    list.push(["is", "é"], ["not", "é diferente de"]);
    if (!operands(data, id)) list.push(["contains", "contém"]);
  }
  return list;
}

export function FormDesigner({ data, close, preview }: DesignerProps) {
  const scope = useContext(PropertyScope);
  const [base, setBase] = useState(data.formLayout);
  const [layout, setLayout] = useState(() => formLayoutFor(data.fields, base));
  const [editing, edit] = useState("name");
  const [previewing, show] = useState(false);
  const [error, report] = useState("");
  const [busy, setBusy] = useState(false);
  const [drop, mark] = useState("");
  if (!scope) return null;
  const questions = layout.questions;
  const labels = new Map(
    questions.map((q) => [q.id, formLabel(q, data.fields)]),
  );
  const index = questions.findIndex((q) => q.id === editing);
  const item = questions[index];
  const prior = questions.slice(0, index).filter((q) => !q.hidden);
  const rule = item?.when;
  const choices = rule && operands(data, rule.field);
  const stale = JSON.stringify(base) !== JSON.stringify(data.formLayout);
  function set(changes: Partial<FormLayout>) {
    report("");
    setLayout({ ...layout, ...changes });
  }
  function revise(
    id: string,
    changes: Partial<FormLayout["questions"][number]>,
  ) {
    set({
      questions: questions.map((q) => {
        if (q.id !== id) return q;
        return Object.fromEntries(
          Object.entries({ ...q, ...changes }).filter(
            ([, v]) => v !== undefined,
          ),
        ) as typeof q;
      }),
    });
  }
  function move(from: number, to: number) {
    mark("");
    if (from === to || from < 0 || to < 0 || to >= questions.length) return;
    const next = [...questions];
    next.splice(to, 0, ...next.splice(from, 1));
    if (!validFormLayout({ ...layout, questions: next })) {
      report(
        "A pergunta que controla uma condição precisa vir antes da pergunta dependente.",
      );
      return;
    }
    set({ questions: next });
  }
  async function apply() {
    if (!scope || busy || stale) return;
    for (const q of questions) {
      const r = q.when;
      if (
        !q.hidden &&
        r &&
        (questions.find((p) => p.id === r.field)?.hidden ||
          (!unary(r.test) &&
            (!r.value?.trim() ||
              operands(data, r.field)?.every(([id]) => id !== r.value))))
      ) {
        edit(q.id);
        report("Confira a condição de “" + labels.get(q.id) + "”.");
        return;
      }
    }
    setBusy(true);
    try {
      const problem = await scope.update({
        formLayout: formLayoutFor(data.fields, layout),
        expectedLayout: base,
      });
      if (problem) report(problem);
      else close();
    } catch {
      report("O formulário não foi salvo. Tente novamente.");
    } finally {
      setBusy(false);
    }
  }
  function reload() {
    setBase(data.formLayout);
    setLayout(formLayoutFor(data.fields, data.formLayout));
    edit("name");
    report("");
  }

  return (
    <section className="cfd" aria-label="Editar formulário interno">
      <div className="cfd-tools">
        <button type="button" disabled={busy} onClick={close}>
          Cancelar
        </button>
        <button type="button" onClick={() => show(!previewing)}>
          <Eye size={14} />
          {previewing ? "Voltar à edição" : "Prévia"}
        </button>
        <button
          type="button"
          disabled={busy || stale}
          onClick={() => void apply()}
        >
          <Check size={14} />
          {busy ? "Salvando…" : "Aplicar à base"}
        </button>
      </div>
      {stale && (
        <div role="alert">
          O formulário mudou em outra sessão.{" "}
          <button type="button" onClick={reload}>
            Carregar versão atual
          </button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {previewing ? (
        <>
          <p className="cv-form-note">
            Prévia interativa • As respostas não serão gravadas.
          </p>
          {preview(layout)}
        </>
      ) : (
        <>
          <div className="cfd-intro">
            <label>
              Título
              <input
                maxLength={120}
                placeholder="Adicionar item"
                value={layout.title ?? ""}
                onChange={(e) => set({ title: e.target.value })}
              />
            </label>
            <label>
              Descrição
              <textarea
                rows={2}
                maxLength={1000}
                placeholder="O que a pessoa precisa saber antes de responder?"
                value={layout.introduction ?? ""}
                onChange={(e) => set({ introduction: e.target.value })}
              />
            </label>
          </div>
          <div className="cfd-body">
            <ol aria-label="Perguntas em ordem de exibição">
              {questions.map((q, i) => (
                <li
                  key={q.id}
                  data-target={drop === q.id || undefined}
                  onDragOver={(e) => {
                    if (
                      e.dataTransfer.types.includes(
                        "application/x-orgmap-question",
                      )
                    ) {
                      e.preventDefault();
                      mark(q.id);
                    }
                  }}
                  onDrop={(e) => {
                    const id = e.dataTransfer.getData(
                      "application/x-orgmap-question",
                    );
                    if (id) {
                      e.preventDefault();
                      e.stopPropagation();
                      move(
                        questions.findIndex((x) => x.id === id),
                        i,
                      );
                    }
                  }}
                >
                  {q.section && <small>{q.section}</small>}
                  <div>
                    <button
                      type="button"
                      className="cfd-grip"
                      draggable
                      aria-label={"Mover " + labels.get(q.id)}
                      aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
                      onDragStart={(e) => {
                        e.stopPropagation();
                        e.dataTransfer.setData(
                          "application/x-orgmap-question",
                          q.id,
                        );
                        e.dataTransfer.effectAllowed = "move";
                      }}
                      onDragEnd={() => mark("")}
                      onKeyDown={(e) => {
                        if (
                          e.altKey &&
                          ["ArrowUp", "ArrowDown"].includes(e.key)
                        ) {
                          e.preventDefault();
                          move(i, i + (e.key === "ArrowDown" ? 1 : -1));
                        }
                      }}
                    >
                      <GripVertical size={14} />
                    </button>
                    <button
                      type="button"
                      className="cfd-pick"
                      aria-pressed={editing === q.id}
                      onClick={() => edit(q.id)}
                    >
                      <span>
                        {labels.get(q.id)}
                        {q.required ? " *" : ""}
                      </span>
                      {q.hidden ? (
                        <EyeOff size={13} />
                      ) : q.when ? (
                        <Split size={13} />
                      ) : null}
                    </button>
                  </div>
                </li>
              ))}
            </ol>
            {item && (
              <div className="cfd-settings">
                <div className="cfd-heading">
                  <strong>{formLabel({ id: item.id }, data.fields)}</strong>
                  <button
                    type="button"
                    aria-label="Subir pergunta"
                    disabled={index <= 0}
                    onClick={() => move(index, index - 1)}
                  >
                    <ChevronUp size={15} />
                  </button>
                  <button
                    type="button"
                    aria-label="Descer pergunta"
                    disabled={index === questions.length - 1}
                    onClick={() => move(index, index + 1)}
                  >
                    <ChevronDown size={15} />
                  </button>
                </div>
                <label>
                  Pergunta
                  <input
                    maxLength={120}
                    placeholder={formLabel({ id: item.id }, data.fields)}
                    value={item.title ?? ""}
                    onChange={(e) => revise(item.id, { title: e.target.value })}
                  />
                </label>
                <label>
                  Texto de apoio
                  <textarea
                    maxLength={500}
                    rows={2}
                    value={item.description ?? ""}
                    onChange={(e) =>
                      revise(item.id, { description: e.target.value })
                    }
                  />
                </label>
                <label>
                  Iniciar seção aqui
                  <input
                    maxLength={72}
                    placeholder="Nome da seção"
                    value={item.section ?? ""}
                    onChange={(e) =>
                      revise(item.id, { section: e.target.value })
                    }
                  />
                </label>
                {item.id === "name" ? (
                  <small>O título identifica o item e é obrigatório.</small>
                ) : (
                  <>
                    <label className="cfd-toggle">
                      <input
                        type="checkbox"
                        checked={!item.hidden}
                        onChange={(e) =>
                          revise(item.id, { hidden: !e.target.checked })
                        }
                      />
                      Mostrar pergunta
                    </label>
                    {!item.hidden && (
                      <>
                        {item.id !== "status" && (
                          <label className="cfd-toggle">
                            <input
                              type="checkbox"
                              checked={!!item.required}
                              onChange={(e) =>
                                revise(item.id, { required: e.target.checked })
                              }
                            />
                            Resposta obrigatória
                          </label>
                        )}
                        {!!prior.length && !rule && (
                          <button
                            type="button"
                            onClick={() =>
                              revise(item.id, {
                                when: { field: prior[0].id, test: "filled" },
                              })
                            }
                          >
                            <Split size={14} />
                            Adicionar condição
                          </button>
                        )}
                        {rule && (
                          <div className="cfd-rule">
                            <div className="cfd-heading">
                              <strong>Mostrar quando</strong>
                              <button
                                aria-label="Remover condição"
                                type="button"
                                onClick={() =>
                                  revise(item.id, { when: undefined })
                                }
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                            <LayoutChoice
                              label="Pergunta anterior"
                              options={prior.map((q) => [
                                q.id,
                                labels.get(q.id)!,
                              ])}
                              selected={rule.field}
                              onChange={(field) =>
                                revise(item.id, {
                                  when: { field, test: "filled" },
                                })
                              }
                            />
                            <LayoutChoice
                              label="Condição"
                              options={operators(data, rule.field)}
                              selected={rule.test}
                              onChange={(test) =>
                                revise(item.id, {
                                  when: {
                                    field: rule.field,
                                    test: test as Operator,
                                  },
                                })
                              }
                            />
                            {!unary(rule.test) &&
                              (choices ? (
                                <LayoutChoice
                                  label="Resposta esperada"
                                  options={choices}
                                  selected={rule.value ?? ""}
                                  onChange={(value) =>
                                    revise(item.id, {
                                      when: { ...rule, value },
                                    })
                                  }
                                />
                              ) : (
                                <input
                                  aria-label="Resposta esperada"
                                  value={rule.value ?? ""}
                                  maxLength={160}
                                  onChange={(e) =>
                                    revise(item.id, {
                                      when: { ...rule, value: e.target.value },
                                    })
                                  }
                                />
                              ))}
                          </div>
                        )}
                      </>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
          <div className="cfd-intro">
            <label>
              Texto do botão
              <input
                value={layout.submitLabel ?? ""}
                placeholder="Adicionar item"
                maxLength={48}
                onChange={(e) => set({ submitLabel: e.target.value })}
              />
            </label>
            <label>
              Mensagem de confirmação
              <textarea
                rows={2}
                placeholder="Item adicionado nesta sessão."
                maxLength={500}
                value={layout.confirmation ?? ""}
                onChange={(e) => set({ confirmation: e.target.value })}
              />
            </label>
          </div>
        </>
      )}
    </section>
  );
}
