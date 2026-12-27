import { memberChoices, memberKeys, resolveMember } from "./import-members";
import { GuidedForm } from "./GuidedPreview";
import { PositionDraftPreview, UnitDraftPreview } from "./StructureDraftPreview";
import { DetailDrawer } from "./DetailDrawer";
import { DetailList } from "./DetailList";
import { InContext,showDecision } from "./Decisions";
import { FieldHelp } from "./FieldHelp";
import { organogramHelp } from "./organogram-help";
import {
  ArrowLeft,
  Building2,
  ChartNoAxesColumnIncreasing,
  Check,
  ChevronDown,
  CircleDot,
  Ellipsis,
  History as HistoryIcon,
  Layers3,
  Pencil,
  ArrowUpRight,
  Search,
  Settings2,
  Target,
  Upload,
  UserRound,
  UserRoundPlus,
  Workflow,
} from "lucide-react";
import { StructureMap, CapacityMap } from "./StructureMap";
import { OrganogramBuilder } from "./OrganogramBuilder";
import { OccupancyChange } from "./OccupancyChange";
import {
  type OrganogramEvidence,
  type DocumentRow,
} from "./document-extraction";
import { OrganogramScenarios } from "./OrganogramScenarios";
import { ResourcePanel } from "../platform";
import { hierarchy, pack } from "d3-hierarchy";
import { useEffect, useId, useRef, useState } from "react";
import type { FeatureContext, FeatureDefinition } from "../../feature-contract";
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
  type OrganogramData,
  type Unit,
  type Seat,
  type ProfileDigest,
} from "./shared";

type DraftRow = DocumentRow & { existingPositionId?: string };
type Draft = {
  id: string;
  sourceName: string;
  sourceRows: DraftRow[];
  plan: {
    conflicts: string[];
    positionsCount: number;
    updates?: number;
    bindings?: Record<string,string>;
    evidence?: OrganogramEvidence;
    originalRows?: DraftRow[];
    suggestions?: {
      field: "level" | "unit" | "parent";
      from: string;
      to: string;
    }[];
    units: { name: string }[];
  };
  version: number;
  stage: "DRAFT" | "PUBLISHED";
};
type Capture = { id: string; label: string; capturedAt: string };
type Live = {
  unitId: string;
  memberId: string;
  roleId: string;
  role: string;
  circleId: string;
  circle: string;
};
type GoalItem = {
  id: string;
  title: string;
  progress: { display: number | null };
  ownerId: string;
  ownerType: string;
  formalUnitId: string | null;
};
function equivalentRows(rows: DraftRow[]) {
  const seen = new Set<string>();
  return rows.filter((row) => {
    const fingerprint = JSON.stringify([
      row.level,
      row.unit,
      row.parent,
      row.position,
      row.positionKey,
      row.reportsTo,
      row.memberId,
      row.profileId,
      row.existingPositionId,
      row.sourcePage,
    ]);
    if (seen.has(fingerprint)) return false;
    seen.add(fingerprint);
    return true;
  });
}
function unchanged(a: DraftRow[], b: DraftRow[]) {
  return (
    a.length === b.length &&
    a.every((row, index) =>
      (
        [
          ...new Set([...Object.keys(row), ...Object.keys(b[index] ?? {})]),
        ] as (keyof DraftRow)[]
      ).every((key) => row[key] === b[index]?.[key]),
    )
  );
}
const blank = {
  level: "",
  unit: "",
  parent: "",
  position: "",
  positionKey: "",
  reportsTo: "",
  memberId: null,
  profileId: null,
};
const modes = [
  ["map", "Estrutura"],
  ["people", "Pessoas"],
  ["peers", "Comparar unidades"],
  ["me", "A partir de mim"],
  ["live", "Formal e vivo"],
  ["history", "Histórico"],
  ["import", "Importar"],
  ["settings", "Configurar níveis, unidades e posições"],
] as const;
const format = (value: number | null) =>
  value === null ? "Sem medição" : Math.round(value) + "%";
function csvTable(raw: string): Sheet {
  const separator = raw.split(/\r?\n/)[0].includes(";") ? ";" : ",";
  const rows: string[][] = [];
  let line: string[] = [],
    cell = "",
    quoted = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '"') {
      if (quoted && raw[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = !quoted;
    } else if (!quoted && (ch === separator || ch === "\n")) {
      line.push(cell.trim());
      cell = "";
      if (ch === "\n") {
        if (line.some(Boolean)) rows.push(line);
        line = [];
      }
    } else cell += ch;
  }
  if (quoted) throw Error("Confira as aspas no arquivo CSV.");
  line.push(cell.trim());
  if (line.some(Boolean)) rows.push(line);
  const [headers = [], ...records] = rows;
  return {
    headers: headers.map((x) => x.replace(/^\uFEFF/, "")),
    rows: records,
  };
}
const sourceFields = [
  ["nivel", "Nível", true],
  ["unidade", "Unidade", true],
  ["unidade_pai", "Unidade superior", false],
  ["posicao", "Posição", true],
  ["chave", "Chave", true],
  ["reporte", "Reporte", false],
  ["membro_id", "Matrícula ou ID da pessoa", false],
  ["cargo_id", "Ficha de cargo (ID)", false],
] as const;
const viewIcons = {
  map: Building2,
  people: UserRound,
  peers: ChartNoAxesColumnIncreasing,
  me: UserRound,
  live: Workflow,
  history: HistoryIcon,
  import: Upload,
  settings: Settings2,
};
const mapRepresentations = [
  ["tree", "Árvore", Workflow],
  ["layers", "Camadas", Layers3],
  ["circles", "Círculos", CircleDot],
] as const;
type Sheet = { headers: string[]; rows: string[][] };
function guessColumns(sheet: Sheet): Record<string, string> {
  return Object.fromEntries(
    sourceFields.map(([key]) => {
      const index = sheet.headers.findIndex(
        (header) => header.trim().toLowerCase() === key,
      );
      const match = key === "membro_id" && index < 0
        ? sheet.headers.findIndex(header => /^matr[ií]cula$/i.test(header.trim())) : index;
      return [key, match < 0 ? "" : String(match)];
    }),
  );
}
function mappedRows(sheet: Sheet, columns: Record<string, string>, ids: Set<string>, matches: Map<string,string>): DraftRow[] {
  const taken = Object.values(columns).filter(Boolean);
  if (taken.length !== new Set(taken).size)
    throw Error("Associe cada coluna a um único campo.");
  const required = sourceFields.filter(([, , needed]) => needed);
  if (required.some(([key]) => !columns[key]))
    throw Error("Associe todas as colunas obrigatórias.");
  if (!sheet.rows.length || sheet.rows.length > 750)
    throw Error("Use uma planilha com 1 a 750 linhas de dados.");
  return sheet.rows.map((row, index) => {
    const get = (key: string) =>
      (row[Number.parseInt(columns[key], 10)] ?? "").trim();
    if (required.some(([key]) => !get(key)))
      throw Error(
        "Preencha os campos obrigatórios na linha " + (index + 2) + ".",
      );
    return {
      level: get("nivel"),
      unit: get("unidade"),
      parent: get("unidade_pai"),
      position: get("posicao"),
      positionKey: get("chave"),
      ...(columns.reporte ? { reportsTo: get("reporte") } : {}),
      ...(columns.membro_id ? { memberId: resolveMember(get("membro_id"),ids,matches) } : {}),
      ...(columns.cargo_id ? { profileId: get("cargo_id") || null } : {}),
    };
  });
}

