import { DetailDrawer } from "./DetailDrawer";
import { DetailList } from "./DetailList";
import { GuidedForm, GuidedPreview } from "./GuidedPreview";
import {
  Archive,
  ArrowUpRight,
  BookOpen,
  BriefcaseBusiness,
  ChevronDown,
  ClipboardList,
  Coins,
  Ellipsis,
  Filter,
  FileText,
  Grid2X2,
  List,
  Pencil,
  Plus,
  Search,
  SlidersHorizontal,
  Tags,
  Target,
  X,
} from "lucide-react";
import { PositionFieldEdit } from "./PositionFieldEdit";
import { useId, useRef, useState, type ReactNode, type Ref } from "react";
import type { FeatureContext, FeatureDefinition } from "../../feature-contract";
import { useLocalization } from "../../localization";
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
function ProfileSection({
  title,
  hint,
  icon,
  open,
  sectionRef,
  children,
}: {
  title: string;
  hint?: string;
  icon: ReactNode;
  open?: boolean;
  sectionRef?: Ref<HTMLDetailsElement>;
  children: ReactNode;
}) {
  return (
    <details className="formal-profile-section" open={open} ref={sectionRef}>
      <summary>
        <span className="formal-profile-section-icon" aria-hidden="true">
          {icon}
        </span>
        <span>
          <strong>{title}</strong>
          {hint && <small>{hint}</small>}
        </span>
        <ChevronDown
          className="formal-profile-chevron"
          size={15}
          aria-hidden="true"
        />
      </summary>
      <div className="formal-profile-section-body">{children}</div>
    </details>
  );
}
function ProfileDescription({
  profile,
  children,
}: {
  profile?: Profile;
  children: ReactNode;
}) {
  const [template, setTemplate] = useState(profile?.template ?? "CLASSIC");
  const description = useRef<HTMLDetailsElement>(null);
  return (
    <>
      <ProfileSection
        title="Identificação e modelo"
        hint={
          profile &&
          [
            profile.family,
            profile.grade,
            templates.find(([key]) => key === template)?.[1],
          ]
            .filter(Boolean)
            .join(" · ")
        }
        icon={<Tags size={17} />}
        open={!profile}
      >
        {children}
        <Select
          label="Modelo"
          name="template"
          options={templates}
          value={template}
          onChange={(next) => {
            setTemplate(next);
            if (description.current) description.current.open = true;
          }}
        />
      </ProfileSection>
      <ProfileSection
        title="Descrição do cargo"
        hint="Propósito, responsabilidades e requisitos"
        icon={<FileText size={17} />}
        open={!!profile}
        sectionRef={description}
      >
        <DefinitionInputs current={profile?.definition} template={template} />
      </ProfileSection>
    </>
  );
}

