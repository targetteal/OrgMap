import { PositionFieldEdit } from "./PositionFieldEdit";
import { useState } from "react";
import type { FeatureContext, FeatureDefinition } from "../../feature-contract";
import {
  fromPlainText,
  toPlainText,
  type RichDocument,
} from "../../../../packages/content/index";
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

type Definition = {
  purpose: RichDocument;
  requirements: RichDocument;
  specialization?: { kind: "COMPETENCIES" | "PUBLIC"; content: RichDocument };
  responsibilities: { id: string; text: string }[];
};
type Salary = { minimum: number; maximum: number; currency: string };
type Value = string | number | boolean | null;
type DefinitionField = {
  id: string;
  label: string;
  type: "TEXT" | "NUMBER" | "DATE" | "CHOICE" | "BOOLEAN";
  required: boolean;
  options: string[];
};
type Profile = ProfileDigest & {
  family: string;
  grade: string;
  version: number;
  template: string;
  definition: Definition;
  fieldValues: Record<string, Value>;
  salary?: Salary | null;
  successorId?: string | null;
  basePage?: { id: string; title: string; destination: string } | null;
  occupancy: {
    positions: number;
    occupied: number;
    members: string[];
    seats?: { id: string; label: string; memberId: string | null }[];
  } | null;
};
type Catalog = {
  fields: DefinitionField[];
  items: Profile[];
  capabilities: { manage: boolean; salary: boolean; practice: boolean };
};
type Cycle = {
  id: string;
  title: string;
  profileId: string;
  profileVersion: number;
  closed: boolean;
  eligibleMember: boolean;
  questions: { id: string; text: string; described: boolean }[];
};
type Proposal = {
  id: string;
  proposalId: string;
  applied: boolean;
  state: {
    state: string;
    verdict: string;
    applyState: string;
    revision: number;
  } | null;
};
const templates: [string, string][] = [
  ["CLASSIC", "Clássico"],
  ["COMPETENCIES", "Competências"],
  ["PUBLIC", "Setor público"],
];
const labels = { purpose: "Propósito", requirements: "Requisitos" };
function description(data: FormData, existing?: Definition): Definition {
  const doc = (key: "purpose" | "requirements") => {
    const current = existing?.[key],
      raw = str(data, key);
    return current && raw === toPlainText(current)
      ? current
      : fromPlainText(raw);
  };
  const template = str(data, "template") || existing?.specialization?.kind;
  const special = str(data, "specialization");
  const specialization: Definition["specialization"] =
    template === "COMPETENCIES" || template === "PUBLIC"
      ? {
          kind: template,
          content:
            existing?.specialization?.kind === template &&
            toPlainText(existing.specialization.content) === special
              ? existing.specialization.content
              : fromPlainText(special),
        }
      : undefined;
  return {
    purpose: doc("purpose"),
    ...(specialization ? { specialization } : {}),
    requirements: doc("requirements"),
    responsibilities: str(data, "responsibilities")
      .split("\n")
      .map((x) => x.trim())
      .filter(Boolean)
      .filter((x, i, all) => all.indexOf(x) === i)
      .map((text) => ({
        id:
          existing?.responsibilities.find((r) => r.text === text)?.id ??
          crypto.randomUUID(),
        text,
      })),
  };
}
function DefinitionInputs({
  current,
  template = current?.specialization?.kind,
}: {
  current?: Definition;
  template?: string;
}) {
  return (
    <>
      <label>
        {labels.purpose}
        <textarea
          name="purpose"
          maxLength={5000}
          defaultValue={current && toPlainText(current.purpose)}
        />
      </label>
      <label>
        Responsabilidades · uma por linha
        <textarea
          name="responsibilities"
          maxLength={5400}
          defaultValue={current?.responsibilities.map((r) => r.text).join("\n")}
        />
      </label>
      <label>
        {labels.requirements}
        <textarea
          name="requirements"
          maxLength={5000}
          defaultValue={current && toPlainText(current.requirements)}
        />
      </label>
      {(template === "COMPETENCIES" || template === "PUBLIC") && (
        <label>
          {template === "COMPETENCIES"
            ? "Competências e níveis esperados"
            : "Referência normativa e condições do cargo"}
          <textarea
            key={template}
            name="specialization"
            maxLength={5000}
            defaultValue={
              current?.specialization?.kind === template
                ? toPlainText(current.specialization.content)
                : ""
            }
          />
        </label>
      )}
    </>
  );
}
function TemplateInputs({ profile }: { profile?: Profile }) {
  const [template, setTemplate] = useState(profile?.template ?? "CLASSIC");
  return (
    <>
      <Select
        label="Modelo"
        name="template"
        options={templates}
        value={template}
        onChange={setTemplate}
      />
      <DefinitionInputs current={profile?.definition} template={template} />
    </>
  );
}
function FieldValue({
  field,
  value,
}: {
  field: DefinitionField;
  value: Value | undefined;
}) {
  if (field.type === "CHOICE" || field.type === "BOOLEAN")
    return (
      <Select
        label={field.label}
        name={field.id}
        initial={value === undefined || value === null ? "" : String(value)}
        options={[
          ["", "Sem valor"],
          ...(field.type === "BOOLEAN"
            ? ([
                ["true", "Sim"],
                ["false", "Não"],
              ] as [string, string][])
            : field.options.map((x): [string, string] => [x, x])),
        ]}
      />
    );
  return (
    <label>
      {field.label}
      <input
        name={field.id}
        maxLength={500}
        type={
          field.type === "NUMBER"
            ? "number"
            : field.type === "DATE"
              ? "date"
              : "text"
        }
        step="any"
        defaultValue={
          typeof value === "string" || typeof value === "number" ? value : ""
        }
      />
    </label>
  );
}
function Practice({
  context: c,
  data,
  tick,
  refresh,
}: {
  context: FeatureContext;
  data: Catalog;
  tick: number;
  refresh: () => void;
}) {
  const [cycleId, setCycle] = useState(""),
    [sended, setSent] = useState(""),
    [proposing, setProposing] = useState(false);
  const cycles = useResource<{ items: Cycle[] }>(
    c,
    "/positions/practice",
    tick,
  );
  const selected = cycles.data?.items.find((cycle) => cycle.id === cycleId);
  const draftKey =
    selected?.eligibleMember && !selected.closed
      ? [
          "orgmap",
          "practice",
          c.organizationId,
          c.bootstrap.membership.id,
          selected.id,
        ].join(":")
      : "";
  function readDraft(): Record<string, string> {
    try {
      return draftKey
        ? JSON.parse(sessionStorage.getItem(draftKey) ?? "{}")
        : {};
    } catch {
      return {};
    }
  }
  const savedDraft = readDraft();
  const originMeeting = new URLSearchParams(c.path.split("?")[1] ?? "").get(
    "meeting",
  );

  const result = useResource<{
    available: boolean;
    items: { id: string; frequency: string }[];
    proposals: Proposal[];
    otherTopics?: string[];
  }>(
    c,
    selected && data.capabilities.practice
      ? "/positions/practice/" + selected.id + "/result"
      : null,
    tick,
  );
  const { save, error, busy } = useSave(c, refresh);
  const current = data.items.find(
    (profile) => profile.id === selected?.profileId,
  );
  const positionOptions: [string, string][] = [
    ["", "Escolha um cargo"],
    ...data.items
      .filter((p) => !p.archived && p.occupancy?.occupied)
      .map((p): [string, string] => [p.id, p.title]),
  ];
  return (
    <div className="formal-stack">
      <Feedback error={error || cycles.error || result.error} busy={busy} />
      {data.capabilities.practice && (
        <details className="formal-block">
          <summary>Abrir ciclo de escuta</summary>
          <Form
            label="Abrir escuta"
            busy={busy}
            onSubmit={async (form) => {
              const created = await save<{ id: string }>(
                "/positions/practice",
                {
                  profileId: str(form, "profile"),
                  title: str(form, "title"),
                  topics: str(form, "topics")
                    .split("\n")
                    .map((x) => x.trim())
                    .filter(Boolean),
                },
              );
              if (created) setCycle(created.id);
            }}
          >
            <Select
              label="Cargo"
              name="profile"
              required
              options={positionOptions}
            />
            <label>
              Título do ciclo
              <input name="title" required maxLength={180} />
            </label>
            <label>
              Tópicos para investigar fora da ficha
              <textarea name="topics" placeholder="Um tópico por linha" />
            </label>
          </Form>
        </details>
      )}
      <Block title="Ciclos de escuta">
        {originMeeting && /^[a-f0-9-]{36}$/i.test(originMeeting) && (
          <button
            onClick={() =>
              c.navigate("/meetings/" + originMeeting + "?step=checkin")
            }
          >
            Voltar à reunião
          </button>
        )}

        {cycles.data?.items.length ? (
          <Select
            label="Ciclo"
            options={[
              ["", "Selecione"],
              ...cycles.data.items.map((x): [string, string] => [
                x.id,
                x.title + (x.closed ? " · Encerrado" : ""),
              ]),
            ]}
            value={cycleId}
            onChange={(id) => {
              setCycle(id);
              setProposing(false);
            }}
          />
        ) : (
          <p>Nenhum ciclo disponível.</p>
        )}
        {selected && (
          <>
            <p>
              Ficha v{selected.profileVersion} ·{" "}
              {selected.closed ? "Encerrada" : "Aberta"}
            </p>
            {selected.eligibleMember && !selected.closed && (
              <Form
                key={selected.id}
                label="Enviar resposta"
                busy={busy}
                onChange={(form) => {
                  try {
                    if (draftKey)
                      sessionStorage.setItem(
                        draftKey,
                        JSON.stringify(Object.fromEntries(form)),
                      );
                  } catch {
                    /* A indisponibilidade de rascunho não impede o envio. */
                  }
                }}
                onSubmit={async (form) => {
                  if (
                    await save(
                      "/positions/practice/" + selected.id + "/answer",
                      {
                        answers: Object.fromEntries(
                          selected.questions.map((q) => [
                            q.id,
                            Number(str(form, q.id)),
                          ]),
                        ),
                        otherTopics: str(form, "otherTopics")
                          .split("\n")
                          .map((topic) => topic.trim())
                          .filter(Boolean),
                      },
                    )
                  ) {
                    setSent(selected.id);
                    try {
                      if (draftKey) sessionStorage.removeItem(draftKey);
                    } catch {
                      /* armazenamento indisponível */
                    }
                  }
                }}
              >
                <p>
                  Depois do encerramento, pessoas autorizadas veem frequências
                  aproximadas quando o ciclo tiver pelo menos cinco respostas.
                  As respostas enviadas ficam vinculadas ao ciclo e à versão da
                  ficha. As respostas individuais não aparecem no resultado
                  coletivo.
                </p>
                {Object.keys(savedDraft).length > 0 && (
                  <p role="status">Rascunho recuperado nesta aba.</p>
                )}
                <p>Antes de enviar, o rascunho é guardado apenas nesta aba.</p>
                {selected.questions.map((q) => (
                  <Select
                    key={q.id}
                    label={q.text + (q.described ? "" : " · Fora da ficha")}
                    required
                    name={q.id}
                    initial={savedDraft[q.id] ?? ""}
                    options={[
                      ["", "Selecione"],
                      ["0", "Não exerço"],
                      ["1", "Às vezes"],
                      ["2", "Sempre"],
                    ]}
                  />
                ))}
                <label>
                  O que você faz que a ficha não descreve?
                  <textarea
                    name="otherTopics"
                    defaultValue={savedDraft.otherTopics ?? ""}
                    maxLength={500}
                    placeholder="Até cinco tópicos, um por linha. Evite nomes e dados pessoais."
                  />
                </label>
                {sended === selected.id && (
                  <p role="status">Resposta recebida.</p>
                )}
              </Form>
            )}
            {data.capabilities.practice && !selected.closed && (
              <button
                disabled={busy}
                onClick={() =>
                  void save("/positions/practice/" + selected.id + "/close", {})
                }
              >
                Encerrar ciclo
              </button>
            )}
            {result.data && (
              <section className="formal-stack">
                <h3>Resultado agregado</h3>
                {result.data.available ? (
                  <ul>
                    {selected.questions.map((q) => {
                      const f = result.data?.items.find((x) => x.id === q.id);
                      return (
                        <li key={q.id}>
                          {q.text} · frequência aproximada {f?.frequency ?? "—"}
                          %{!q.described ? " · Fora da ficha" : ""}
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p>
                    Resultado indisponível. O ciclo precisa estar encerrado e
                    reunir pelo menos cinco respostas.
                  </p>
                )}
                {!!result.data.otherTopics?.length && (
                  <section>
                    <h4>Práticas recorrentes fora da ficha</h4>
                    <ul>
                      {result.data.otherTopics.map((topic) => (
                        <li key={topic}>{topic}</li>
                      ))}
                    </ul>
                  </section>
                )}
                {result.data.proposals.map((p) => (
                  <div className="formal-row" key={p.id}>
                    {p.state && (
                      <button
                        onClick={() =>
                          c.navigate("/structure/proposals/" + p.proposalId)
                        }
                      >
                        Abrir proposta em Governança
                      </button>
                    )}
                    <span>
                      {p.applied
                        ? "Aplicada à ficha"
                        : (p.state?.state ?? "Proposta indisponível")}
                    </span>
                    {data.capabilities.manage &&
                      !p.applied &&
                      p.state?.verdict === "ADOPT" &&
                      p.state.applyState === "APPLIED" &&
                      p.state.revision === 1 && (
                        <button
                          className="primary"
                          disabled={busy}
                          onClick={() =>
                            void save(
                              "/positions/revisions/" + p.id + "/apply",
                              {},
                            )
                          }
                        >
                          Aplicar revisão da ficha
                        </button>
                      )}
                  </div>
                ))}
                {result.data.available &&
                  current &&
                  current.version === selected.profileVersion &&
                  c.bootstrap.modules.governance && (
                    <button onClick={() => setProposing(!proposing)}>
                      Preparar proposta
                    </button>
                  )}
                {proposing && current && (
                  <Form
                    label="Criar rascunho em Governança"
                    busy={busy}
                    onSubmit={async (form) => {
                      if (
                        await save(
                          "/positions/practice/" + selected.id + "/proposals",
                          {
                            circleId: str(form, "circle"),
                            reason: str(form, "reason"),
                            definition: description(form, current.definition),
                          },
                        )
                      )
                        setProposing(false);
                    }}
                  >
                    <Select
                      label="Círculo que decide"
                      name="circle"
                      required
                      options={[
                        ["", "Selecione"],
                        ...c.structure.nodes
                          .filter((n) => n.kind === "CIRCLE")
                          .map((n): [string, string] => [n.entityId, n.name]),
                      ]}
                    />
                    <label>
                      Justificativa com evidência agregada
                      <textarea name="reason" required maxLength={1000} />
                    </label>
                    <DefinitionInputs current={current.definition} />
                  </Form>
                )}
              </section>
            )}
          </>
        )}
      </Block>
    </div>
  );
}
function Positions({ context: c }: { context: FeatureContext }) {
  const [tick, setTick] = useState(0),
    [search, setSearch] = useState(""),
    [family, setFamily] = useState(""),
    [grade, setGrade] = useState(""),
    [incomplete, setIncomplete] = useState(false),
    [view, setView] = useState("table"),
    [editing, setEditing] = useState(false),
    [fieldType, setFieldType] = useState("TEXT");
  const refresh = () => setTick((x) => x + 1);
  const enabled = c.bootstrap.modules.positions === true;
  const catalog = useResource<Catalog>(c, enabled ? "/positions" : null, tick);
  const baseCatalog = useResource<{
    available: boolean;
    pages: { id: string; title: string; records: number }[];
  }>(c, enabled ? "/positions/base-catalog" : null, tick);
  const [, , subpath] = c.path.split(/[/?]/);
  const practicing = subpath === "escuta";
  const selected = catalog.data?.items.find((x) => x.id === subpath);
  const history = useResource<{ items: { version: number; at: string }[] }>(
    c,
    selected ? "/positions/profiles/" + selected.id + "/history" : null,
    tick,
  );
  const { save, busy, error } = useSave(c, refresh);
  if (!enabled)
    return (
      <Workspace>
        <Block title="Cargos desativado">
          <button onClick={() => c.navigate("/plugins")}>Abrir plugins</button>
        </Block>
      </Workspace>
    );
  if (!catalog.data)
    return (
      <Workspace>
        {catalog.error ? (
          <Feedback error={catalog.error} />
        ) : (
          <p role="status">Carregando cargos…</p>
        )}
      </Workspace>
    );
  const { items, fields, capabilities } = catalog.data;
  const families = [...new Set(items.map((x) => x.family))];
  const grades = [...new Set(items.map((x) => x.grade).filter(Boolean))].sort(
    (a, b) => a.localeCompare(b, "pt-BR", { numeric: true }),
  );
  const missing = (p: Profile) =>
    fields.filter(
      (f) =>
        f.required &&
        (p.fieldValues[f.id] === undefined ||
          p.fieldValues[f.id] === null ||
          p.fieldValues[f.id] === ""),
    ).length;
  const list = items.filter(
    (x) =>
      (!family || family === x.family) &&
      (!grade || grade === x.grade) &&
      [x.title, x.family, x.grade]
        .join(" ")
        .toLocaleLowerCase("pt-BR")
        .includes(search.toLocaleLowerCase("pt-BR")) &&
      (!incomplete || missing(x) > 0),
  );
  function open(path: string) {
    setEditing(false);
    c.navigate(path);
  }
  const edit = (profile?: Profile) => (
    <Form
      key={profile ? profile.id + ":" + profile.version : "novo"}
      label={profile ? "Salvar ficha" : "Criar ficha"}
      busy={busy}
      onSubmit={async (form) => {
        const values = Object.fromEntries(
          fields.map((f) => {
            const v = str(form, f.id);
            return [
              f.id,
              !v
                ? null
                : f.type === "NUMBER"
                  ? Number(v)
                  : f.type === "BOOLEAN"
                    ? v === "true"
                    : v,
            ];
          }),
        );
        const salary =
          str(form, "salaryMin") && str(form, "salaryMax")
            ? {
                minimum: Number(str(form, "salaryMin")),
                maximum: Number(str(form, "salaryMax")),
                currency: str(form, "salaryCurrency"),
              }
            : null;
        const saved = await save<{ id: string }>(
          "/positions/profiles" + (profile ? "/" + profile.id : ""),
          {
            title: str(form, "title"),
            family: str(form, "family"),
            grade: str(form, "grade"),
            template: str(form, "template"),
            definition: description(form, profile?.definition),
            fields: values,
            archived: form.has("archived"),
            ...(profile ? { successorId: nil(form, "successorId") } : {}),
            ...(capabilities.salary ? { salary } : {}),
            ...(str(form, "basePage")
              ? { basePageId: str(form, "basePage").split("/").at(-1) }
              : form.has("unlinkBase")
                ? { basePageId: null }
                : {}),
          },
          { method: profile ? "PATCH" : "POST", version: profile?.version },
        );
        if (saved) open("/cargos/" + saved.id);
      }}
    >
      <label>
        Título do cargo
        <input
          required
          name="title"
          maxLength={180}
          defaultValue={profile?.title}
        />
      </label>
      <label>
        Família
        <input
          required
          name="family"
          maxLength={180}
          defaultValue={profile?.family}
        />
      </label>
      <label>
        Grade
        <input name="grade" maxLength={40} defaultValue={profile?.grade} />
      </label>
      <TemplateInputs profile={profile} />
      <details>
        <summary>Página da Base vinculada</summary>
        <label>
          ID ou endereço da página
          <input name="basePage" defaultValue={profile?.basePage?.id} />
        </label>
        {profile?.basePage && (
          <label>
            <input
              name="unlinkBase"
              type="checkbox"
              onChange={(event) => {
                if (event.target.checked) {
                  const input =
                    event.currentTarget.form?.elements.namedItem("basePage");
                  if (input instanceof HTMLInputElement) input.value = "";
                }
              }}
            />{" "}
            Remover vínculo atual
          </label>
        )}
      </details>
      {fields.map((f) => (
        <FieldValue key={f.id} field={f} value={profile?.fieldValues[f.id]} />
      ))}
      {capabilities.salary && (
        <details>
          <summary>Faixa salarial</summary>
          <label>
            Mínimo
            <input
              name="salaryMin"
              type="number"
              min={0}
              step="0.01"
              defaultValue={profile?.salary?.minimum}
            />
          </label>
          <label>
            Máximo
            <input
              name="salaryMax"
              type="number"
              min={0}
              step="0.01"
              defaultValue={profile?.salary?.maximum}
            />
          </label>
          <label>
            Moeda
            <input
              name="salaryCurrency"
              defaultValue={profile?.salary?.currency ?? "BRL"}
              maxLength={3}
            />
          </label>
        </details>
      )}
      {profile && (
        <>
          <label>
            <input
              name="archived"
              type="checkbox"
              defaultChecked={profile.archived}
            />{" "}
            Arquivada
          </label>
          <Select
            label="Cargo sucessor ao arquivar"
            name="successorId"
            initial={profile.successorId ?? ""}
            options={[
              ["", "Sem sucessor"],
              ...items
                .filter((item) => item.id !== profile.id && !item.archived)
                .map((item): [string, string] => [item.id, item.title]),
            ]}
          />
        </>
      )}
    </Form>
  );
  return (
    <Workspace>
      <div className="formal-toolbar">
        <button aria-pressed={!practicing} onClick={() => open("/cargos")}>
          Catálogo
        </button>
        <button
          aria-pressed={practicing}
          onClick={() => open("/cargos/escuta")}
        >
          Escuta da prática
        </button>
        {c.bootstrap.modules.goals && (
          <button onClick={() => open("/goals/patterns")}>
            Padrões de metas
          </button>
        )}
      </div>
      <Feedback error={error || history.error} busy={busy} />
      {practicing ? (
        <Practice
          context={c}
          data={catalog.data}
          tick={tick}
          refresh={refresh}
        />
      ) : (
        <>
          <div className="formal-toolbar">
            <label>
              Buscar cargo
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
            <Select
              label="Família"
              value={family}
              onChange={setFamily}
              options={[
                ["", "Todas"],
                ...families.map((x): [string, string] => [x, x]),
              ]}
            />
            <Select
              label="Filtrar por grade"
              value={grade}
              onChange={setGrade}
              options={[
                ["", "Todas"],
                ...grades.map((item): [string, string] => [item, item]),
              ]}
            />
            <Select
              label="Visualização"
              value={view}
              onChange={setView}
              options={[
                ["table", "Tabela"],
                ["matrix", "Matriz família × grade"],
                ["cards", "Por família"],
              ]}
            />
            <label>
              <input
                type="checkbox"
                checked={incomplete}
                onChange={(event) => setIncomplete(event.target.checked)}
              />{" "}
              Só fichas incompletas
            </label>
          </div>
          <div className={selected ? "formal-columns" : ""}>
            <div className="formal-stack">
              <Block title="Catálogo de cargos">
                {baseCatalog.data?.available && (
                  <details>
                    <summary>Coleções na Base de conhecimento</summary>
                    <p>
                      As coleções são atualizadas ao salvar fichas. As faixas
                      salariais e as respostas da escuta ficam em Cargos.
                    </p>
                    {baseCatalog.data.pages.map((page) => (
                      <button
                        key={page.id}
                        onClick={() => c.navigate("/knowledge/" + page.id)}
                      >
                        {page.title} · {page.records}{" "}
                        {page.records === 1 ? "cargo" : "cargos"}
                      </button>
                    ))}
                    {c.bootstrap.membership.orgRole === "OWNER" && (
                      <button
                        disabled={busy}
                        onClick={() => void save("/positions/base-catalog", {})}
                      >
                        {baseCatalog.data.pages.length
                          ? "Sincronizar com a Base"
                          : "Publicar catálogo na Base"}
                      </button>
                    )}
                  </details>
                )}
                {list.length === 0 ? (
                  <p>Nenhum cargo neste recorte.</p>
                ) : view === "matrix" ? (
                  <div className="formal-responsive-table">
                    <table aria-label="Matriz família por grade">
                      <thead>
                        <tr>
                          <th scope="col">Família</th>
                          {[...grades, ""].map((level) => (
                            <th key={level} scope="col">
                              {level || "Sem grade"}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {families
                          .filter((group) =>
                            list.some((p) => p.family === group),
                          )
                          .map((group) => (
                            <tr key={group}>
                              <th scope="row">{group}</th>
                              {[...grades, ""].map((level) => (
                                <td key={level}>
                                  {list
                                    .filter(
                                      (p) =>
                                        p.grade === level && p.family === group,
                                    )
                                    .map((p) => (
                                      <button
                                        key={p.id}
                                        onClick={() => open("/cargos/" + p.id)}
                                      >
                                        {p.title}
                                      </button>
                                    ))}
                                </td>
                              ))}
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                ) : view === "table" ? (
                  <div className="formal-responsive-table">
                    <table>
                      <thead>
                        <tr>
                          {[
                            "Cargo",
                            "Família",
                            "Grade",
                            "Posições",
                            "Ficha",
                          ].map((h) => (
                            <th key={h}>{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {list.map((p) => (
                          <tr key={p.id}>
                            <th>
                              <button
                                aria-current={p.id === selected?.id}
                                onClick={() => open("/cargos/" + p.id)}
                              >
                                {p.title}
                                {p.archived ? " · Arquivada" : ""}
                              </button>
                            </th>
                            <td>{p.family}</td>
                            <td>{p.grade || "—"}</td>
                            <td>
                              {p.occupancy
                                ? p.occupancy.occupied +
                                  " de " +
                                  p.occupancy.positions
                                : "—"}
                            </td>
                            <td>
                              {missing(p)
                                ? missing(p) + " campos pendentes"
                                : "Completa"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  families
                    .filter((f) => list.some((p) => p.family === f))
                    .map((f) => (
                      <section key={f}>
                        <h3>{f}</h3>
                        <div className="formal-cards">
                          {list
                            .filter((p) => p.family === f)
                            .map((p) => (
                              <button
                                className="formal-card"
                                key={p.id}
                                onClick={() => open("/cargos/" + p.id)}
                              >
                                {p.title} · {p.grade || "Sem grade"}
                              </button>
                            ))}
                        </div>
                      </section>
                    ))
                )}
              </Block>
              {capabilities.manage && (
                <>
                  <details className="formal-block">
                    <summary>Novo cargo</summary>
                    {edit()}
                  </details>
                  <details className="formal-block">
                    <summary>Propriedades da ficha</summary>
                    <ul>
                      {fields.map((f) => (
                        <li key={f.id}>
                          <PositionFieldEdit
                            context={c}
                            field={f}
                            refresh={refresh}
                          />
                        </li>
                      ))}
                    </ul>
                    <Form
                      label="Adicionar propriedade"
                      busy={busy}
                      onSubmit={(form) =>
                        void save("/positions/fields", {
                          label: str(form, "label"),
                          type: fieldType,
                          required: form.has("required"),
                          options:
                            fieldType === "CHOICE"
                              ? str(form, "options")
                                  .split("\n")
                                  .map((x) => x.trim())
                                  .filter(Boolean)
                              : [],
                        })
                      }
                    >
                      <label>
                        Nome
                        <input name="label" required maxLength={180} />
                      </label>
                      <Select
                        label="Tipo"
                        options={[
                          ["TEXT", "Texto"],
                          ["NUMBER", "Número"],
                          ["DATE", "Data"],
                          ["CHOICE", "Seleção"],
                          ["BOOLEAN", "Sim ou não"],
                        ]}
                        value={fieldType}
                        onChange={setFieldType}
                      />
                      {fieldType === "CHOICE" && (
                        <label>
                          Opções · uma por linha
                          <textarea name="options" required />
                        </label>
                      )}
                      <label>
                        <input type="checkbox" name="required" /> Obrigatório
                        para completar a ficha
                      </label>
                    </Form>
                  </details>
                </>
              )}
            </div>
            {selected && (
              <aside
                className="formal-drawer"
                aria-label="Ficha do cargo"
                onKeyDown={(e) => {
                  if (e.key === "Escape") open("/cargos");
                }}
              >
                <Block title={selected.title}>
                  <div className="formal-row">
                    <button onClick={() => open("/cargos")}>
                      Fechar ficha
                    </button>
                    {capabilities.manage && (
                      <button onClick={() => setEditing(!editing)}>
                        {editing ? "Fechar edição" : "Editar ficha"}
                      </button>
                    )}
                  </div>
                  {editing ? (
                    edit(selected)
                  ) : (
                    <>
                      <p>
                        {selected.family} · {selected.grade || "Sem grade"} ·
                        versão {selected.version}
                      </p>
                      <h3>Propósito</h3>
                      <p>
                        {toPlainText(selected.definition.purpose) ||
                          "Sem propósito descrito"}
                      </p>
                      <h3>Responsabilidades</h3>
                      <ul>
                        {selected.definition.responsibilities.map((r) => (
                          <li key={r.id}>{r.text}</li>
                        ))}
                      </ul>
                      <h3>Requisitos</h3>
                      <p>
                        {toPlainText(selected.definition.requirements) ||
                          "Sem requisitos descritos"}
                      </p>
                      {selected.definition.specialization && (
                        <>
                          <h3>
                            {selected.definition.specialization.kind ===
                            "COMPETENCIES"
                              ? "Competências"
                              : "Referência normativa"}
                          </h3>
                          <p>
                            {toPlainText(
                              selected.definition.specialization.content,
                            )}
                          </p>
                        </>
                      )}
                      {selected.basePage && (
                        <button
                          onClick={() => open(selected.basePage!.destination)}
                        >
                          Abrir na Base · {selected.basePage.title}
                        </button>
                      )}
                      <dl>
                        {fields.map((f) => (
                          <div key={f.id}>
                            <dt>{f.label}</dt>
                            <dd>
                              {typeof selected.fieldValues[f.id] === "boolean"
                                ? selected.fieldValues[f.id]
                                  ? "Sim"
                                  : "Não"
                                : (selected.fieldValues[f.id] ?? "—")}
                            </dd>
                          </div>
                        ))}
                      </dl>
                      {selected.salary && (
                        <p>
                          Faixa salarial · {selected.salary.minimum} a{" "}
                          {selected.salary.maximum} {selected.salary.currency}
                        </p>
                      )}
                      {selected.successorId && (
                        <button
                          onClick={() =>
                            open("/cargos/" + selected.successorId)
                          }
                        >
                          Cargo sucessor ·{" "}
                          {items.find(
                            (item) => item.id === selected.successorId,
                          )?.title ?? "Abrir ficha"}
                        </button>
                      )}
                      {c.bootstrap.modules.goals && !selected.archived && (
                        <button
                          onClick={() =>
                            c.navigate("/goals/patterns?profile=" + selected.id)
                          }
                        >
                          Definir padrão de objetivo para este cargo
                        </button>
                      )}
                      {selected.occupancy && (
                        <>
                          <p>
                            {selected.occupancy.occupied} ocupadas ·{" "}
                            {selected.occupancy.positions -
                              selected.occupancy.occupied}{" "}
                            vagas
                          </p>
                          {!!selected.occupancy.seats?.length && (
                            <ul>
                              {selected.occupancy.seats.map((seat) => (
                                <li key={seat.id}>
                                  <button
                                    onClick={() =>
                                      c.navigate("/organograma?item=" + seat.id)
                                    }
                                  >
                                    {seat.label} ·{" "}
                                    {seat.memberId ? "Ocupada" : "Vaga"}
                                  </button>
                                </li>
                              ))}
                            </ul>
                          )}
                          <ul>
                            {selected.occupancy.members.map((id) => (
                              <li key={id}>
                                <button
                                  onClick={() => c.navigate("/members/" + id)}
                                >
                                  {c.members.find((m) => m.id === id)
                                    ?.displayName ?? "Pessoa ocupante"}
                                </button>
                              </li>
                            ))}
                          </ul>
                        </>
                      )}
                      <details>
                        <summary>Histórico da ficha</summary>
                        <ul>
                          {history.data?.items.map((item) => (
                            <li key={item.version}>
                              Versão {item.version} ·{" "}
                              {new Date(item.at).toLocaleString("pt-BR")}
                            </li>
                          ))}
                        </ul>
                      </details>
                    </>
                  )}
                </Block>
              </aside>
            )}
          </div>
        </>
      )}
    </Workspace>
  );
}
export const feature: FeatureDefinition = {
  id: "positions",
  module: "structure",
  label: "Cargos",
  matches: (path) => /^\/cargos(?:[/?]|$)/.test(path),
  Component: Positions,
};
