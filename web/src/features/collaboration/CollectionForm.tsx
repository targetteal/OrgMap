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
  isStatus,
  statuses,
  type CollectionData,
  type Status,
} from "./CollectionData";
import "./collection-form.css";

type Submission = {
  name: string;
  status: Status;
  period?: string;
  location?: string;
  cells: Record<string, string>;
};

type Props = {
  data: CollectionData;
  full: boolean;
  submit: (input: Submission) => boolean;
};

type Issue = { message: string; field?: "name" | "start" | "end" | "location" };

export function CollectionForm({ data, full, submit }: Props) {
  const { collections } = useRelations();
  const [name, setName] = useState("");
  const [status, setStatus] = useState<Status>("todo");
  const [location, locate] = useState("");
  const point = useRef<HTMLInputElement>(null);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [cells, setCells] = useState<Record<string, string>>({});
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
    if (startInput.current?.validity.badInput || (start && !civilDate(start))) {
      problem({ field: "start", message: "Informe uma data inicial válida." });
      return;
    }
    if (endInput.current?.validity.badInput || (end && !civilDate(end))) {
      problem({ field: "end", message: "Informe uma data final válida." });
      return;
    }
    if (end && !start) {
      problem({
        field: "start",
        message: "Informe a data inicial para usar uma data final.",
      });
      return;
    }
    const coords = location.replace(/\s*,\s*/, ",").trim();
    if (coords && !validLocation(coords)) {
      problem({field: "location", message: "Confira latitude e longitude. Exemplo: -23.55, -46.63."});
      return;
    }
    const period = end ? start + "/" + end : start;
    if (period && !validPeriod(period)) {
      problem({
        field: "end",
        message: "A data final deve ser igual ou posterior à inicial.",
      });
      return;
    }
    for (const field of data.fields) {
      const selected = cells[field.id];
      if (
        field.spec?.kind === "relation" &&
        selected &&
        !relationRows(field, data.rows, collections).some(
          (row) => row.id === selected,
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
        cells[id]?.trim() ? [[id, cells[id]]] : [],
      ),
    );
    if (
      !submit({
        name: name.trim(),
        status,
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

  return (
    <section className="collab-collection-form" aria-labelledby={headingId}>
      <h4 id={headingId}>Adicionar item</h4>
      {saved ? (
        <div className="collab-collection-form-actions">
          <p role="status">Item adicionado nesta sessão.</p>
          <button type="button" ref={nextButton} onClick={restart}>
            Adicionar outro item
          </button>
        </div>
      ) : (
        <form noValidate onSubmit={addItem} aria-labelledby={headingId}>
          <label>
            Título do item
            <input
              required
              ref={nameInput}
              value={name}
              maxLength={collectionLimits.value}
              {...a11y("name")}
              onChange={(event) => {
                setName(event.target.value);
                setIssue(undefined);
              }}
            />
          </label>
          <label>
            Status
            <select
              value={status}
              onChange={({ target }) => {
                if (isStatus(target.value)) setStatus(target.value);
              }}
            >
              {statuses.map(({ id, label }) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Latitude e longitude (opcional)
            <input ref={point} placeholder="-23.55, -46.63" value={location}
              {...a11y("location")} maxLength={32}
              onChange={e => { locate(e.target.value); setIssue(undefined); }} />
          </label>
          <label>
            Data inicial (opcional)
            <input
              type="date"
              ref={startInput}
              value={start}
              {...a11y("start")}
              onChange={(event) => {
                setStart(event.target.value);
                setIssue(undefined);
              }}
            />
          </label>
          <label>
            Data final (opcional)
            <input
              type="date"
              ref={endInput}
              value={end}
              min={start || undefined}
              {...a11y("end")}
              onChange={(event) => {
                setEnd(event.target.value);
                setIssue(undefined);
              }}
            />
          </label>
          {data.fields.map((field, index) => {
            const { id, label } = field;
            if (
              field.spec?.kind === "formula" ||
              field.spec?.kind === "rollup" ||
              field.spec?.kind === "duration"
            )
              return null;
            const title = label || "Propriedade " + (index + 1);
            return (
              <label key={id} data-form-field={id}>
                {title}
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
              </label>
            );
          })}
          <div className="collab-collection-form-actions">
            <button
              type="submit"
              className="collab-collection-add"
              disabled={full}
            >
              Adicionar item
            </button>
            {full ? (
              <p role="status">
                A base de dados atingiu o limite de {collectionLimits.rows} itens.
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
    </section>
  );
}