function EvidenceReadout({ source }: { source: OrganogramEvidence }) {
  return (
    <div className="formal-stack">
      <strong>{source.name}</strong>
      {source.pages.map((page) => (
        <details key={page.number}>
          <summary>
            {source.format === "PDF" ? "Página" : "Slide"} {page.number}
          </summary>
          {page.lines.length ? (
            <pre className="formal-excerpt">{page.lines.join("\n")}</pre>
          ) : (
            <p>Sem texto extraível.</p>
          )}
        </details>
      ))}
    </div>
  );
}
function ImportView({
  context: c,
  tick,
  refresh,
  members,
  profiles,
  positions,
}: {
  context: FeatureContext;
  tick: number;
  refresh: () => void;
  members: [string, string][];
  profiles: [string, string][];
  positions: [string, string][];
}) {
  const { data, error: readError } = useResource<{ items: Draft[] }>(
    c,
    "/organogram/imports",
    tick,
  );
  const [selected, setSelected] = useState(""),
    [rows, setRows] = useState<DraftRow[]>([]);
  const [remember, setRemember] = useState(false);
  const [evidence, setEvidence] = useState<OrganogramEvidence | null>(null),
    [reading, setReading] = useState(false);
  const [sampleRows, setSamples] = useState<DraftRow[]>([]);
  const documentEpoch = useRef(0);
  const [jobId, setJob] = useState(""),
    [jobTick, setJobTick] = useState(0);
  const job = useResource<{ state: string; errorCode?: string }>(
    c,
    jobId ? "/platform/jobs/" + jobId : null,
    jobTick,
  );
  const [file, setFile] = useState(""),
    [filename, setFilename] = useState("Estrutura.csv"),
    [sheet, setSheet] = useState<Sheet | null>(null),
    [columns, setColumns] = useState<Record<string, string>>({}),
    [error, setError] = useState("");
  const [editingRow,editRow] = useState<number | null>(null);
  const [matches,setMatches] = useState(new Map<string,string>());
  const [offset,setOffset] = useState(0);
  const ids = new Set(members.slice(1).map(([id]) => id));
  const keys = memberKeys(sheet?.rows ?? [], columns.membro_id, ids);
  const pending = Array.from(keys.keys()).filter(key => !ids.has(matches.get(key) ?? "")).length;
  function clearMatches() {
    setOffset(0);
    setMatches(new Map());
  }
  const active = data?.items.find((d) => d.id === selected);
  const labels = new Map(members);
  const seats = new Map(positions);
  const fields = {level:"Nível",unit:"Unidade",parent:"Unidade superior",position:"Posição",positionKey:"Chave",reportsTo:"Reporte"};
  const { save, busy, error: writeError } = useSave(c, refresh);
  return (
    <div className="formal-stack formal-import-workspace">
      <ol className="formal-stage-track" aria-label="Etapas da importação">
        {["Arquivo e prévia", "Conciliação", "Publicação"].map(
          (label, index) => (
            <li
              key={label}
              aria-current={
                (jobId ? 2 : active ? 1 : 0) === index ? "step" : undefined
              }
            >
              <span>{index + 1}</span>
              {label}
            </li>
          ),
        )}
      </ol>
      <Feedback
        error={error || (active?.stage !== "DRAFT" ? writeError : "") || readError || job.error}
        busy={busy}
      />
      {jobId && (
        <Block title="Publicação da estrutura">
          <p role="status">
            {job.data?.state === "COMPLETED"
              ? "Publicada"
              : job.data?.state === "FAILED"
                ? "Falha na publicação · " +
                  (job.data.errorCode ?? "consulte o job")
                : job.data?.state === "RUNNING"
                  ? "Em execução"
                  : "Na fila"}
          </p>
          <button
            onClick={() => {
              setJobTick((x) => x + 1);
              refresh();
            }}
          >
            Atualizar andamento
          </button>
          {job.data?.state === "COMPLETED" && (
            <button onClick={() => c.navigate("/organograma")}>
              Abrir estrutura publicada
            </button>
          )}
        </Block>
      )}
      <Block title="Arquivo e prévia">
        <p className="formal-muted">
          Colunas obrigatórias: nivel, unidade, posicao e chave. Reenvie com o
          mesmo nome de arquivo e as mesmas chaves para atualizar posições já
          importadas. Colunas de reporte, pessoa e cargo omitidas preservam os
          vínculos existentes.
        </p>
        <label>
          Arquivo CSV ou XLSX
          <input
            type="file"
            accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            onChange={async (event) => {
              const f = event.target.files?.[0];
              if (!f) return;
              clearMatches();
              if (f.size > 1024 * 1024) {
                setError("Escolha um CSV de até 1 MB.");
                return;
              }
              if (/\.xlsx$/i.test(f.name)) {
                if (f.size > 640_000) {
                  setError("Escolha um XLSX de até 640 KB.");
                  return;
                }
                setFilename(f.name);
                setFile("");
                setSheet(null);
                setError("");
                const bytes = new Uint8Array(await f.arrayBuffer());
                let binary = "";
                for (const byte of bytes) binary += String.fromCharCode(byte);
                const loaded = await save<Sheet>(
                  "/organogram/imports/columns",
                  { workbookBase64: btoa(binary) },
                );
                if (loaded) {
                  setSheet(loaded);
                  setColumns(guessColumns(loaded));
                }
                return;
              }
              setSheet(null);
              setFilename(f.name);
              void f
                .text()
                .then(setFile, () => setError("Não foi possível ler o CSV."));
            }}
          />
        </label>
        <label>
          Conteúdo do CSV
          <textarea
            className="formal-import"
            value={file}
            onChange={(event) => {
              clearMatches();
              setSheet(null);
              setFile(event.target.value);
            }}
            placeholder={
              "nivel;unidade;unidade_pai;posicao;chave;reporte\nDiretoria;Operações;;Diretora;D1;\nGerência;Atendimento;Operações;Gerente;G1;D1"
            }
          />
        </label>
        {file.trim() && !sheet && (
          <button
            type="button"
            onClick={() => {
              try {
                const next = csvTable(file);
                setSheet(next);
                setColumns(guessColumns(next));
                setError("");
              } catch (error) {
                setError(
                  error instanceof Error ? error.message : "CSV inválido.",
                );
              }
            }}
          >
            Mapear colunas do CSV
          </button>
        )}
        {sheet && (
          <details open>
            <summary>Mapeamento das colunas</summary>
            <div className="formal-toolbar">
              {sourceFields.map(([key, label, required]) => (
                <Select
                  key={key}
                  label={label + (required ? " · obrigatório" : "")}
                  value={columns[key] ?? ""}
                  options={[
                    ["", "Sem coluna"],
                    ...sheet.headers.map((header, index): [string, string] => [
                      String(index),
                      index + 1 + " · " + (header || "Sem título"),
                    ]),
                  ]}
                  onChange={(value) => {
                    if (key === "membro_id") clearMatches();
                    setColumns({ ...columns, [key]: value });
                  }}
                />
              ))}
            </div>
            <p>{sheet.rows.length} linhas na origem.</p>
            {columns.membro_id && <p>Uma célula vazia na coluna de pessoa deixa a posição vaga. Escolha “Sem coluna” para manter os ocupantes atuais.</p>}
          </details>
        )}
        {keys.size > 0 && (
          <section className="formal-match" aria-label="Identificar pessoas">
            <h3>Identificar pessoas</h3>
            <p>Escolha o cadastro de cada matrícula. Se houver nomes iguais, confira o ID com a pessoa antes de associar. A escolha vale só para este lote.</p>
            <p role="status">{keys.size - pending} de {keys.size} identificadas</p>
            {Array.from(keys).slice(offset,offset + 6).map(([key,lines]) =>
              <div className="formal-match-row" key={key}>
                <span><strong>{key}</strong><small>{lines.length === 1 ? "Linha " + lines[0] :
                  "Linhas " + lines.slice(0,4).join(", ") + (lines.length > 4 ? "…" : "")}</small></span>
                <Select label={"Pessoa para " + key}
                  value={matches.get(key) || ""}
                  options={[["","Escolha uma pessoa"], ...members.slice(1)]}
                  onChange={value => setMatches(new Map(matches).set(key,value))}/>
              </div>
            )}
            {keys.size > 6 && <div className="formal-toolbar">
              <button disabled={!offset} onClick={() => setOffset(offset - 6)}>Anteriores</button>
              <button disabled={offset + 6 >= keys.size} onClick={() => setOffset(offset + 6)}>Próximas</button>
            </div>}
          </section>
        )}
        <label>
          Extrair evidências de PDF ou apresentação PPTX
          <input
            type="file"
            accept=".pdf,.pptx"
            disabled={reading}
            onChange={async (event) => {
              const source = event.target.files?.[0];
              if (!source) return;
              const epoch = ++documentEpoch.current;
              setReading(true);
              setError("");
              setEvidence(null);
              setSamples([]);
              try {
                const { extractOrganogramDocument, suggestDocumentRows } =
                  await import("./document-extraction");
                const picked = await extractOrganogramDocument(source);
                let budget = 120000;
                picked.pages = picked.pages.map((page) => ({
                  ...page,
                  lines: page.lines.filter((line) => {
                    if (line.length > budget) return false;
                    budget -= line.length;
                    return true;
                  }),
                }));
                if (epoch !== documentEpoch.current) return;
                setEvidence(picked);
                setSamples(suggestDocumentRows(picked.pages).slice(0, 750));
              } catch (error) {
                if (epoch === documentEpoch.current)
                  setError(
                    error instanceof Error
                      ? error.message
                      : "Não foi possível ler o documento.",
                  );
              } finally {
                if (epoch === documentEpoch.current) setReading(false);
              }
            }}
          />
        </label>
        {reading && <p role="status">Extraindo texto do documento…</p>}
        {evidence && (
          <div className="formal-stack">
            <EvidenceReadout source={evidence} />
            <p>
              {sampleRows.length
                ? sampleRows.length === 1
                  ? "1 posição sugerida para conferir."
                  : sampleRows.length + " posições sugeridas para conferir."
                : "Organize manualmente o texto em posições. Se o documento contém apenas imagens, envie a versão com texto pesquisável."}
            </p>
            <button
              onClick={() => {
                setEvidence(null);
                setSamples([]);
              }}
            >
              Retirar evidência
            </button>
          </div>
        )}
        <button
          className="primary"
          disabled={(!file.trim() && !sheet && !evidence) || busy || reading || pending > 0}
          onClick={async () => {
            setError("");
            try {
              let body: {
                sourceName: string;
                rows?: DraftRow[];
                workbookBase64?: string;
                evidence?: OrganogramEvidence;
              };
              const source = sheet ?? (file.trim() ? csvTable(file) : null);
              if (source && !sheet) {
                const guessed = guessColumns(source);
                if (guessed.membro_id) {
                  setSheet(source);
                  setColumns(guessed);
                  setError("Confira as pessoas e as posições vagas antes de gerar o rascunho.");
                  return;
                }
              }
              body = source
                ? {
                    sourceName: filename,
                    rows: mappedRows(
                      source,
                      sheet ? columns : guessColumns(source), ids, matches,
                    ),
                  }
                : { sourceName: evidence!.name, rows: sampleRows };
              if (evidence) body.evidence = evidence;
              const saved = await save<{ id: string; rows: DraftRow[] }>(
                "/organogram/imports",
                body,
              );
              if (saved) {
                editRow(null);
                setSelected(saved.id);
                setRows(saved.rows);
              }
            } catch (error) {
              setError(
                error instanceof Error ? error.message : "CSV inválido.",
              );
            }
          }}
        >
          Gerar rascunho
        </button>
        {!!data?.items.length && (
          <Select
            label="Lote"
            value={selected}
            options={[
              ["", "Selecione"],
              ...data.items.map((row): [string, string] => [
                row.id,
                row.sourceName +
                  " · " +
                  (row.stage === "DRAFT" ? "Rascunho" : "Publicado"),
              ]),
            ]}
            onChange={(id) => {
              editRow(null);
              setSelected(id);
              setRemember(false);
              setRows(data.items.find((d) => d.id === id)?.sourceRows ?? []);
            }}
          />
        )}
      </Block>
      {active && (
        <Block
          title={active.stage === "PUBLISHED" ? "Lote publicado" : "Prévia da importação"}
        >
          <div
            className="formal-stat-strip formal-import-stats"
            aria-label="Resumo da prévia"
          >
            <div>
              <strong>{active.plan.units.length}</strong>
              <span>unidades no lote</span>
            </div>
            <div>
              <strong>{active.plan.conflicts.length ? active.plan.positionsCount : active.plan.positionsCount - (active.plan.updates ?? 0)}</strong>
              <span>{active.plan.conflicts.length ? "posições no lote" : "novas posições"}</span>
            </div>
            <div>
              <strong>{active.plan.updates ?? 0}</strong>
              <span>posições a atualizar</span>
            </div>
            <div data-tone="warning">
              <strong>{active.plan.conflicts.length}</strong>
              <span>conflitos</span>
            </div>
          </div>
          {active.stage === "DRAFT" && <p className="guided-help" role="status">
            {active.plan.conflicts.length
              ? "Resolva os conflitos nas linhas abaixo e selecione Atualizar prévia para conferir o resultado."
              : !unchanged(rows, active.sourceRows)
                ? "A planilha foi ajustada. Selecione Atualizar prévia para revisar as mudanças."
                : "Confira as unidades e os vínculos abaixo. O organograma é alterado quando você publica o lote."}
          </p>}
          {!!active.plan.units.length && <details className="mare-disclosure quiet">
            <summary>Unidades na prévia</summary>
            <ul>{active.plan.units.map((unit, index) => <li key={index}>{unit.name}</li>)}</ul>
          </details>}
          <details>
            <summary>Documentos de origem</summary>
            {active.plan.evidence && (
              <EvidenceReadout source={active.plan.evidence} />
            )}
            {active.plan.originalRows && (
              <ol>
                {active.plan.originalRows.map((row, index) => (
                  <li key={index}>
                    {row.level} · {row.unit} · {row.position} ({row.positionKey}
                    ){row.reportsTo ? " → " + row.reportsTo : ""}
                  </li>
                ))}
              </ol>
            )}

            <ResourcePanel
              key={active.id}
              context={c}
              type="organogram-draft"
              resourceId={active.id}
            />
          </details>
          {active.plan.conflicts.length > 0 && (
            <ul>
              {active.plan.conflicts.map((text) => (
                <li key={text}>{text}</li>
              ))}
            </ul>
          )}
          {active.stage === "DRAFT" && (
            <>
              {!!active.plan.suggestions?.length && (
                <details>
                  <summary>Mapeamentos salvos para essa origem</summary>
                  <p>
                    As sugestões correspondem a grafias já revisadas e
                    publicadas para este nome de arquivo. Confira se a origem
                    continua representando as mesmas unidades.
                  </p>
                  <ul>
                    {active.plan.suggestions.map((rule) => (
                      <li key={rule.field + rule.from}>
                        {rule.from} → {rule.to}
                      </li>
                    ))}
                  </ul>
                  <button
                    onClick={() =>
                      setRows(
                        rows.map((row) => {
                          const adjusted = { ...row };
                          for (const rule of active.plan.suggestions ?? [])
                            if (row[rule.field] === rule.from)
                              adjusted[rule.field] = rule.to;
                          return adjusted;
                        }),
                      )
                    }
                  >
                    Aplicar sugestões ao rascunho
                  </button>
                </details>
              )}
              <label>
                <input
                  type="checkbox"
                  checked={remember}
                  onChange={(event) => setRemember(event.target.checked)}
                />{" "}
                Lembrar correções de nível e unidade para esse nome de arquivo
              </label>

              {equivalentRows(rows).length < rows.length && (
                <button onClick={() => setRows(equivalentRows(rows))}>
                  Remover {rows.length - equivalentRows(rows).length} linhas
                  idênticas
                </button>
              )}
              {!unchanged(rows, active.sourceRows) && (
                <button onClick={() => setRows(active.sourceRows)}>
                  Desfazer edições da prévia
                </button>
              )}

              <div className="formal-import-lines">
                {rows.map((row,index) => {
                  const matched = row.existingPositionId || active.plan.bindings?.[row.positionKey.toLocaleLowerCase("pt-BR")];
                  const previous = matched && seats.get(matched);
                  const person = row.memberId === undefined ? "Preservar ocupante" :
                    row.memberId ? labels.get(row.memberId) ?? "Pessoa indisponível" : "Vaga";
                  const open = editingRow === index;
                  function update(values:Partial<DraftRow>) {
                    setRows(current => current.map((entry,n) => n === index ? {...entry,...values} : entry));
                  }
                  return <div key={index}>
                    <button className="formal-import-line" type="button" aria-expanded={open}
                      onClick={() => editRow(open ? null : index)}>
                      <span>{index+1}</span>
                      <span><strong>{row.position || "Nova posição"}</strong>
                        <small>{[row.positionKey,row.unit,row.level].filter(Boolean).join(" · ")}</small>
                        {row.sourcePage !== undefined && <small>{active.plan.evidence?.format === "PPTX" ? "Slide" : "Página"} {row.sourcePage}</small>}
                      </span>
                      <span>{person}</span>
                      <span>{previous ? "Atualizar" : "Criar"}{previous && <small>{previous}</small>}</span>
                      <ChevronDown size={16} aria-hidden="true"/>
                    </button>
                    {open && <div className="formal-import-edit">
                      {(Object.keys(fields) as (keyof typeof fields)[]).map(key =>
                        <label key={key}>{fields[key]}
                          <input aria-label={fields[key] + " da linha " + (index+1)}
                            value={row[key] ?? ""} onChange={e => update({[key]:e.target.value})}/>
                        </label>)}
                      <Select label={"Pessoa da linha " + (index+1)}
                        options={[["keep","Preservar atual"], ...members]}
                        value={row.memberId === undefined ? "keep" : row.memberId ?? ""}
                        onChange={value => update({memberId:value === "keep" ? undefined : value || null})}/>
                      <Select label={"Cargo da linha " + (index+1)}
                        options={[["keep","Preservar atual"], ...profiles]}
                        value={row.profileId === undefined ? "keep" : row.profileId ?? ""}
                        onChange={value => update({profileId:value === "keep" ? undefined : value || null})}/>
                      <Select label={"Vincular posição existente na linha " + (index+1)}
                        options={[["","Usar chave da origem"], ...positions]}
                        value={row.existingPositionId ?? ""}
                        onChange={value => update({existingPositionId:value || undefined})}/>
                      <button onClick={() => {editRow(null);setRows(rows.filter((_,n) => n !== index));}}>Remover linha {index+1}</button>
                    </div>}
                  </div>;
                })}
              </div>
              {writeError && <p role="alert">{writeError}</p>}
              <div className="formal-row">
                <button onClick={() => {editRow(rows.length);setRows([...rows, { ...blank }]);}}>
                  Adicionar linha
                </button>
                <button
                  disabled={busy || rows.length === 0}
                  onClick={() =>
                    void save(
                      "/organogram/imports/" + active.id,
                      { rows, remember },
                      {
                        method: "PATCH",
                        version: active.version,
                      },
                    )
                  }
                >
                  Atualizar prévia
                </button>
                <button
                  className="primary"
                  disabled={
                    busy ||
                    active.plan.conflicts.length > 0 ||
                    !unchanged(rows, active.sourceRows)
                  }
                  onClick={async () => {
                    const body = {
                      resourceId: active.id,
                      document: {
                        schemaVersion: "orgmap-transfer-v1",
                        resourceType: "organogram-draft",
                        kind: "FORMAL_STRUCTURE",
                        records: [{ id: active.id, version: active.version }],
                        manifest: {
                          coverage: "Rascunho de organograma",
                          estimated: false,
                          recordCount: 1,
                        },
                      },
                    };
                    const preview = await save<{ planHash: string }>(
                      "/platform/imports/preview",
                      body,
                    );
                    if (!preview) return;
                    const submitted = await save<{ id: string }>(
                      "/platform/imports",
                      { ...body, planHash: preview.planHash },
                    );
                    if (submitted) setJob(submitted.id);
                  }}
                >
                  Enviar para publicação
                </button>
              </div>
            </>
          )}
          {active.stage === "PUBLISHED" && (
            <button onClick={() => c.navigate("/organograma")}>
              Abrir estrutura publicada
            </button>
          )}
        </Block>
      )}
    </div>
  );
}
function History({
  context: c,
  tick,
  refresh,
  manage,
}: {
  context: FeatureContext;
  tick: number;
  refresh: () => void;
  manage: boolean;
}) {
  const list = useResource<{ items: Capture[] }>(
    c,
    "/organogram/captures",
    tick,
  );
  const [before, setBefore] = useState(""),
    [after, setAfter] = useState("");
  const a = useResource<{ data: OrganogramData }>(
    c,
    before ? "/organogram/captures/" + before : null,
  );
  const b = useResource<{ data: OrganogramData }>(
    c,
    after ? "/organogram/captures/" + after : null,
  );
  const { save, error, busy } = useSave(c, refresh);
  const options: [string, string][] = [
    ["", "Selecione"],
    ...(list.data?.items ?? []).map((x): [string, string] => [
      x.id,
      x.label + " · " + new Date(x.capturedAt).toLocaleString("pt-BR"),
    ]),
  ];
  const [onlyChanged, setOnlyChanged] = useState(true);
  const from = a.data?.data.revision,
    to = b.data?.data.revision;
  const events = useResource<{
    items: {
      revision: string;
      at: string;
      kind: string;
      target: string | null;
      author: string | null;
      effectiveAt: string | null;
      proposalId: string | null;
    }[];
    truncated: boolean;
  }>(
    c,
    manage && from && to && BigInt(from) <= BigInt(to)
      ? "/organogram/history/events?from=" + from + "&to=" + to
      : null,
    tick,
  );
  function changes(old: OrganogramData, recent: OrganogramData) {
    type Difference = {
      id: string;
      title: string;
      descriptions: string[];
      current: boolean;
    };
    const list = <T extends { id: string }>(
      before: T[],
      after: T[],
      title: (row: T) => string,
      describe: (previous: T, next: T) => string[],
    ): Difference[] => {
      const prior = new Map(before.map((row) => [row.id, row]));
      const next = new Set(after.map((row) => row.id));
      return [
        ...after.map((row) => ({
          id: row.id,
          title: title(row),
          current: true,
          descriptions: prior.has(row.id)
            ? describe(prior.get(row.id)!, row)
            : ["Adicionada à captura"],
        })),
        ...before
          .filter((row) => !next.has(row.id))
          .map((row) => ({
            id: row.id,
            title: title(row),
            current: false,
            descriptions: ["Ausente na captura posterior"],
          })),
      ];
    };
    const field = (label: string, previous: string, next: string) =>
      previous === next ? [] : [label + ": " + previous + " → " + next];
    const unit = (model: OrganogramData, id: string | null) =>
      model.units.find((u) => u.id === id)?.name ?? "Sem unidade superior";
    const report = (model: OrganogramData, id: string | null) =>
      model.positions.find((p) => p.id === id)?.label ?? "Sem reporte";
    return [
      ...list(
        old.units,
        recent.units,
        (u) => u.name,
        (prior, next) => [
          ...field("Nome", prior.name, next.name),
          ...(prior.parentId !== next.parentId
            ? field(
                "Unidade superior",
                unit(old, prior.parentId),
                unit(recent, next.parentId),
              )
            : []),
          ...(prior.levelId !== next.levelId
            ? field(
                "Nível",
                old.levels.find((l) => l.id === prior.levelId)?.name ?? "—",
                recent.levels.find((l) => l.id === next.levelId)?.name ?? "—",
              )
            : []),
          ...field(
            "Sigla",
            prior.abbreviation || "—",
            next.abbreviation || "—",
          ),
          ...field(
            "Staff",
            prior.staff ? "Sim" : "Não",
            next.staff ? "Sim" : "Não",
          ),
        ],
      ),
      ...list(
        old.positions,
        recent.positions,
        (p) => p.label,
        (prior, next) => [
          ...field("Título", prior.label, next.label),
          ...(prior.unitId !== next.unitId
            ? field(
                "Unidade",
                unit(old, prior.unitId),
                unit(recent, next.unitId),
              )
            : []),
          ...(prior.reportsTo !== next.reportsTo
            ? field(
                "Reporte",
                report(old, prior.reportsTo),
                report(recent, next.reportsTo),
              )
            : []),
          ...(prior.memberId !== next.memberId
            ? field(
                "Ocupação",
                prior.memberName ?? "Vaga",
                next.memberName ?? "Vaga",
              )
            : []),
          ...field(
            "Cargo",
            prior.profileTitle ?? "Sem ficha visível",
            next.profileTitle ?? "Sem ficha visível",
          ),
          ...field(
            "Titular",
            prior.head ? "Sim" : "Não",
            next.head ? "Sim" : "Não",
          ),
        ],
      ),
    ];
  }
  const diff =
    a.data && b.data
      ? changes(a.data.data, b.data.data).filter(
          (row) => !onlyChanged || row.descriptions.length,
        )
      : null;
  const eventLabel: Record<string, string> = {
    "organogram.level.changed": "Edição de nível",
    "organogram.levels.reordered": "Reordenação de níveis",
    "organogram.level.removed": "Remoção de nível",
    "organogram.unit.changed": "Edição de unidade",
    "organogram.position.changed": "Edição de posição",
    "organogram.occupancy.changed": "Alteração de ocupação",
    "organogram.occupancy.transferred": "Transferência de ocupação",
    "organogram.scenario.applied": "Aplicação de cenário por consentimento",
    "organogram.import.published": "Publicação de importação",
  };
  return (
    <Block title="Comparar capturas">
      <Feedback error={error || list.error || a.error || b.error} busy={busy} />
      <div className="formal-toolbar">
        <Select
          label="Antes"
          options={options}
          value={before}
          onChange={setBefore}
        />
        <Select
          label="Depois"
          options={options}
          value={after}
          onChange={setAfter}
        />
      </div>
      {manage && (
        <details className="formal-secondary-details">
          <summary>Nova captura</summary>
          <Form
            label="Capturar estrutura"
            busy={busy}
            onSubmit={(form) =>
              void save("/organogram/captures", { label: str(form, "label") })
            }
          >
            <label>
              Nome da captura
              <input name="label" required maxLength={180} />
            </label>
          </Form>
        </details>
      )}
      {!!list.data?.items.length && (
        <div
          className="formal-timeline"
          aria-label="Linha do tempo de capturas"
        >
          {list.data.items
            .slice()
            .sort((left, right) =>
              left.capturedAt.localeCompare(right.capturedAt),
            )
            .map((capture) => (
              <button
                key={capture.id}
                aria-pressed={after === capture.id}
                onClick={() => setAfter(capture.id)}
              >
                <time dateTime={capture.capturedAt}>
                  {new Date(capture.capturedAt).toLocaleDateString("pt-BR")}
                </time>
                <strong>{capture.label}</strong>
              </button>
            ))}
        </div>
      )}
      {diff && (
        <>
          <div
            className="formal-stat-strip formal-history-stats"
            aria-label="Resumo da comparação"
          >
            <div>
              <strong>
                {a.data?.data.units.length} → {b.data?.data.units.length}
              </strong>
              <span>unidades</span>
            </div>
            <div>
              <strong>
                {a.data?.data.positions.length} →{" "}
                {b.data?.data.positions.length}
              </strong>
              <span>posições</span>
            </div>
            <div>
              <strong>
                {diff.filter((item) => item.descriptions.length).length}
              </strong>
              <span>registros alterados</span>
            </div>
          </div>
          <label>
            <input
              type="checkbox"
              checked={onlyChanged}
              onChange={(e) => setOnlyChanged(e.target.checked)}
            />{" "}
            Só o que mudou
          </label>
          {diff.length ? (
            <div className="formal-stack">
              {diff.map((row) => (
                <details key={row.id}>
                  <summary>
                    {row.title} ·{" "}
                    {row.descriptions.length
                      ? row.descriptions.length + " mudança(s)"
                      : "Sem mudança"}
                  </summary>
                  <ul>
                    {row.descriptions.map((text) => (
                      <li key={text}>{text}</li>
                    ))}
                  </ul>
                  {row.current && (
                    <button
                      onClick={() => c.navigate("/organograma?item=" + row.id)}
                    >
                      Abrir no mapa vigente
                    </button>
                  )}
                </details>
              ))}
            </div>
          ) : (
            <p>Nenhuma diferença entre as capturas.</p>
          )}
          <Feedback error={events.error} />
          {events.data && (
            <details>
              <summary>Origem das mudanças registradas</summary>
              {!!events.data.items.length ? (
                <ul>
                  {events.data.items.map((event) => (
                    <li key={event.revision}>
                      {eventLabel[event.kind] ?? "Alteração registrada"} ·{" "}
                      {new Date(event.at).toLocaleString("pt-BR")}
                      {event.author ? " · " + event.author : ""}
                      {event.effectiveAt
                        ? " · Vigência " +
                          new Date(event.effectiveAt).toLocaleString("pt-BR")
                        : ""}
                      {event.proposalId && c.bootstrap.modules.governance && (
                        <button
                          onClick={() =>
                            c.navigate(
                              "/structure/proposals/" + event.proposalId,
                            )
                          }
                        >
                          Abrir proposta
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p>Nenhum evento registrado entre estas revisões.</p>
              )}
              {events.data.truncated && (
                <p>
                  Selecione capturas mais próximas para consultar os eventos
                  anteriores.
                </p>
              )}
              <p>
                As capturas mostram o estado observado em dois momentos. A lista
                acima mostra as operações registradas entre eles.
              </p>
            </details>
          )}
        </>
      )}
    </Block>
  );
}
type Bubble = { unit?: Unit; children: Bubble[] };
function Circles({
  units,
  seats,
  selected,
  onOpen,
}: {
  units: Unit[];
  seats: Seat[];
  selected: string | null;
  onOpen: (id: string) => void;
}) {
  const root: Bubble = { children: [] };
  const index = new Map(
    units.map((u) => [u.id, { unit: u, children: [] } as Bubble]),
  );
  for (const node of index.values())
    (index.get(node.unit!.parentId ?? "") ?? root).children.push(node);
  if (units.length === 0) return null;
  const packed = pack<Bubble>().size([760, 490]).padding(14)(
    hierarchy(root).sum((row) =>
      row.unit
        ? Math.max(1, seats.filter((p) => p.unitId === row.unit?.id).length)
        : 0,
    ),
  );
  return (
    <svg
      className="formal-map"
      viewBox="0 0 760 490"
      aria-label="Unidades em círculos aninhados"
    >
      {packed
        .descendants()
        .filter((node) => node.data.unit)
        .map((node) => {
          const unit = node.data.unit!;
          return (
            <g
              key={unit.id}
              role="button"
              tabIndex={0}
              aria-label={unit.name}
              aria-pressed={selected === unit.id}
              onClick={() => onOpen(unit.id)}
              onKeyDown={(event) => {
                if (event.key === " " || event.key === "Enter") {
                  event.preventDefault();
                  onOpen(unit.id);
                }
              }}
            >
              <title>{unit.name}</title>
              <circle
                cx={node.x}
                cy={node.y}
                r={node.r}
                data-layer={Math.min(node.depth, 4)}
              />
              {node.r >= 26 && (
                <text
                  x={node.x}
                  y={Math.max(
                    14,
                    node.children ? node.y - node.r + 15 : node.y + 4,
                  )}
                  textAnchor="middle"
                >
                  {node.r >= 55
                    ? unit.name
                    : unit.abbreviation || unit.name.slice(0, 9)}
                </text>
              )}
              {!node.children &&
                seats
                  .filter((p) => p.unitId === unit.id)
                  .slice(0, 14)
                  .map((seat, i, all) => (
                    <circle
                      key={seat.id}
                      className="formal-map-seat"
                      cx={
                        node.x +
                        (i - (all.length - 1) / 2) *
                          Math.min(8, node.r / all.length)
                      }
                      cy={node.y + 14}
                      r={2.5}
                      data-vacant={!seat.memberId}
                    >
                      <title>
                        {seat.label} · {seat.memberName ?? "Vaga"}
                      </title>
                    </circle>
                  ))}
            </g>
          );
        })}
    </svg>
  );
}
function Organogram({ context: c }: { context: FeatureContext }) {
  const url = new URL(c.path, "http://orgmap.local");
  const query = url.searchParams;
  const moreId = useId();
  const mapId = useId();
  const more = useRef<HTMLDivElement>(null);
  const mapOptions = useRef<HTMLDivElement>(null);
  const [searchOpen, setSearchOpen] = useState(() => query.has("q"));

  const inputState = (key: string, fallback: string) =>
    query.get(key) ?? fallback;
  const [tick, setTick] = useState(0),
    [search, setSearch] = useState(() => inputState("q", "")),
    [level, setLevel] = useState(() => inputState("level", "")),
    [zoom, setZoom] = useState(() => inputState("detail", "detail")),
    [shape, setShape] = useState(() => inputState("shape", "tree"));
  const [filter, setFilter] = useState(() => inputState("filter", "all")),
    [person, setPerson] = useState(() =>
      inputState("person", c.bootstrap.membership.id),
    ),
    [editing, setEditing] = useState(false);
  useEffect(() => {
    if (query.has("person"))
      setPerson(query.get("person") || c.bootstrap.membership.id);
  }, [c.path, c.bootstrap.membership.id]);
  const [metric, setMetric] = useState(() => inputState("sort", "vacant"));
  const [copied, setCopied] = useState(false);
  const focus = useRef<HTMLElement | null>(null);
  const refresh = () => setTick((i) => i + 1);
  const enabled = c.bootstrap.modules.organogram === true;
  const mode =
    modes.find(([key]) => key === url.searchParams.get("view"))?.[0] ?? "map";
  const selected = url.searchParams.get("item");
  const model = useResource<OrganogramData>(
    c,
    enabled ? "/organogram" : null,
    tick,
  );
  const catalog = useResource<{ items: ProfileDigest[] }>(
    c,
    enabled && c.bootstrap.modules.positions ? "/positions" : null,
    tick,
  );
  const live = useResource<{ items: Live[] }>(
    c,
    enabled && mode === "live" ? "/organogram/live" : null,
    tick,
  );
  const goals = useResource<{ items: GoalItem[] }>(
    c,
    enabled && c.bootstrap.modules.goals ? "/goals?limit=100" : null,
    tick,
  );
  const { save, error, busy } = useSave(c, refresh);
  if (!enabled)
    return (
      <Workspace>
        <Block title="Organograma desativado">
          <button onClick={() => c.navigate("/plugins")}>Abrir plugins</button>
        </Block>
      </Workspace>
    );
  if (!model.data)
    return (
      <Workspace>
        {model.error ? (
          <Feedback error={model.error} />
        ) : (
          <p role="status">Carregando organograma…</p>
        )}
      </Workspace>
    );
  const { units, levels, positions, capabilities, revision } = model.data;
  const currentRevision = Number(revision);
  const activeRoles = c.structure.occupancies.filter(
    (o) =>
      o.roleId &&
      Date.parse(o.startsAt) <= Date.now() &&
      (!o.endsAt || Date.parse(o.endsAt) > Date.now()),
  );
  const relatedCircles = new Set(
    activeRoles.filter((o) => o.memberId === person).map((o) => o.circleId),
  );
  const contacts = c.structure.roles.flatMap((role) => {
    if (!role.responsibilities?.length) return [];
    const people = [
      ...new Set(
        activeRoles
          .filter(
            (o) =>
              o.roleId === role.id &&
              o.memberId !== person &&
              relatedCircles.has(o.circleId),
          )
          .map((o) => o.memberId),
      ),
    ];
    return people.length ? [{ role, people }] : [];
  });
  const unit = units.find((u) => u.id === selected),
    seat = positions.find((p) => p.id === selected);
  const manager = seat && positions.find((p) => p.id === seat.reportsTo);
  const byUnit = new Map(units.map((u) => [u.id, u]));
  const name = (id: string | null) => (id && byUnit.get(id)?.name) || "";
  const levelsOptions: [string, string][] = levels.map((l) => [l.id, l.name]);
  const unitOptions: [string, string][] = [
    ["", "Sem unidade superior"],
    ...units.map((u): [string, string] => [u.id, u.name]),
  ];
  const memberOptions: [string, string][] = [
    ["", "Vaga"],
    ...memberChoices(c.members),
  ];
  const profileOptions: [string, string][] = [
    ["", "Sem cargo vinculado"],
    ...(catalog.data?.items ?? [])
      .filter((p) => !p.archived)
      .map((p): [string, string] => [p.id, p.title]),
  ];
  const seatOptions: [string, string][] = [
    ["", "Sem reporte formal"],
    ...positions.map((p): [string, string] => [
      p.id,
      p.label + " · " + name(p.unitId),
    ]),
  ];
  function location(nextMode: string, nextItem?: string | null, share = false) {
    const params = new URLSearchParams();
    if (nextMode !== "map") params.set("view", nextMode);
    if (nextItem) params.set("item", nextItem);
    if (!share && search) params.set("q", search);
    if (level) params.set("level", level);
    if (zoom !== "detail") params.set("detail", zoom);
    if (shape !== "tree") params.set("shape", shape);
    if (filter !== "all") params.set("filter", filter);
    if (metric !== "vacant") params.set("sort", metric);
    if (!share && person !== c.bootstrap.membership.id)
      params.set("person", person);
    if (!share && query.get("from") === "profile")
      params.set("from", "profile");
    return "/organograma" + (params.size ? "?" + params : "");
  }
  function open(nextMode: string, nextItem?: string | null) {
    setEditing(false);
    c.navigate(location(nextMode, nextItem));
  }
  function choose(id: string, node: HTMLElement) {
    if (!node.closest(".formal-detail-drawer")) focus.current = node;
    open(mode, id);
    requestAnimationFrame(() =>
      document.querySelector<HTMLElement>("#formal-drawer-heading")?.focus(),
    );
  }
  function closeDetail() {
    if (editing) {
      setEditing(false);
      document.getElementById("formal-drawer-heading")?.focus();
      return;
    }
    open(mode);
    requestAnimationFrame(() => focus.current?.focus());
  }
  const match = (s: string) =>
    s.toLocaleLowerCase("pt-BR").includes(search.toLocaleLowerCase("pt-BR"));
  const maxDepth = levels.find((l) => l.id === level)?.depth ?? 16;
  const depth = new Map(levels.map((l) => [l.id, l.depth]));
  const shown = units.filter((u) => (depth.get(u.levelId) ?? 0) <= maxDepth);
  // Index each seat once per ancestor, keeping the server's ordering for lists.
  const direct = new Map<string, typeof positions>();
  const totals = new Map<string, typeof positions>();
  const reports = new Map<string, number>();
  for (const seat of positions) {
    if (seat.reportsTo) reports.set(seat.reportsTo, (reports.get(seat.reportsTo) ?? 0) + 1);
    if (!direct.has(seat.unitId)) direct.set(seat.unitId, []);
    direct.get(seat.unitId)!.push(seat);
    let current = byUnit.get(seat.unitId);
    const visited = new Set<string>();
    while (current && !visited.has(current.id)) {
      visited.add(current.id);
      if (!totals.has(current.id)) totals.set(current.id, []);
      totals.get(current.id)!.push(seat);
      current = current.parentId ? byUnit.get(current.parentId) : undefined;
    }
  }
  const unitSeats = (id: string) => direct.get(id) ?? [];
  const rollup = (id: string) => totals.get(id) ?? [];
  function unitButton(u: Unit) {
    const all = rollup(u.id),
      occ = all.filter((p) => p.memberId).length;
    const unitGoals = (goals.data?.items ?? []).filter(
      (g) => g.formalUnitId === u.id,
    );
    return (
      <button
        className="formal-card"
        data-circle={shape === "circles"}
        aria-current={u.id === selected}
        onClick={(e) => choose(u.id, e.currentTarget)}
      >
        <strong>
          {zoom === "map" && u.abbreviation ? u.abbreviation : u.name}
        </strong>
        {u.staff && " · Staff"}
        {zoom !== "names" && (
          <span className="formal-muted">
            {" "}
            · {occ} pessoas · {all.length - occ} vagas
          </span>
        )}
        {zoom === "detail" && filter === "goals" && (
          <span className="formal-muted">
            {" "}
            · {unitGoals.length} objetivos visíveis
          </span>
        )}
      </button>
    );
  }
  const positionButton = (p: Seat) => (
    <button
      key={p.id}
      className="formal-card"
      aria-current={p.id === selected}
      onClick={(e) => choose(p.id, e.currentTarget)}
    >
      <strong>{p.memberName ?? "Vaga"}</strong> · {p.label}
      <span className="formal-muted"> · {name(p.unitId)}</span>
    </button>
  );
  const selectedUnitSeats = unit ? unitSeats(unit.id) : [];
  const selectedUnitGoals = unit
    ? (goals.data?.items ?? []).filter((goal) => goal.formalUnitId === unit.id)
    : [];
  const directOccupants = selectedUnitSeats.filter(
    (position) => position.memberId,
  ).length;
  const goalsFor = (id: string) =>
    (goals.data?.items ?? []).filter((goal) => goal.formalUnitId === id).length;
  const mapUnits = shown.filter(
    (item) =>
      (!search ||
        match(item.name + " " + item.abbreviation) ||
        unitSeats(item.id).some((p) =>
          match(p.label + " " + (p.memberName ?? "")),
        )) &&
      (filter !== "vacant" || rollup(item.id).some((p) => !p.memberId)),
  );
  const shownIds = new Set(shown.map((u) => u.id));
  const mapSeats = mode !== "people" ? [] : positions.filter(
    (p) =>
      shownIds.has(p.unitId) &&
      (!search ||
        match(p.label + " " + (p.memberName ?? "") + " " + name(p.unitId))) &&
      (filter !== "vacant" || !p.memberId),
  );
  const mapNodes =
    mode === "people"
      ? mapSeats.map((p) => ({
          id: p.id,
          parentId: p.reportsTo,
          title: p.memberName ?? "Vaga",
          type: name(p.unitId),
          subtitle: p.label,
        }))
      : mapUnits.map((item) => {
          const all = rollup(item.id);
          const head = unitSeats(item.id).find((p) => p.head);
          return {
            id: item.id,
            parentId: item.parentId,
            title: item.name,
            abbreviation: item.abbreviation,
            staff: item.staff,
            type: levels.find((l) => l.id === item.levelId)?.name ?? "",
            subtitle: head ? (head.memberName ?? "Titular em aberto") : null,
            occupied: new Set(
              all.flatMap((p) => (p.memberId ? [p.memberId] : [])),
            ).size,
            vacant: all.filter((p) => !p.memberId).length,
            hidden: units.filter(
              (u) =>
                u.parentId === item.id &&
                (depth.get(u.levelId) ?? 0) > maxDepth,
            ).length,
            goals: filter === "goals" ? goalsFor(item.id) : undefined,
          };
        });
  const unitForm = (u?: Unit) => (
    <GuidedForm
      key={u?.id ?? "new-unit"}
      label={u ? "Salvar unidade" : "Criar unidade"}
      busy={busy}
      preview={(draft) => <UnitDraftPreview draft={draft} unit={u} units={units} levels={levels} />}
      onSubmit={async (form) => {
        const result = await save<{ id: string }>(
          "/organogram/units" + (u ? "/" + u.id : ""),
          {
            name: str(form, "name"),
            levelId: str(form, "levelId"),
            parentId: nil(form, "parentId"),
            abbreviation: str(form, "abbreviation"),
            staff: form.has("staff"),
          },
          {
            method: u ? "PATCH" : "POST",
            version: u ? currentRevision : undefined,
          },
        );
        if (result) open(mode, result.id);
      }}
    >
      <FieldHelp label="Nome" help={organogramHelp.unitName}>
        {(attrs) => <input {...attrs} name="name" defaultValue={u?.name} required maxLength={180} />}
      </FieldHelp>
      <FieldHelp label="Sigla" help={organogramHelp.abbreviation}>
        {(attrs) => <input {...attrs} name="abbreviation" defaultValue={u?.abbreviation} maxLength={24} />}
      </FieldHelp>
      <Select
        label="Nível"
        help={organogramHelp.level}
        name="levelId"
        required
        options={levelsOptions}
        initial={u?.levelId}
      />
      <small className="guided-help">O nível é a categoria da unidade, como Diretoria, Gerência ou Equipe.</small>
      <Select
        label="Unidade superior"
        help={organogramHelp.parentUnit}
        name="parentId"
        options={unitOptions.filter(([id]) => id !== u?.id)}
        initial={u?.parentId ?? ""}
      />
      <FieldHelp label="Unidade de staff" help={organogramHelp.staff} checkbox>
        {(attrs) => <input {...attrs} type="checkbox" name="staff" defaultChecked={u?.staff} />}
      </FieldHelp>
    </GuidedForm>
  );
  const seatForm = (p?: Seat) => (
    <GuidedForm
      key={p?.id ?? "new-position"}
      label={p ? "Salvar posição" : "Criar posição"}
      busy={busy}
      preview={(draft) => (
        <PositionDraftPreview
          draft={draft}
          position={p}
          defaultUnit={unit?.id}
          units={units}
          positions={positions}
          profiles={profileOptions}
          hasCatalog={c.bootstrap.modules.positions}
        />
      )}
      onSubmit={async (form) => {
        const result = await save<{ id: string }>(
          "/organogram/positions" + (p ? "/" + p.id : ""),
          {
            label: str(form, "label"),
            unitId: str(form, "unitId"),
            ...(c.bootstrap.modules.positions
              ? { profileId: nil(form, "profileId") }
              : {}),
            reportsTo: nil(form, "reportsTo"),
            head: form.has("head"),
          },
          {
            method: p ? "PATCH" : "POST",
            version: p ? currentRevision : undefined,
          },
        );
        if (result) open(mode, result.id);
      }}
    >
      <FieldHelp label="Título da posição" help={organogramHelp.positionTitle}>
        {(attrs) => <input {...attrs} name="label" defaultValue={p?.label} maxLength={180} required />}
      </FieldHelp>
      <Select
        label="Unidade"
        help={organogramHelp.positionUnit}
        name="unitId"
        required
        options={unitOptions.slice(1)}
        initial={p?.unitId ?? unit?.id}
      />
      {c.bootstrap.modules.positions && (
        <Select
          label="Cargo"
          help={organogramHelp.profile}
          name="profileId"
          options={profileOptions}
          initial={p?.profileId ?? ""}
        />
      )}
      <small className="guided-help">
        {c.bootstrap.modules.positions
          ? "O cargo descreve o trabalho. A posição é o lugar que alguém pode ocupar nesta unidade."
          : "A posição aparece no organograma mesmo quando está vaga."}
      </small>
      <Select
        label="Reporta para"
        help={organogramHelp.reportsTo}
        name="reportsTo"
        options={seatOptions.filter(([id]) => id !== p?.id)}
        initial={p?.reportsTo ?? ""}
      />
      <FieldHelp label="Titular da unidade" help={organogramHelp.head} checkbox>
        {(attrs) => <input {...attrs} type="checkbox" name="head" defaultChecked={p?.head} />}
      </FieldHelp>
    </GuidedForm>
  );
  const compare = mode !== "peers" ? [] : shown
    .filter((u) => !level || u.levelId === level)
    .map((u) => {
      const all = rollup(u.id),
        own = unitSeats(u.id),
        occupied = all.filter((p) => p.memberId).length;
      const vacant = all.length - occupied,
        head = own.find((p) => p.head);
      const span = head
        ? (reports.get(head.id) ?? 0)
        : 0;
      const linked = all.filter((p) => p.profileId).length;
      const objectives = (goals.data?.items ?? []).filter(
        (g) => g.formalUnitId === u.id && g.progress.display !== null,
      );
      const progress = objectives.length
        ? Math.round(
            objectives.reduce((a, g) => a + (g.progress.display ?? 0), 0) /
              objectives.length,
          )
        : null;
      return {
        u,
        all: all.length,
        occupied,
        people: new Set(all.flatMap((p) => (p.memberId ? [p.memberId] : [])))
          .size,
        vacant,
        span,
        linked,
        progress,
        goals: objectives.length,
      };
    })
    .sort(
      (a, b) => (b[metric as "vacant"] ?? 0) - (a[metric as "vacant"] ?? 0),
    );
  const [, shapeLabel, ShapeIcon] =
    mapRepresentations.find(([key]) => key === shape) ?? mapRepresentations[0];
  const overlays = [
    ["all", "Tudo", Layers3] as const,
    ["vacant", "Vagas", UserRoundPlus] as const,
    ...(c.bootstrap.modules.goals
      ? [["goals", "Objetivos", Target] as const]
      : []),
  ];
  if (mode === "settings" && capabilities.manage) {
    return (
      <Workspace>
        <OrganogramBuilder
          key={c.organizationId}
          context={c}
          model={model.data}
          profiles={profileOptions}
          initialSelection={selected}
          refresh={refresh}
          onFinish={(id) => open("map", id)}
          onImport={capabilities.import ? () => open("import", selected) : undefined}
        />
      </Workspace>
    );
  }
  return (
    <Workspace>
      <div
        className="formal-organogram-toolbar"
        aria-label="Ferramentas do Organograma"
      >
        {mode === "map" || mode === "people" ? (
          <div
            className="formal-view-switch"
            role="group"
            aria-label="Lente do mapa"
          >
            {modes.slice(0, 2).map(([key, label]) => {
              const Icon = viewIcons[key];
              return (
                <button
                  key={key}
                  aria-pressed={mode === key}
                  onClick={() => open(key, selected)}
                >
                  <Icon size={16} aria-hidden="true" />
                  {label}
                </button>
              );
            })}
          </div>
        ) : (
          <button className="formal-tool" onClick={() => open("map", selected)}>
            <ArrowLeft size={16} aria-hidden="true" /> Estrutura
          </button>
        )}
        {(mode === "map" || mode === "people" || mode === "peers") && (
          <label>
            <span>{mode === "peers" ? "Nível comparado" : "Até"}</span>
            <select
              aria-label={
                mode === "peers" ? "Nível comparado" : "Nível visível"
              }
              value={level}
              onChange={(event) => setLevel(event.target.value)}
            >
              <option value="">Todos os níveis</option>
              {levelsOptions.map(([key, name]) => (
                <option key={key} value={key}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        )}
        {mode === "map" && (
          <>
            <button
              className="formal-tool formal-shape-tool"
              type="button"
              popoverTarget={mapId}
              aria-label="Apresentação do mapa"
              aria-haspopup="dialog"
            >
              <ShapeIcon size={16} aria-hidden="true" />
              {shapeLabel}
              <ChevronDown size={13} aria-hidden="true" />
            </button>
            <div
              className="formal-popover"
              id={mapId}
              ref={mapOptions}
              popover="auto"
              role="dialog"
              aria-label="Apresentação do mapa"
            >
              {mapRepresentations.map(([key, label, Icon]) => (
                <button
                  className="formal-menu-choice"
                  key={key}
                  aria-pressed={shape === key}
                  onClick={() => {
                    setShape(key);
                    mapOptions.current?.hidePopover();
                  }}
                >
                  <Icon size={16} aria-hidden="true" /> {label}
                  {shape === key && (
                    <Check
                      className="formal-menu-check"
                      size={15}
                      aria-hidden="true"
                    />
                  )}
                </button>
              ))}
              {shape === "tree" && (
                <div className="formal-menu-section">
                  <span className="formal-menu-caption">Detalhe</span>
                  <div
                    className="formal-view-switch"
                    role="group"
                    aria-label="Detalhe"
                  >
                    {(
                      [
                        ["detail", "Completo"],
                        ["names", "Nomes"],
                        ["map", "Visão geral"],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        aria-pressed={zoom === key}
                        onClick={() => {
                          setZoom(key);
                          mapOptions.current?.hidePopover();
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
            {c.bootstrap.modules.goals && (
              <button
                className="formal-tool formal-overlay-tool"
                aria-label="Objetivos"
                title="Objetivos"
                aria-pressed={filter === "goals"}
                onClick={() => setFilter(filter === "goals" ? "all" : "goals")}
              >
                <Target size={16} aria-hidden="true" />
                <span>Objetivos</span>
              </button>
            )}
          </>
        )}
        <div className="formal-toolbar-spacer" />
        <div className="formal-toolbar-break" aria-hidden="true" />
        {(mode === "map" || mode === "people" || mode === "peers") && (
          <>
            {searchOpen && (
              <label className="formal-inline-search">
                <span className="formal-visually-hidden">Buscar</span>
                <input
                  autoFocus
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Unidade, posição ou pessoa"
                />
              </label>
            )}
            <button
              className="formal-tool formal-icon-tool"
              type="button"
              aria-label="Buscar no organograma"
              aria-expanded={searchOpen}
              onClick={() => {
                if (searchOpen) setSearch("");
                setSearchOpen(!searchOpen);
              }}
            >
              <Search size={17} aria-hidden="true" />
            </button>
          </>
        )}
        {mode === "map" && capabilities.manage && (
          <button className="formal-tool" onClick={() => open("settings", selected)}>
            <Pencil size={16} aria-hidden="true" /> Editar no mapa
          </button>
        )}
        <button
          className="formal-tool formal-icon-tool"
          type="button"
          popoverTarget={moreId}
          aria-haspopup="dialog"
          aria-label="Mais opções do organograma"
          title="Mais opções"
        >
          <Ellipsis size={20} aria-hidden="true" />
        </button>
        <div
          className="formal-popover"
          id={moreId}
          ref={more}
          popover="auto"
          role="dialog"
          aria-label="Mais opções do organograma"
        >
          {[modes.slice(2, 5), modes.slice(5)].map((group, index) => (
            <div
              className={index ? "formal-menu-section" : "formal-menu-items"}
              key={index}
            >
              {group
                .filter(
                  ([key]) =>
                    (key !== "import" || capabilities.import) &&
                    (key !== "settings" || capabilities.manage),
                )
                .map(([key, label]) => {
                  const Icon = viewIcons[key];
                  return (
                    <button
                      className="formal-menu-choice"
                      key={key}
                      aria-current={mode === key ? "page" : undefined}
                      onClick={() => {
                        more.current?.hidePopover();
                        open(key, selected);
                      }}
                    >
                      <Icon size={16} aria-hidden="true" /> {label}
                      {mode === key && (
                        <Check
                          className="formal-menu-check"
                          size={15}
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  );
                })}
            </div>
          ))}
          {(mode === "map" || mode === "people") && (
            <div
              className="formal-menu-section"
              role="group"
              aria-label="Realçar"
            >
              <span className="formal-menu-caption">Realçar</span>
              {overlays.map(([key, label, Icon]) => (
                <button
                  className="formal-menu-choice"
                  key={key}
                  aria-pressed={filter === key}
                  onClick={() => {
                    setFilter(key);
                    more.current?.hidePopover();
                  }}
                >
                  <Icon size={16} aria-hidden="true" /> {label}
                  {filter === key && (
                    <Check
                      className="formal-menu-check"
                      size={15}
                      aria-hidden="true"
                    />
                  )}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
      <Feedback
        error={error || model.error || live.error || catalog.error}
        busy={busy}
      />
      {mode === "import" && capabilities.import && (
        <ImportView
          context={c}
          tick={tick}
          refresh={refresh}
          members={memberOptions}
          profiles={profileOptions}
          positions={positions.map((p) => [
            p.id,
            p.label + " · " + name(p.unitId),
          ])}
        />
      )}
      {mode === "history" && (
        <div className="formal-stack">
          {" "}
          <History
            context={c}
            tick={tick}
            refresh={refresh}
            manage={capabilities.manage}
          />
          <OrganogramScenarios
            context={c}
            model={model.data}
            tick={tick}
            refresh={refresh}
          />
        </div>
      )}
      {mode !== "import" &&
        mode !== "history" &&
        (mode !== "settings" || unit || seat) && (
          <div className={unit || seat ? "formal-columns" : ""}>
            <div className="formal-stack">
              {(mode === "map" || mode === "people") && (
                <div className="formal-map-view">
                  <h2 className="formal-visually-hidden">
                    {mode === "map"
                      ? "Unidades"
                      : "Linhas de reporte por posição"}
                  </h2>
                  {mapNodes.length === 0 ? (
                    <div className="formal-map-empty">
                      {units.length ? (
                        <p>Nenhum resultado neste recorte.</p>
                      ) : (
                        <>
                          <p>Comece pela primeira unidade ou use uma planilha para trazer a estrutura.</p>
                          <div className="formal-actions">
                            {capabilities.manage && <button onClick={() => open("settings", "")}>Montar estrutura</button>}
                            {capabilities.import && <button onClick={() => open("import", "")}>Importar planilha</button>}
                          </div>
                        </>
                      )}
                    </div>
                  ) : mode === "people" || shape === "tree" ? (
                    <StructureMap
                      key={mode}
                      nodes={mapNodes}
                      detail={zoom}
                      selected={selected}
                      onDetail={setZoom}
                      onChoose={choose}
                      onMove={capabilities.manage && mode==="map" ? (scope,dest)=>showDecision({view:"propose",scope,dest,move:true}):undefined}
                    />
                  ) : shape === "layers" ? (
                    <CapacityMap
                      units={mapUnits}
                      levels={levels}
                      positions={positions}
                      rollup={rollup}
                      overlay={filter}
                      goalsFor={goalsFor}
                      selected={selected}
                      onChoose={choose}
                    />
                  ) : (
                    <Circles
                      units={mapUnits}
                      seats={positions}
                      selected={selected}
                      onOpen={(id) => open(mode, id)}
                    />
                  )}
                  <div className="formal-map-footer">
                    <strong>
                      {mode === "map"
                        ? "Estrutura formal"
                        : "Linhas de reporte"}
                    </strong>
                    <span>
                      {mode === "map"
                        ? mapUnits.length + (mapUnits.length === 1 ? " unidade" : " unidades")
                        : mapSeats.length + (mapSeats.length === 1 ? " posição" : " posições")}
                    </span>
                    <span>
                      {level
                        ? levels.find((l) => l.id === level)?.name
                        : "Todos os níveis"}
                    </span>
                  </div>
                </div>
              )}
              {mode === "peers" && (
                <Block title="Comparar unidades">
                  <div className="formal-inline-controls">
                    <Select
                      label="Ordenar por"
                      options={[
                        ["vacant", "Vagas"],
                        ["occupied", "Posições ocupadas"],
                        ["span", "Reportes diretos"],
                        ["linked", "Posições com ficha"],
                        ["progress", "Progresso visível"],
                      ]}
                      value={metric}
                      onChange={setMetric}
                    />
                    <p>
                      Estrutura e ocupações vigentes ·{" "}
                      {new Date().toLocaleDateString("pt-BR")}
                    </p>
                    <button
                      type="button"
                      onClick={async () => {
                        const href = new URL(
                          location("peers", selected, true),
                          window.location.origin,
                        ).href;
                        try {
                          await navigator.clipboard.writeText(href);
                          setCopied(true);
                        } catch {
                          c.navigate(location("peers", selected, true));
                        }
                      }}
                    >
                      Copiar link deste recorte
                    </button>
                    {copied && <span role="status">Link copiado.</span>}
                  </div>
                  {level &&
                    compare.length > 1 &&
                    (() => {
                      const candidates = compare.filter(
                        (row) => match(row.u.name) && row.all > 0,
                      );
                      const first = candidates.reduce<
                        (typeof candidates)[number] | undefined
                      >(
                        (best, row) =>
                          !best || row.vacant / row.all > best.vacant / best.all
                            ? row
                            : best,
                        undefined,
                      );
                      return (
                        first && (
                          <details>
                            <summary>O que se destaca</summary>
                            <p>
                              {first.u.name}: {first.vacant} de {first.all}{" "}
                              posições em aberto, a maior proporção das{" "}
                              {candidates.length} unidades deste recorte.
                            </p>
                            <p>
                              O percentual usa todas as posições da unidade e
                              suas subordinadas. Posições ocupadas e pessoas são
                              contadas separadamente.
                            </p>
                            <button onClick={() => open("peers", first.u.id)}>
                              Examinar unidade
                            </button>
                          </details>
                        )
                      );
                    })()}
                  <div
                    className="formal-peer-grid"
                    aria-label="Indicadores por unidade"
                  >
                    {compare
                      .filter(({ u }) => match(u.name))
                      .map((row, index) => {
                        const value =
                          row[
                            metric as
                              | "vacant"
                              | "people"
                              | "span"
                              | "linked"
                              | "progress"
                          ];
                        const ceiling = Math.max(
                          1,
                          ...compare.map(
                            (peer) =>
                              peer[
                                metric as
                                  | "vacant"
                                  | "people"
                                  | "span"
                                  | "linked"
                                  | "progress"
                              ] ?? 0,
                          ),
                        );
                        return (
                          <button
                            key={row.u.id}
                            className="formal-peer-card"
                            onClick={(event) =>
                              choose(row.u.id, event.currentTarget)
                            }
                          >
                            <small>
                              {index + 1} ·{" "}
                              {
                                levels.find(
                                  (level) => level.id === row.u.levelId,
                                )?.name
                              }
                            </small>
                            <strong>{row.u.name}</strong>
                            <span className="formal-peer-meter">
                              {value == null ? (
                                <small>Sem dado comparável</small>
                              ) : (
                                <>
                                  <meter
                                    aria-label="Medida selecionada"
                                    value={value}
                                    min={0}
                                    max={ceiling}
                                  />
                                  <b>
                                    {value}
                                    {metric === "progress" && "%"}
                                  </b>
                                </>
                              )}
                            </span>
                            <span>
                              {row.people}{" "}
                              {row.people === 1 ? "pessoa" : "pessoas"} ·{" "}
                              {row.vacant} {row.vacant === 1 ? "vaga" : "vagas"}{" "}
                              · {row.span}{" "}
                              {row.span === 1 ? "reporte" : "reportes"}
                            </span>
                          </button>
                        );
                      })}
                  </div>
                  <details className="formal-secondary-details">
                    <summary>Tabela de indicadores</summary>
                    <div className="formal-responsive-table">
                      <table>
                        <thead>
                          <tr>
                            <th>Unidade</th>
                            <th>Pessoas</th>
                            <th>Ocupadas</th>
                            <th>Vagas</th>
                            <th>Reportes diretos</th>
                            <th>Com ficha</th>
                            <th>Objetivos visíveis</th>
                          </tr>
                        </thead>
                        <tbody>
                          {compare
                            .filter((row) => match(row.u.name))
                            .map((row) => (
                              <tr key={row.u.id}>
                                <th>{unitButton(row.u)}</th>
                                <td>{row.people}</td>
                                <td>{row.occupied}</td>
                                <td>
                                  {row.vacant} de {row.all}
                                </td>
                                <td>{row.span}</td>
                                <td>{row.linked}</td>
                                <td>
                                  {row.goals
                                    ? format(row.progress) + " · " + row.goals
                                    : "Sem dado comparável"}
                                </td>
                              </tr>
                            ))}
                        </tbody>
                      </table>
                    </div>
                  </details>
                </Block>
              )}
              {mode === "me" && (
                <Block title="A partir de mim">
                  <div className="formal-inline-controls">
                    <Select
                      label="Pessoa"
                      value={person}
                      onChange={setPerson}
                      options={memberOptions.slice(1)}
                    />
                    {query.get("from") === "profile" && (
                      <button
                        onClick={() =>
                          c.navigate(
                            "/members/" +
                              (query.get("person") ||
                                c.bootstrap.membership.id),
                          )
                        }
                      >
                        Voltar ao perfil
                      </button>
                    )}
                    {c.bootstrap.modules.goals && (
                      <button
                        onClick={() =>
                          c.navigate("/goals?new=1&member=" + person)
                        }
                      >
                        Criar objetivo para esta pessoa
                      </button>
                    )}
                  </div>
                  {positions
                    .filter((p) => p.memberId === person)
                    .map((p) => {
                      const lead = positions.find((s) => s.id === p.reportsTo);
                      const peers = positions.filter(
                        (s) =>
                          p.reportsTo &&
                          s.reportsTo === p.reportsTo &&
                          s.id !== p.id,
                      );
                      const team = positions.filter(
                        (s) => s.reportsTo === p.id,
                      );
                      return (
                        <section
                          className="formal-person-map"
                          key={p.id}
                          aria-label={"Rede de reporte · " + p.label}
                        >
                          <div className="formal-person-lead">
                            <h3>A quem recorrer</h3>
                            {lead ? (
                              <>
                                <p>
                                  Gestão formal da posição
                                  {lead.memberId
                                    ? "."
                                    : " · posição de gestão vaga."}
                                </p>
                                {positionButton(lead)}
                              </>
                            ) : (
                              <p>Sem reporte formal registrado.</p>
                            )}
                          </div>
                          <div className="formal-person-identity">
                            <small>
                              {name(p.unitId)} ·{" "}
                              {p.head ? "Titularidade" : "Posição formal"}
                            </small>
                            {positionButton(p)}
                            {p.profileId && (
                              <button
                                onClick={() =>
                                  c.navigate("/cargos/" + p.profileId)
                                }
                              >
                                Ficha · {p.profileTitle}
                              </button>
                            )}
                          </div>
                          <div className="formal-person-report">
                            <section>
                              <h3>Pares</h3>
                              {peers.length ? (
                                <div className="formal-cards">
                                  {peers.map(positionButton)}
                                </div>
                              ) : (
                                <p>Sem pares no mesmo reporte.</p>
                              )}
                            </section>
                            <section>
                              <h3>Time</h3>
                              {team.length ? (
                                <div className="formal-cards">
                                  {team.map(positionButton)}
                                </div>
                              ) : (
                                <p>Sem reportes diretos.</p>
                              )}
                            </section>
                          </div>
                        </section>
                      );
                    })}
                  {!positions.some((p) => p.memberId === person) && (
                    <p>Sem posição formal registrada.</p>
                  )}
                  {contacts.length > 0 && (
                    <details>
                      <summary>Contatos por responsabilidade de papel</summary>
                      {contacts.map(({ role, people }) => (
                        <section key={role.id}>
                          <h3>
                            <button
                              onClick={() => c.navigate("/roles/" + role.id)}
                            >
                              {
                                c.structure.nodes.find(
                                  (n) => n.entityId === role.id,
                                )?.name
                              }
                            </button>
                          </h3>
                          <ul>
                            {role.responsibilities?.map((item) => (
                              <li key={item.id}>{item.text}</li>
                            ))}
                          </ul>
                          {people.map((id) => (
                            <button
                              key={id}
                              onClick={() => c.navigate("/members/" + id)}
                            >
                              {c.members.find((m) => m.id === id)
                                ?.displayName ?? "Pessoa ocupante"}
                            </button>
                          ))}
                        </section>
                      ))}
                    </details>
                  )}
                  {c.bootstrap.modules.goals &&
                    (() => {
                      const personalGoals = (goals.data?.items ?? []).filter(
                        (g) => g.ownerType === "MEMBER" && g.ownerId === person,
                      );
                      return (
                        <section className="formal-person-objectives">
                          <h3>Objetivos da pessoa</h3>
                          {personalGoals.length ? (
                            <div className="formal-cards">
                              {personalGoals.map((g) => (
                                <button
                                  key={g.id}
                                  onClick={() => c.navigate("/goals/" + g.id)}
                                >
                                  {g.title} · {format(g.progress.display)}
                                </button>
                              ))}
                            </div>
                          ) : (
                            <p>Nenhum objetivo visível neste recorte.</p>
                          )}
                        </section>
                      );
                    })()}
                  {c.structure.occupancies
                    .filter(
                      (o) =>
                        o.memberId === person &&
                        Date.parse(o.startsAt) <= Date.now() &&
                        (!o.endsAt || Date.parse(o.endsAt) > Date.now()),
                    )
                    .map((o) => {
                      const role = c.structure.nodes.find(
                        (n) => n.entityId === o.roleId,
                      );
                      const circle = c.structure.nodes.find(
                        (n) => n.entityId === o.circleId,
                      );
                      return role ? (
                        <button
                          key={o.roleId}
                          onClick={() => c.navigate("/roles/" + role.entityId)}
                        >
                          Papel · {role.name}
                          {circle ? " · " + circle.name : ""}
                        </button>
                      ) : null;
                    })}
                </Block>
              )}
              {mode === "live" && (
                <Block title="Da unidade formal ao círculo">
                  <Select
                    label="Unidade de origem"
                    value={unit?.id ?? ""}
                    options={[
                      ["", "Todas as unidades"],
                      ...unitOptions.slice(1),
                    ]}
                    onChange={(id) => open("live", id)}
                  />
                  <button onClick={() => open("map", unit?.id)}>
                    Voltar à estrutura formal
                  </button>
                  {(() => {
                    const rows = (live.data?.items ?? []).filter(
                      (row) => !unit || row.unitId === unit.id,
                    );
                    if (!rows.length)
                      return (
                        <p>
                          Nenhum vínculo de ocupação entre os dois contextos
                          neste recorte.
                        </p>
                      );
                    const grouped = new Map<string, Live[]>();
                    for (const row of rows) {
                      const key = row.unitId + "/" + row.circleId;
                      grouped.set(key, [...(grouped.get(key) ?? []), row]);
                    }
                    return (
                      <>
                        <p>
                          O destino é o círculo onde a pessoa energiza um papel.
                          A mesma pessoa conta uma vez por fluxo.
                        </p>
                        <div
                          className="formal-flow-diagram"
                          aria-label="Fluxos agregados da unidade ao círculo"
                        >
                          <header>
                            <strong>Unidades formais</strong>
                            <span>Pessoas por fluxo</span>
                            <strong>Círculos</strong>
                          </header>
                          {[...grouped.entries()].map(([key, items]) => {
                            const first = items[0];
                            const people = new Set(
                              items.map((item) => item.memberId),
                            ).size;
                            return (
                              <button
                                key={key}
                                className="formal-flow"
                                onClick={() => {
                                  const target = document.getElementById(
                                    "flow-" + key,
                                  ) as HTMLDetailsElement | null;
                                  if (target) {
                                    target.open = true;
                                    target.querySelector("summary")?.focus();
                                  }
                                }}
                              >
                                <strong>{name(first.unitId)}</strong>
                                <span>
                                  <i
                                    style={{
                                      blockSize: Math.min(22, 2 + people * 2),
                                    }}
                                  />
                                  {people} {people === 1 ? "pessoa" : "pessoas"}
                                </span>
                                <strong>{first.circle}</strong>
                              </button>
                            );
                          })}
                        </div>
                        {[...grouped.entries()].map(([key, items]) => {
                          const first = items[0],
                            people = new Set(
                              items.map((item) => item.memberId),
                            );
                          return (
                            <details key={key} id={"flow-" + key}>
                              <summary>
                                {name(first.unitId)} → {first.circle} ·{" "}
                                {people.size}{" "}
                                {people.size === 1 ? "pessoa" : "pessoas"}
                              </summary>
                              <ul>
                                {items.map((row) => (
                                  <li key={row.memberId + row.roleId}>
                                    <button
                                      onClick={() =>
                                        c.navigate(
                                          location("me", undefined, true) +
                                            "&person=" +
                                            row.memberId,
                                        )
                                      }
                                    >
                                      {c.members.find(
                                        (m) => m.id === row.memberId,
                                      )?.displayName ?? "Pessoa"}
                                    </button>
                                    {" · "}
                                    <button
                                      onClick={() =>
                                        c.navigate("/roles/" + row.roleId)
                                      }
                                    >
                                      {row.role}
                                    </button>
                                  </li>
                                ))}
                              </ul>
                              {c.bootstrap.modules.governance && (
                                <details>
                                  <summary>
                                    Registrar questão em Governança
                                  </summary>
                                  <Form
                                    label="Registrar tensão"
                                    busy={busy}
                                    onSubmit={async (form) => {
                                      const result = await save<{ id: string }>(
                                        "/tensions",
                                        {
                                          title: str(form, "title"),
                                          circleId: first.circleId,
                                          description:
                                            str(form, "description") +
                                            "\n\nOrigem: " +
                                            name(first.unitId) +
                                            " → " +
                                            first.circle,
                                        },
                                      );
                                      if (result)
                                        c.navigate(
                                          "/structure/tensions?tensionId=" +
                                            result.id +
                                            "&returnTo=" +
                                            encodeURIComponent(
                                              location("live", first.unitId),
                                            ),
                                        );
                                    }}
                                  >
                                    <label>
                                      Título da questão
                                      <input
                                        name="title"
                                        required
                                        maxLength={180}
                                      />
                                    </label>
                                    <label>
                                      O que precisa ser investigado?
                                      <textarea
                                        name="description"
                                        required
                                        maxLength={1000}
                                      />
                                    </label>
                                  </Form>
                                </details>
                              )}
                            </details>
                          );
                        })}
                      </>
                    );
                  })()}
                </Block>
              )}
            </div>
            {(unit || seat) && (
              <DetailDrawer
                headingId="formal-drawer-heading"
                title={unit?.name ?? seat?.label ?? ""}
                kicker={
                  unit
                    ? [
                        levels.find((level) => level.id === unit.levelId)?.name,
                        unit.parentId && name(unit.parentId),
                      ]
                        .filter(Boolean)
                        .join(" · ")
                    : name(seat?.unitId ?? null)
                }
                closeLabel="Fechar detalhe"
                onClose={closeDetail}
                action={
                  capabilities.manage &&
                  !editing && (
                    <button
                      type="button"
                      className="formal-detail-icon"
                      aria-label={unit ? "Editar unidade" : "Editar posição"}
                      title={unit ? "Editar unidade" : "Editar posição"}
                      onClick={() => setEditing(true)}
                    >
                      <Pencil size={16} aria-hidden="true" />
                    </button>
                  )
                }
              >
                {editing ? (
                  unit ? (
                    unitForm(unit)
                  ) : (
                    seatForm(seat)
                  )
                ) : unit ? (
                  <>
                    <div
                      className="formal-detail-stats"
                      aria-label="Posições da unidade"
                    >
                      <div>
                        <strong>{selectedUnitSeats.length}</strong>
                        <span>Posições</span>
                      </div>
                      <div>
                        <strong>{directOccupants}</strong>
                        <span>Ocupadas</span>
                      </div>
                      <div>
                        <strong>
                          {selectedUnitSeats.length - directOccupants}
                        </strong>
                        <span>Vagas</span>
                      </div>
                    </div>
                    <section className="formal-detail-section">
                      <InContext c={c} id={unit.id} unit/>
                      <h3>Posições e ocupantes</h3>
                      {selectedUnitSeats.length ? (
                        <DetailList
                          key={unit.id}
                          items={selectedUnitSeats
                            .slice()
                            .sort((a, b) => Number(b.head) - Number(a.head))}
                          searchLabel="Buscar posições ou ocupantes"
                          searchText={(position) =>
                            position.label + " " + (position.memberName ?? "Vaga")
                          }
                          renderItem={(position) => (
                              <button
                                type="button"
                                className="formal-detail-row"
                                key={position.id}
                                onClick={(event) =>
                                  choose(position.id, event.currentTarget)
                                }
                              >
                                <span>
                                  <strong>
                                    {position.memberName ?? "Vaga"}
                                  </strong>
                                  <small>{position.label}</small>
                                </span>
                                {position.head && (
                                  <small className="formal-detail-badge">
                                    Titular
                                  </small>
                                )}
                                <ArrowUpRight size={15} aria-hidden="true" />
                              </button>
                          )}
                        />
                      ) : (
                        <p>
                          Nenhuma posição cadastrada diretamente nesta unidade.
                        </p>
                      )}
                    </section>
                    {c.bootstrap.modules.goals && (
                      <section className="formal-detail-section">
                        <h3>Objetivos</h3>
                        {selectedUnitGoals.length > 0 && (
                          <div className="formal-detail-list">
                            {selectedUnitGoals.map((goal) => (
                              <button
                                className="formal-detail-row"
                                key={goal.id}
                                onClick={() => c.navigate("/goals/" + goal.id)}
                              >
                                <strong>{goal.title}</strong>
                                <small>{format(goal.progress.display)}</small>
                              </button>
                            ))}
                          </div>
                        )}
                        <button
                          className="formal-detail-link"
                          onClick={() =>
                            c.navigate("/goals?new=1&unit=" + unit.id)
                          }
                        >
                          Criar objetivo para esta unidade
                        </button>
                      </section>
                    )}
                    <section className="formal-detail-section">
                      <h3>Estrutura viva</h3>
                      <button
                        className="formal-detail-link"
                        onClick={() => open("live", unit.id)}
                      >
                        Examinar vínculos com círculos
                      </button>
                    </section>
                  </>
                ) : (
                  seat && (
                    <>
                      <section className="formal-detail-section">
                        <h3>Ocupação</h3>
                        <p>
                          {seat.memberName ?? "Vaga"}
                          {seat.head ? " · Titular" : ""}
                        </p>
                      </section>
                      <section className="formal-detail-section">
                        <h3>Vínculos da posição</h3>
                        <button
                          className="formal-detail-link"
                          onClick={() => open(mode, seat.unitId)}
                        >
                          {name(seat.unitId)}
                        </button>
                        {manager && (
                          <button
                            className="formal-detail-link"
                            onClick={() => open(mode, manager.id)}
                          >
                            Reporta para{" "}
                            {manager.memberName ?? manager.label + " · vaga"}
                          </button>
                        )}
                        {seat.profileId && (
                          <button
                            className="formal-detail-link"
                            onClick={() =>
                              c.navigate("/cargos/" + seat.profileId)
                            }
                          >
                            Ficha · {seat.profileTitle}
                          </button>
                        )}
                      </section>
                      {capabilities.manage && (
                        <section className="formal-detail-section">
                          <OccupancyChange
                            key={seat.id}
                            context={c}
                            seat={seat}
                            positions={positions}
                            goals={goals.data?.items ?? []}
                            revision={currentRevision}
                            refresh={refresh}
                          />
                        </section>
                      )}
                    </>
                  )
                )}
              </DetailDrawer>
            )}
          </div>
        )}
    </Workspace>
  );
}
export const feature: FeatureDefinition = {
  id: "organogram",
  module: "structure",
  label: "Organograma",
  matches: (path) => /^\/organograma(?:[/?]|$)/.test(path),
  Component: Organogram,
};