function ProfileDraftPreview({ profile, draft }: { profile?: Profile; draft: FormData | null }) {
  const title = draft ? str(draft, "title") : profile?.title;
  const family = draft ? str(draft, "family") : profile?.family;
  const grade = draft ? str(draft, "grade") : profile?.grade;
  const template = draft ? str(draft, "template") : profile?.template ?? "CLASSIC";
  const purpose = draft ? str(draft, "purpose") : profile && toPlainText(profile.definition.purpose);
  return (
    <GuidedPreview title="Prévia no catálogo" hint="Família e grade determinam onde a ficha aparece na matriz.">
      <div className="guided-preview-card guided-profile-card">
          <BriefcaseBusiness size={16} aria-hidden="true" />
          <div>
            <small>{templates.find(([key]) => key === template)?.[1]}</small>
            <strong>{title || "Título do cargo"}</strong>
          </div>
      </div>
      <dl className="guided-facts guided-facts-row">
        <div><dt>Família</dt><dd>{family || "A definir"}</dd></div>
        <div><dt>Grade</dt><dd>{grade || "Sem grade"}</dd></div>
        <div><dt>Conteúdo da ficha</dt><dd>{
          template === "COMPETENCIES" ? "Propósito, responsabilidades, requisitos e competências"
            : template === "PUBLIC" ? "Propósito, responsabilidades, requisitos e atribuições estatutárias"
              : "Propósito, responsabilidades e requisitos"
        }</dd></div>
      </dl>
      {purpose && <p className="guided-preview-purpose">{purpose}</p>}
      <p className="guided-preview-note">{profile?.occupancy?.positions
        ? `${profile.occupancy.occupied} de ${profile.occupancy.positions} posições vinculadas estão ocupadas.`
        : "Vincule a ficha a uma posição no Organograma para acompanhar a ocupação."}</p>
    </GuidedPreview>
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
                <header className="formal-practice-heading">
                  <small>Escuta da prática</small>
                  <h3>
                    {current
                      ? "O que você faz como " + current.title + "?"
                      : "Como você exerce esta função?"}
                  </h3>
                  <p>
                    Marque a frequência com que exerce cada responsabilidade.
                  </p>
                </header>
                <details className="formal-practice-privacy" open>
                  <summary>Privacidade das respostas</summary>
                  <p>
                    O coletivo vê frequências aproximadas após o encerramento e
                    a partir de cinco respostas. As respostas individuais ficam
                    fora do resultado.
                  </p>
                  <p>Até o envio, o rascunho fica nesta aba.</p>
                </details>
                {Object.keys(savedDraft).length > 0 && (
                  <p role="status">Rascunho recuperado nesta aba.</p>
                )}
                <div className="formal-practice-questions">
                  {selected.questions.map((q) => (
                    <fieldset key={q.id} className="formal-practice-question">
                      <legend>
                        {q.text}
                        {!q.described && " · Fora da ficha"}
                      </legend>
                      <div className="formal-practice-scale">
                        {["Não exerço", "Às vezes", "Sempre"].map(
                          (option, index) => (
                            <label key={option}>
                              <input
                                required
                                type="radio"
                                name={q.id}
                                value={index}
                                defaultChecked={
                                  savedDraft[q.id] === String(index)
                                }
                              />
                              <span>{option}</span>
                            </label>
                          ),
                        )}
                      </div>
                    </fieldset>
                  ))}
                </div>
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
                  <div className="formal-practice-results">
                    {[true, false].map((described) => {
                      const questions = selected.questions.filter(
                        (q) => q.described === described,
                      );
                      return (
                        questions.length > 0 && (
                          <section key={String(described)}>
                            <h4>
                              {described
                                ? "Responsabilidades da ficha"
                                : "Práticas fora da ficha"}
                            </h4>
                            {questions.map((q) => {
                              const frequency = result.data?.items.find(
                                (item) => item.id === q.id,
                              )?.frequency;
                              return (
                                <div
                                  className="formal-practice-result"
                                  key={q.id}
                                >
                                  <strong>{q.text}</strong>
                                  {frequency == null ? (
                                    <span>Sem frequência disponível</span>
                                  ) : (
                                    <>
                                      <meter
                                        value={frequency}
                                        min={0}
                                        max={100}
                                        aria-label={
                                          "Frequência aproximada · " + q.text
                                        }
                                      />
                                      <span>{frequency}%</span>
                                    </>
                                  )}
                                </div>
                              );
                            })}
                          </section>
                        )
                      );
                    })}
                  </div>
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
  const { formatNumber } = useLocalization();
  const fromGoalPattern = new URLSearchParams(c.path.split("?")[1]).get("criar") === "para-padrao";
  const [tick, setTick] = useState(0),
    [search, setSearch] = useState(""),
    [family, setFamily] = useState(""),
    [grade, setGrade] = useState(""),
    [incomplete, setIncomplete] = useState(false),
    [view, setView] = useState("matrix"),
    [creating, setCreating] = useState(fromGoalPattern),
    [editing, setEditing] = useState(false),
    [fieldType, setFieldType] = useState("TEXT");
  const [catalogTool, setCatalogTool] = useState<"base" | "properties" | null>(
    null,
  );
  const filterId = useId();
  const toolsId = useId();
  const panelId = useId();
  const tools = useRef<HTMLDivElement>(null);
  const toolsButton = useRef<HTMLButtonElement>(null);
  const panelHeading = useRef<HTMLHeadingElement>(null);
  const profileHeadingId = useId();
  const profileOrigin = useRef<HTMLElement | null>(null);

  const filtersCount = Number(!!family) + Number(!!grade);
  function showCatalogTool(tool: "base" | "properties") {
    tools.current?.hidePopover();
    setCatalogTool(tool);
    requestAnimationFrame(() => panelHeading.current?.focus());
  }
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
  const membersById = new Map(c.members.map((member) => [member.id, member]));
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
    setCreating(false);
    c.navigate(path);
  }
  function openProfile(id: string, origin: HTMLElement) {
    profileOrigin.current = origin;
    open("/cargos/" + id);
    requestAnimationFrame(() =>
      document.getElementById(profileHeadingId)?.focus(),
    );
  }
  function closeProfile() {
    if (busy) return;
    if (editing) {
      setEditing(false);
      document.getElementById(profileHeadingId)?.focus();
      return;
    }
    open("/cargos");
    requestAnimationFrame(() => profileOrigin.current?.focus());
  }
  const edit = (profile?: Profile) => (
    <div
      className="formal-profile-editor"
      onInvalidCapture={(event) => {
        if (event.target instanceof HTMLElement) {
          const section = event.target.closest<HTMLDetailsElement>(
            ".formal-profile-section",
          );
          if (section) section.open = true;
        }
      }}
    >
      <GuidedForm
        key={profile ? profile.id + ":" + profile.version : "novo"}
        preview={(draft) => <ProfileDraftPreview profile={profile} draft={draft} />}
        id={profile && "position-edit-" + profile.id}
        label={profile ? undefined : "Criar ficha"}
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
          if (saved) open(fromGoalPattern && !profile
            ? "/goals/patterns?profile=" + saved.id
            : "/cargos/" + saved.id);
        }}
      >
        <ProfileDescription profile={profile}>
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
              list={profileHeadingId + "-families-" + (profile?.id ?? "new")}
              maxLength={180}
              defaultValue={profile?.family}
            />
            <datalist id={profileHeadingId + "-families-" + (profile?.id ?? "new")}>
              {families.map((family) => <option key={family} value={family} />)}
            </datalist>
          </label>
          <label>
            Grade
            <input name="grade" list={profileHeadingId + "-grades-" + (profile?.id ?? "new")} maxLength={40} defaultValue={profile?.grade} />
            <datalist id={profileHeadingId + "-grades-" + (profile?.id ?? "new")}>
              {grades.map((grade) => <option key={grade} value={grade} />)}
            </datalist>
          </label>
        </ProfileDescription>
        <ProfileSection
          title="Propriedades e vínculos"
          hint="Campos da organização e página da Base"
          icon={<SlidersHorizontal size={17} />}
        >
          {fields.map((f) => (
            <FieldValue
              key={f.id}
              field={f}
              value={profile?.fieldValues[f.id]}
            />
          ))}
          <label>
            Página da Base vinculada
            <input
              name="basePage"
              defaultValue={profile?.basePage?.id}
              placeholder="ID ou endereço da página"
            />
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
        </ProfileSection>
        {capabilities.salary && (
          <ProfileSection title="Faixa salarial" icon={<Coins size={17} />}>
            <div className="formal-profile-pay">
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
            </div>
            <label>
              Moeda
              <input
                name="salaryCurrency"
                defaultValue={profile?.salary?.currency ?? "BRL"}
                maxLength={3}
              />
            </label>
          </ProfileSection>
        )}
        {profile && (
          <ProfileSection
            title="Ciclo de vida"
            hint="Arquivamento e sucessão"
            icon={<Archive size={17} />}
          >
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
          </ProfileSection>
        )}
      </GuidedForm>
    </div>
  );
  const catalogTotals = list.reduce(
    (total, item) => ({
      positions: total.positions + (item.occupancy?.positions ?? 0),
      open:
        total.open +
        ((item.occupancy?.positions ?? 0) - (item.occupancy?.occupied ?? 0)),
      pending: total.pending + Number(missing(item) > 0),
    }),
    { positions: 0, open: 0, pending: 0 },
  );
  const requiredFields = fields.filter((field) => field.required).length;
  const gradeColumns = grade
    ? [grade]
    : [...grades, ...(items.some((item) => !item.grade) ? [""] : [])];
  function matrixCard(profile: Profile) {
    const positions = profile.occupancy?.positions ?? 0;
    const filled = profile.occupancy?.occupied ?? 0;
    const pending = missing(profile);
    const fraction = requiredFields ? 1 - pending / requiredFields : 1;
    return (
      <button
        className="formal-catalog-card"
        key={profile.id}
        aria-current={profile.id === selected?.id}
        onClick={(event) => openProfile(profile.id, event.currentTarget)}
      >
        <strong>
          {profile.title}
          {profile.archived && " · Arquivada"}
        </strong>
        <span className="formal-catalog-card-data">
          {profile.occupancy && (
            <span
              className="formal-seat-strip"
              role="img"
              aria-label={filled + " de " + positions + " posições ocupadas"}
            >
              {Array.from({ length: Math.min(8, positions) }, (_, index) => (
                <i key={index} data-vacant={index >= Math.min(8, filled)} />
              ))}
              {positions > 8 && <small>+{positions - 8}</small>}
            </span>
          )}
          {positions > filled && (
            <span className="formal-catalog-vacancy">
              {positions - filled} {positions - filled === 1 ? "vaga" : "vagas"}
            </span>
          )}
          <svg
            className="formal-catalog-completeness"
            width="20"
            height="20"
            viewBox="0 0 20 20"
            role="img"
            aria-label={
              pending
                ? pending + " campos obrigatórios pendentes"
                : "Ficha completa"
            }
          >
            <title>
              {pending
                ? pending + " campos obrigatórios pendentes"
                : "Ficha completa"}
            </title>
            <circle cx="10" cy="10" r="7" />
            <circle
              cx="10"
              cy="10"
              r="7"
              pathLength="1"
              strokeDasharray={fraction + " 1"}
              transform="rotate(-90 10 10)"
            />
          </svg>
        </span>
      </button>
    );
  }
  return (
    <Workspace>
      <nav className="formal-catalog-nav" aria-label="Cargos">
        <button
          aria-current={!practicing ? "page" : undefined}
          onClick={() => open("/cargos")}
        >
          <BriefcaseBusiness size={16} aria-hidden="true" /> Catálogo
        </button>
        <button
          aria-current={practicing ? "page" : undefined}
          onClick={() => open("/cargos/escuta")}
        >
          <ClipboardList size={16} aria-hidden="true" /> Escuta da prática
        </button>
        {c.bootstrap.modules.goals && (
          <button onClick={() => open("/goals/patterns")}>
            <Target size={16} aria-hidden="true" /> Padrões de metas
          </button>
        )}
      </nav>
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
          <div className="formal-toolbar formal-catalog-toolbar">
            <div
              className="formal-view-switch"
              role="group"
              aria-label="Visualização"
            >
              <button
                aria-pressed={view === "matrix"}
                onClick={() => setView("matrix")}
              >
                <Grid2X2 size={16} /> Matriz
              </button>
              <button
                aria-pressed={view === "table"}
                onClick={() => setView("table")}
              >
                <List size={16} /> Lista
              </button>
              <button
                aria-pressed={view === "cards"}
                onClick={() => setView("cards")}
              >
                <BriefcaseBusiness size={16} /> Famílias
              </button>
            </div>
            <label className="formal-catalog-search">
              <span className="formal-visually-hidden">Buscar cargo</span>
              <Search size={16} />
              <input
                value={search}
                placeholder="Buscar cargo ou família"
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
            <div className="formal-catalog-actions">
              <button
                className="formal-tool formal-catalog-filter"
                type="button"
                popoverTarget={filterId}
                aria-label="Filtrar catálogo"
                aria-haspopup="dialog"
                data-filtered={filtersCount > 0}
              >
                <Filter size={16} aria-hidden="true" /> <span>Filtros</span>
                {filtersCount > 0 && (
                  <b aria-label={filtersCount + " filtros ativos"}>
                    {filtersCount}
                  </b>
                )}
              </button>
              <div
                className="formal-popover formal-catalog-filter-menu"
                id={filterId}
                popover="auto"
                role="dialog"
                aria-label="Filtros do catálogo"
              >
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
                    ...grades.map((x): [string, string] => [x, x]),
                  ]}
                />
                {filtersCount > 0 && (
                  <button
                    onClick={() => {
                      setFamily("");
                      setGrade("");
                    }}
                  >
                    Limpar filtros
                  </button>
                )}
              </div>
              {(baseCatalog.data?.available || capabilities.manage) && (
                <>
                  <button
                    ref={toolsButton}
                    className="formal-tool formal-icon-tool"
                    type="button"
                    popoverTarget={toolsId}
                    title="Ferramentas do catálogo"
                    aria-label="Ferramentas do catálogo"
                    aria-haspopup="dialog"
                  >
                    <Ellipsis size={19} aria-hidden="true" />
                  </button>
                  <div
                    className="formal-popover formal-catalog-tools-menu"
                    ref={tools}
                    id={toolsId}
                    popover="auto"
                    role="dialog"
                    aria-label="Ferramentas do catálogo"
                  >
                    {capabilities.manage && (
                      <button
                        onClick={() => showCatalogTool("properties")}
                        aria-current={
                          catalogTool === "properties" ? "true" : undefined
                        }
                      >
                        <SlidersHorizontal size={16} aria-hidden="true" />{" "}
                        Propriedades da ficha
                      </button>
                    )}
                    {baseCatalog.data?.available && (
                      <button
                        onClick={() => showCatalogTool("base")}
                        aria-current={
                          catalogTool === "base" ? "true" : undefined
                        }
                      >
                        <BookOpen size={16} aria-hidden="true" /> Coleções na
                        Base de conhecimento
                      </button>
                    )}
                  </div>
                </>
              )}
              {capabilities.manage && (
                <button
                  className="primary formal-catalog-new"
                  aria-label="Novo cargo"
                  aria-expanded={creating}
                  onClick={() => setCreating(!creating)}
                >
                  <Plus size={17} aria-hidden="true" /> <span>Novo cargo</span>
                </button>
              )}
            </div>
          </div>
          {(baseCatalog.data?.available || capabilities.manage) && (
            <section
              className="formal-catalog-panel"
              hidden={
                !(
                  (catalogTool === "base" && baseCatalog.data?.available) ||
                  (catalogTool === "properties" && capabilities.manage)
                )
              }
              aria-labelledby={panelId}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  setCatalogTool(null);
                  toolsButton.current?.focus();
                }
              }}
            >
              <header>
                {catalogTool === "properties" ? (
                  <SlidersHorizontal size={18} aria-hidden="true" />
                ) : (
                  <BookOpen size={18} aria-hidden="true" />
                )}
                <h2 id={panelId} ref={panelHeading} tabIndex={-1}>
                  {catalogTool === "properties"
                    ? "Propriedades da ficha"
                    : "Coleções na Base de conhecimento"}
                </h2>
                <button
                  className="formal-icon-tool"
                  aria-label="Fechar painel do catálogo"
                  onClick={() => {
                    setCatalogTool(null);
                    toolsButton.current?.focus();
                  }}
                >
                  <X size={17} aria-hidden="true" />
                </button>
              </header>
              {capabilities.manage && (
                <div
                  className="formal-catalog-property-panel"
                  hidden={catalogTool !== "properties"}
                >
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
                    <h3>Nova propriedade</h3>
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
                      <input type="checkbox" name="required" /> Obrigatório para
                      completar a ficha
                    </label>
                  </Form>
                </div>
              )}
              {baseCatalog.data?.available && (
                <div
                  className="formal-catalog-base-panel"
                  hidden={catalogTool !== "base"}
                >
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
                </div>
              )}
            </section>
          )}
          {creating && capabilities.manage && <Block title="Nova ficha de cargo">
            {fromGoalPattern && <button type="button" onClick={() => open("/goals/patterns")}>
              Voltar aos padrões de metas
            </button>}
            {edit()}
          </Block>}
          <div className="formal-stat-strip" aria-label="Resumo do catálogo">
            <div>
              <strong>{list.length}</strong>
              <span>cargos</span>
            </div>
            <div>
              <strong>{new Set(list.map((item) => item.family)).size}</strong>
              <span>famílias</span>
            </div>
            <div>
              <strong>{catalogTotals.positions}</strong>
              <span>posições</span>
            </div>
            <div data-tone="warning">
              <strong>{catalogTotals.open}</strong>
              <span>em aberto</span>
            </div>
            <button
              aria-pressed={incomplete}
              onClick={() => setIncomplete(!incomplete)}
            >
              <FileText size={15} />
              <strong>{catalogTotals.pending}</strong>
              <span>fichas incompletas</span>
            </button>
          </div>
          <div
            className={
              selected
                ? "formal-columns" + (editing ? " formal-profile-columns" : "")
                : ""
            }
          >
            <div className="formal-stack">
              <section className="formal-catalog-board">
                <h2 className="formal-visually-hidden">Catálogo de cargos</h2>
                {list.length === 0 ? (
                  <p>Nenhum cargo neste recorte.</p>
                ) : view === "matrix" ? (
                  <div
                    className="formal-responsive-table formal-catalog-matrix"
                    tabIndex={0}
                    aria-label="Rolagem da matriz"
                  >
                    <table
                      aria-label="Matriz família por grade"
                      style={{ minWidth: 144 + gradeColumns.length * 120 }}
                    >
                      <thead>
                        <tr>
                          <th scope="col">
                            Família <span>Grade →</span>
                          </th>
                          {gradeColumns.map((level) => (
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
                          .map((group) => {
                            const profiles = list.filter(
                              (item) => item.family === group,
                            );
                            const positions = profiles.reduce(
                              (sum, item) => sum + (item.occupancy?.positions ?? 0),
                              0,
                            );
                            return (
                              <tr key={group}>
                                <th scope="row">
                                  <strong>{group}</strong>
                                  <small>
                                    {profiles.length}{" "}
                                    {profiles.length === 1 ? "cargo" : "cargos"}{" "}
                                    ·{" "}
                                    {positions} {positions === 1 ? "posição" : "posições"}
                                  </small>
                                </th>
                                {gradeColumns.map((level) => {
                                  const matching = profiles.filter(
                                    (profile) => profile.grade === level,
                                  );
                                  return (
                                    <td
                                      key={level}
                                      data-empty={!matching.length}
                                    >
                                      {matching.map(matrixCard)}
                                    </td>
                                  );
                                })}
                              </tr>
                            );
                          })}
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
                                onClick={(event) =>
                                  openProfile(p.id, event.currentTarget)
                                }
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
                                onClick={(event) =>
                                  openProfile(p.id, event.currentTarget)
                                }
                              >
                                {p.title} · {p.grade || "Sem grade"}
                              </button>
                            ))}
                        </div>
                      </section>
                    ))
                )}
              </section>
            </div>
            {selected && (
              <DetailDrawer
                headingId={profileHeadingId}
                title={selected.title}
                kicker={[
                  selected.family,
                  selected.grade,
                  selected.archived ? "Arquivada" : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
                closeLabel={editing ? "Cancelar edição" : "Fechar ficha"}
                onClose={closeProfile}
                action={
                  editing ? (
                    <button
                      key="save"
                      className="primary"
                      type="submit"
                      form={"position-edit-" + selected.id}
                      disabled={busy}
                    >
                      Salvar ficha
                    </button>
                  ) : (
                    capabilities.manage && (
                      <button
                        key="edit"
                        className="formal-detail-icon"
                        type="button"
                        title="Editar ficha"
                        aria-label="Editar ficha"
                        onClick={() => setEditing(true)}
                      >
                        <Pencil size={16} aria-hidden="true" />
                      </button>
                    )
                  )
                }
              >
                {editing ? (
                  edit(selected)
                ) : (
                  <>
                    {selected.occupancy && (
                      <>
                        <div
                          className="formal-detail-stats"
                          aria-label="Ocupação do cargo"
                        >
                          <div>
                            <strong>{selected.occupancy.positions}</strong>
                            <span>Posições</span>
                          </div>
                          <div>
                            <strong>{selected.occupancy.occupied}</strong>
                            <span>Ocupadas</span>
                          </div>
                          <div>
                            <strong>
                              {selected.occupancy.positions -
                                selected.occupancy.occupied}
                            </strong>
                            <span>Vagas</span>
                          </div>
                        </div>
                        <section className="formal-detail-section">
                          <h3>Posições e ocupantes</h3>
                          {selected.occupancy.seats?.length ? (
                            <DetailList
                              key={selected.id}
                              items={selected.occupancy.seats}
                              searchLabel="Buscar posições ou ocupantes"
                              searchText={(seat) => seat.label + " " + (
                                seat.memberId
                                  ? membersById.get(seat.memberId)?.displayName ?? "Ocupada"
                                  : "Vaga"
                              )}
                              renderItem={(seat) => {
                                const member = seat.memberId ? membersById.get(seat.memberId) : undefined;
                                return (
                                  <div
                                    className="formal-detail-split-row"
                                    key={seat.id}
                                  >
                                    <button
                                      className="formal-detail-row"
                                      aria-label={
                                        seat.label +
                                        (seat.memberId
                                          ? " · Ocupada"
                                          : " · Vaga")
                                      }
                                      onClick={() =>
                                        c.navigate(
                                          "/organograma?item=" + seat.id,
                                        )
                                      }
                                    >
                                      <span>
                                        <strong>{seat.label}</strong>
                                        {!member && (
                                          <small>
                                            {seat.memberId ? "Ocupada" : "Vaga"}
                                          </small>
                                        )}
                                      </span>
                                      <ArrowUpRight
                                        size={14}
                                        aria-hidden="true"
                                      />
                                    </button>
                                    {member && (
                                      <button
                                        className="formal-detail-link"
                                        onClick={() =>
                                          c.navigate("/members/" + member.id)
                                        }
                                      >
                                        {member.displayName}
                                      </button>
                                    )}
                                  </div>
                                );
                              }}
                            />
                          ) : selected.occupancy.members.length ? (
                            <DetailList
                              key={selected.id}
                              items={selected.occupancy.members}
                              searchLabel="Buscar ocupantes"
                              searchText={(id) => membersById.get(id)?.displayName ?? "Pessoa ocupante"}
                              renderItem={(id) => (
                                <button
                                  className="formal-detail-row"
                                  key={id}
                                  onClick={() => c.navigate("/members/" + id)}
                                >
                                  <strong>
                                    {membersById.get(id)?.displayName ?? "Pessoa ocupante"}
                                  </strong>
                                  <ArrowUpRight size={14} aria-hidden="true" />
                                </button>
                              )}
                            />
                          ) : (
                            <p>Nenhuma posição vinculada visível.</p>
                          )}
                        </section>
                      </>
                    )}
                    <section className="formal-detail-section">
                      <h3>Propósito</h3>
                      <p>
                        {toPlainText(selected.definition.purpose) ||
                          "Sem propósito descrito"}
                      </p>
                      <h3>Responsabilidades</h3>
                      {selected.definition.responsibilities.length ? (
                        <ul>
                          {selected.definition.responsibilities.map((item) => (
                            <li key={item.id}>{item.text}</li>
                          ))}
                        </ul>
                      ) : (
                        <p>Sem responsabilidades descritas.</p>
                      )}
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
                    </section>
                    {(fields.length > 0 ||
                      selected.salary ||
                      selected.basePage ||
                      selected.successorId) && (
                      <ProfileSection
                        title="Propriedades e vínculos"
                        icon={<SlidersHorizontal size={17} />}
                      >
                        {fields.length > 0 && (
                          <dl className="formal-detail-definition">
                            {fields.map((field) => (
                              <div key={field.id}>
                                <dt>{field.label}</dt>
                                <dd>
                                  {typeof selected.fieldValues[field.id] ===
                                  "boolean"
                                    ? selected.fieldValues[field.id]
                                      ? "Sim"
                                      : "Não"
                                    : (selected.fieldValues[field.id] ?? "—")}
                                </dd>
                              </div>
                            ))}
                          </dl>
                        )}
                        {selected.salary && (
                          <p>
                            Faixa salarial · {formatNumber(selected.salary.minimum, {
                              style: "currency", currency: selected.salary.currency,
                            })} a {formatNumber(selected.salary.maximum, {
                              style: "currency", currency: selected.salary.currency,
                            })}
                          </p>
                        )}
                        {selected.basePage && (
                          <button
                            className="formal-detail-link"
                            onClick={() => open(selected.basePage!.destination)}
                          >
                            Abrir na Base · {selected.basePage.title}
                          </button>
                        )}
                        {selected.successorId && (
                          <button
                            className="formal-detail-link"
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
                      </ProfileSection>
                    )}
                    {c.bootstrap.modules.goals && !selected.archived && (
                      <button
                        className="formal-detail-link"
                        onClick={() =>
                          c.navigate("/goals/patterns?profile=" + selected.id)
                        }
                      >
                        Definir padrão de objetivo para este cargo
                      </button>
                    )}
                    <ProfileSection
                      title="Histórico da ficha"
                      hint={"Versão " + selected.version}
                      icon={<FileText size={17} />}
                    >
                      <ul>
                        {history.data?.items.map((item) => (
                          <li key={item.version}>
                            Versão {item.version} ·{" "}
                            {new Date(item.at).toLocaleString("pt-BR")}
                          </li>
                        ))}
                      </ul>
                    </ProfileSection>
                  </>
                )}
              </DetailDrawer>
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
