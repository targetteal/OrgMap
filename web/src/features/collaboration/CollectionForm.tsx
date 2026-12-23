import { PropertyScope } from "./PropertyScope";
import { useContext } from "react";
import { validPropertyCell } from "../../../../packages/contracts/collection-property";
import { formLayoutFor, formLabel, visibleQuestions } from "./CollectionLayout";
import { FormDesigner } from "./FormDesigner";
import { SlidersHorizontal } from "lucide-react";
import { validLocation } from "../../../../packages/contracts/collection-location";
import { useRelations, relationRows } from "./CollectionRelations";
import { PropertyCell } from "./CollectionProperty";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import {
  civilDate,
  validPeriod,
} from "../../../../packages/contracts/collection-period";
import {
  collectionLimits,
  statusChoices,
  type CollectionData,
  type Status,
} from "./CollectionData";
import "./collection-form.css";
import { StatusPicker } from "./StatusPicker";

type Submission = {
  name: string;
  status: Status;
  stage?: string;
  period?: string;
  location?: string;
  cells: Record<string, string>;
};

type Props = {
  data: CollectionData;
  full: boolean;
  preview?: boolean;
  submit: (input: Submission) => boolean;
};

type Issue = { message: string; field?: "name" | "start" | "end" | "location" };

export function CollectionForm({ data, full, submit, preview = false }: Props) {
  const [design, customize] = useState(false);
  const { collections } = useRelations();
  const scope = useContext(PropertyScope);
  async function formStatus(
    change: import("./StatusPicker").StatusChange,
    set: (id: string) => void,
  ) {
    if ("choice" in change) return set(change.choice);
    if (!scope) return;
    const status = { ...change, id: crypto.randomUUID() };
    const error = await scope.update({ status });
    if (error) throw Error(error);
    set(status.id);
  }
  const [name, setName] = useState("");
  const [status, setStatus] = useState("todo");
  const [location, locate] = useState("");
  const point = useRef<HTMLInputElement>(null);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [cells, setCells] = useState<Record<string, string>>({});
  const layout = formLayoutFor(data.fields, data.formLayout);
  const answers = {
    ...cells,
    name,
    status,
    location,
    period: end ? start + "/" + end : start,
  };
  const { groups, shown } = visibleQuestions(
    layout.questions,
    answers,
    data.fields,
  );
  const [saved, setSaved] = useState(false);
  const [issue, setIssue] = useState<Issue>();
  const headingId = useId();
  const issueId = useId();
  const nameInput = useRef<HTMLInputElement>(null);
  const startInput = useRef<HTMLInputElement>(null);
  const endInput = useRef<HTMLInputElement>(null);
  const nextButton = useRef<HTMLButtonElement>(null);
  const focusName = useRef(false);

  useEffect(() => {
    if (saved) nextButton.current?.focus();
    if (!saved && focusName.current) {
      nameInput.current?.focus();
      focusName.current = false;
    }
  }, [saved]);

  function problem(issue: Issue) {
    setIssue(issue);
    if (issue.field === "location") point.current?.focus();
    if (issue.field === "name") nameInput.current?.focus();
    if (issue.field === "start") startInput.current?.focus();
    if (issue.field === "end") endInput.current?.focus();
  }

  function addItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (full) return;
    if (!name.trim()) {
      problem({ field: "name", message: "Informe o título do item." });
      return;
    }
    const hasPeriod = shown.has("period");
    if (
      hasPeriod &&
      (startInput.current?.validity.badInput || (start && !civilDate(start)))
    ) {
      problem({ field: "start", message: "Informe uma data inicial válida." });
      return;
    }
    if (
      hasPeriod &&
      (endInput.current?.validity.badInput || (end && !civilDate(end)))
    ) {
      problem({ field: "end", message: "Informe uma data final válida." });
      return;
    }
    if (hasPeriod && end && !start) {
      problem({
        field: "start",
        message: "Informe a data inicial para usar uma data final.",
      });
      return;
    }
    const coords = (shown.has("location") ? location : "")
      .replace(/\s*,\s*/, ",")
      .trim();
    if (coords && !validLocation(coords)) {
      problem({
        field: "location",
        message: "Confira latitude e longitude. Exemplo: -23.55, -46.63.",
      });
      return;
    }
    const period = hasPeriod ? answers.period : "";
    if (period && !validPeriod(period)) {
      problem({
        field: "end",
        message: "A data final deve ser igual ou posterior à inicial.",
      });
      return;
    }
    for (const q of layout.questions) {
      if (!shown.has(q.id)) continue;
      const value = answers[q.id as keyof typeof answers]?.trim();
      const field = data.fields.find((f) => f.id === q.id);
      if (
        q.required &&
        (!value || (field?.spec?.kind === "checkbox" && value !== "true"))
      ) {
        problem({
          message:
            "Responda a “" + formLabel(q, data.fields) + "” para continuar.",
        });
        event.currentTarget
          .querySelector<HTMLElement>(
            '[data-form-field="' + q.id + '"] :is(input,button,textarea)',
          )
          ?.focus();
        return;
      }
      if (field && value && !validPropertyCell(field.spec, value)) {
        problem({
          message:
            "O tipo de “" +
            formLabel(q, data.fields) +
            "” mudou. Confira a resposta.",
        });
        return;
      }
    }
    for (const field of data.fields) {
      if (!shown.has(field.id)) continue;
      const selected = cells[field.id];
      if (
        field.spec?.kind === "relation" &&
        selected &&
        !selected
          .split(",")
          .every((key) =>
            relationRows(field, data.rows, collections).some(
              (row) => row.id === key,
            ),
          )
      ) {
        problem({
          message:
            "O item de “" +
            (field.label || "Relação") +
            "” ficou indisponível. Escolha outro ou remova o vínculo.",
        });
        event.currentTarget
          .querySelector<HTMLElement>(
            '[data-form-field="' + field.id + '"] .collab-relation-trigger',
          )
          ?.focus();
        return;
      }
    }
    const values = Object.fromEntries(
      data.fields.flatMap(({ id }) =>
        shown.has(id) && cells[id]?.trim() ? [[id, cells[id]]] : [],
      ),
    );
    const choice = statusChoices(data.statusOptions).find(
      (option) => option.id === (shown.has("status") ? status : "todo"),
    );
    if (
      !submit({
        name: name.trim(),
        status: choice?.phase ?? "todo",
        ...(choice && choice.id !== choice.phase ? { stage: choice.id } : {}),
        ...(coords ? { location: coords } : {}),
        ...(period ? { period } : {}),
        cells: values,
      })
    ) {
      problem({
        message:
          "Não foi possível adicionar o item. O rascunho está disponível no formulário.",
      });
      return;
    }
    setIssue(undefined);
    setSaved(true);
  }

  function restart() {
    setName("");
    setStatus("todo");
    locate("");
    setStart("");
    setEnd("");
    setCells({});
    focusName.current = true;
    setSaved(false);
  }

  function a11y(field: NonNullable<Issue["field"]>) {
    const invalid = !full && issue?.field === field;
    return {
      "aria-invalid": invalid || undefined,
      "aria-describedby": invalid ? issueId : undefined,
    };
  }

  const hasFiles = data.fields.some((field) => field.spec?.kind === "files");
  return (
    <section className="collab-collection-form" aria-labelledby={headingId}>
      {design && scope ? (
        <FormDesigner
          data={data}
          close={() => customize(false)}
          preview={(next) => (
            <PropertyScope.Provider value={null}>
              <CollectionForm
                key="preview"
                data={{ ...data, formLayout: next }}
                preview
                full={false}
                submit={() => true}
              />
            </PropertyScope.Provider>
          )}
        />
      ) : (
        <>
          <div className="cv-form-head">
            <h4 id={headingId}>{layout.title?.trim() || "Adicionar item"}</h4>
            {scope && !saved && !preview && (
              <button type="button" onClick={() => customize(true)}>
                <SlidersHorizontal size={15} />
                Editar formulário
              </button>
            )}
          </div>
          {layout.introduction && !saved && (
            <p className="cv-form-intro">{layout.introduction}</p>
          )}
          {saved ? (
            <div className="collab-collection-form-actions">
              <p role="status">
                {layout.confirmation?.trim() || "Item adicionado nesta sessão."}
              </p>
              <button type="button" ref={nextButton} onClick={restart}>
                Adicionar outro item
              </button>
            </div>
          ) : (
            <form noValidate onSubmit={addItem} aria-labelledby={headingId}>
              {groups.map((group) => (
                <fieldset key={group.id} className="cv-form-section">
                  {!!group.title && <legend>{group.title}</legend>}
                  {group.questions.map((q) => {
                    const { id } = q;
                    const title = formLabel(q, data.fields);
                    const prompt = (
                      <>
                        {title}
                        {q.required && (
                          <span
                            className="cv-required"
                            aria-label="Obrigatória"
                          >
                            {" "}
                            *
                          </span>
                        )}
                      </>
                    );
                    const hint = q.description && (
                      <small>{q.description}</small>
                    );
                    if (id === "name")
                      return (
                        <label key={id} data-form-field={id}>
                          <span>{prompt}</span>
                          {hint}
                          <input
                            required
                            ref={nameInput}
                            value={name}
                            maxLength={collectionLimits.value}
                            {...a11y("name")}
                            onChange={(e) => {
                              setName(e.target.value);
                              setIssue(undefined);
                            }}
                          />
                        </label>
                      );
                    if (id === "status")
                      return (
                        <div
                          key={id}
                          data-form-field={id}
                          className="cv-form-status"
                        >
                          <span>{prompt}</span>
                          {hint}
                          <StatusPicker
                            label={title}
                            value={status}
                            options={data.statusOptions}
                            canCreate={!!scope}
                            onChange={(change) => formStatus(change, setStatus)}
                          />
                        </div>
                      );
                    if (id === "location")
                      return (
                        <label
                          key={id}
                          className="cv-form-wide"
                          data-form-field={id}
                        >
                          <span>{prompt}</span>
                          {hint}
                          <input
                            ref={point}
                            placeholder="-23.55, -46.63"
                            value={location}
                            required={q.required}
                            {...a11y("location")}
                            maxLength={32}
                            onChange={(e) => {
                              locate(e.target.value);
                              setIssue(undefined);
                            }}
                          />
                        </label>
                      );
                    if (id === "period")
                      return (
                        <div
                          key={id}
                          data-form-field={id}
                          className="cv-form-wide cv-form-period"
                        >
                          {(q.title || q.description || q.required) && (
                            <div>
                              <span>{prompt}</span>
                              {hint}
                            </div>
                          )}
                          <label>
                            Data inicial
                            <input
                              type="date"
                              ref={startInput}
                              value={start}
                              required={q.required}
                              {...a11y("start")}
                              onChange={(e) => {
                                setStart(e.target.value);
                                setIssue(undefined);
                              }}
                            />
                          </label>
                          <label>
                            Data final
                            <input
                              type="date"
                              ref={endInput}
                              value={end}
                              min={start || undefined}
                              {...a11y("end")}
                              onChange={(e) => {
                                setEnd(e.target.value);
                                setIssue(undefined);
                              }}
                            />
                          </label>
                        </div>
                      );
                    const field = data.fields.find((f) => f.id === id);
                    if (!field) return null;
                    return (
                      <label key={id} data-form-field={id}>
                        <span>{prompt}</span>
                        {hint}
                        {field.spec?.kind === "status" ? (
                          <StatusPicker
                            label={title}
                            value={cells[id] ?? ""}
                            options={data.statusOptions}
                            allowEmpty
                            canCreate={!!scope}
                            onChange={(change) =>
                              formStatus(change, (next) =>
                                setCells((previous) => ({
                                  ...previous,
                                  [id]: next,
                                })),
                              )
                            }
                          />
                        ) : (
                          <PropertyCell
                            label={title}
                            field={field}
                            rows={data.rows}
                            value={cells[id] ?? ""}
                            save={(value) => {
                              setCells((prev) => ({ ...prev, [id]: value }));
                              setIssue(undefined);
                            }}
                          />
                        )}
                      </label>
                    );
                  })}
                </fieldset>
              ))}
              {hasFiles && (
                <p className="cv-form-note">
                  Você pode anexar arquivos na ficha depois de criar o item.
                </p>
              )}
              <div className="collab-collection-form-actions">
                <button
                  type="submit"
                  className="collab-collection-add"
                  disabled={full}
                >
                  {layout.submitLabel?.trim() || "Adicionar item"}
                </button>
                {full ? (
                  <p role="status">
                    A base de dados atingiu o limite de {collectionLimits.rows}{" "}
                    itens.
                  </p>
                ) : (
                  issue && (
                    <p id={issueId} role="alert">
                      {issue.message}
                    </p>
                  )
                )}
              </div>
            </form>
          )}
        </>
      )}
    </section>
  );
}
