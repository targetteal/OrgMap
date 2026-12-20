import {
  type OrganogramEvidence,
  type DocumentRow,
} from "./document-extraction";
import { OrganogramScenarios } from "./OrganogramScenarios";
import { ResourcePanel } from "../platform";
import { hierarchy, pack } from "d3-hierarchy";
import { useRef, useState } from "react";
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
] as const;
const format = (value: number | null) =>
  value === null ? "Sem medição" : Math.round(value) + "%";
function parseCsv(raw: string): DraftRow[] {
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
  const header = rows
    .shift()
    ?.map((x) => x.replace(/^\uFEFF/, "").toLowerCase());
  const required = ["nivel", "unidade", "posicao", "chave"];
  if (!header || required.some((key) => !header.includes(key)))
    throw Error("O CSV precisa das colunas nivel, unidade, posicao e chave.");
  return rows.map((row, index) => {
    const get = (x: string) => row[header.indexOf(x)] ?? "";
    if (required.some((key) => !get(key)))
      throw Error(
        "Preencha as colunas obrigatórias na linha " + (index + 2) + ".",
      );
    return {
      level: get("nivel"),
      unit: get("unidade"),
      parent: get("unidade_pai"),
      position: get("posicao"),
      positionKey: get("chave"),
      ...(header.includes("reporte") ? { reportsTo: get("reporte") } : {}),
      ...(header.includes("membro_id")
        ? { memberId: get("membro_id") || null }
        : {}),
      ...(header.includes("cargo_id")
        ? { profileId: get("cargo_id") || null }
        : {}),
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
    [workbook, setWorkbook] = useState<File | null>(null),
    [error, setError] = useState("");
  const active = data?.items.find((d) => d.id === selected);
  const { save, busy, error: writeError } = useSave(c, refresh);
  return (
    <div className="formal-stack">
      <Feedback
        error={error || writeError || readError || job.error}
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
            onChange={(event) => {
              const f = event.target.files?.[0];
              if (!f) return;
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
                setWorkbook(f);
                setFile("");
                setError("");
                return;
              }
              setWorkbook(null);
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
              setWorkbook(null);
              setFile(event.target.value);
            }}
            placeholder={
              "nivel;unidade;unidade_pai;posicao;chave;reporte\nDiretoria;Operações;;Diretora;D1;\nGerência;Atendimento;Operações;Gerente;G1;D1"
            }
          />
        </label>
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
          disabled={(!file.trim() && !workbook && !evidence) || busy || reading}
          onClick={async () => {
            setError("");
            try {
              let body: {
                sourceName: string;
                rows?: DraftRow[];
                workbookBase64?: string;
                evidence?: OrganogramEvidence;
              };
              if (workbook) {
                const bytes = new Uint8Array(await workbook.arrayBuffer());
                let binary = "";
                for (const byte of bytes) binary += String.fromCharCode(byte);
                body = { sourceName: filename, workbookBase64: btoa(binary) };
              } else
                body = file.trim()
                  ? { sourceName: filename, rows: parseCsv(file) }
                  : { sourceName: evidence!.name, rows: sampleRows };
              if (evidence) body.evidence = evidence;
              const saved = await save<{ id: string; rows: DraftRow[] }>(
                "/organogram/imports",
                body,
              );
              if (saved) {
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
              setSelected(id);
              setRemember(false);
              setRows(data.items.find((d) => d.id === id)?.sourceRows ?? []);
            }}
          />
        )}
      </Block>
      {active && (
        <Block
          title={
            active.stage === "PUBLISHED" ? "Lote publicado" : "Conciliação"
          }
        >
          <p>
            {active.plan.units.length} unidades · {active.plan.positionsCount}{" "}
            posições · {active.plan.updates ?? 0} já vinculadas
          </p>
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

              <div className="formal-responsive-table">
                <table>
                  <thead>
                    <tr>
                      {[
                        "Linha",
                        "Nível",
                        "Unidade",
                        "Unidade superior",
                        "Posição",
                        "Chave",
                        "Reporte",
                        "Pessoa",
                        "Cargo",
                        "Vínculo existente",
                        "",
                      ].map((title, i) => (
                        <th key={i}>{title}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row, index) => (
                      <tr key={index}>
                        <th>{index + 1}</th>
                        {(
                          [
                            "level",
                            "unit",
                            "parent",
                            "position",
                            "positionKey",
                            "reportsTo",
                          ] as const
                        ).map((key, i) => (
                          <td key={key}>
                            <input
                              aria-label={
                                [
                                  "Nível",
                                  "Unidade",
                                  "Unidade superior",
                                  "Posição",
                                  "Chave",
                                  "Reporte",
                                ][i] +
                                " da linha " +
                                (index + 1)
                              }
                              value={row[key] ?? ""}
                              onChange={(event) =>
                                setRows(
                                  rows.map((r, n) =>
                                    n === index
                                      ? { ...r, [key]: event.target.value }
                                      : r,
                                  ),
                                )
                              }
                            />
                          </td>
                        ))}
                        <td>
                          <Select
                            label={"Pessoa da linha " + (index + 1)}
                            options={[["keep", "Preservar atual"], ...members]}
                            value={
                              row.memberId === undefined
                                ? "keep"
                                : (row.memberId ?? "")
                            }
                            onChange={(value) =>
                              setRows(
                                rows.map((r, n) =>
                                  n === index
                                    ? {
                                        ...r,
                                        memberId:
                                          value === "keep"
                                            ? undefined
                                            : value || null,
                                      }
                                    : r,
                                ),
                              )
                            }
                          />
                        </td>
                        <td>
                          <Select
                            label={"Cargo da linha " + (index + 1)}
                            options={[["keep", "Preservar atual"], ...profiles]}
                            value={
                              row.profileId === undefined
                                ? "keep"
                                : (row.profileId ?? "")
                            }
                            onChange={(value) =>
                              setRows(
                                rows.map((r, n) =>
                                  n === index
                                    ? {
                                        ...r,
                                        profileId:
                                          value === "keep"
                                            ? undefined
                                            : value || null,
                                      }
                                    : r,
                                ),
                              )
                            }
                          />
                        </td>
                        <td>
                          <Select
                            label={
                              "Vincular posição existente na linha " +
                              (index + 1)
                            }
                            value={row.existingPositionId ?? ""}
                            options={[
                              ["", "Usar chave da origem"],
                              ...positions,
                            ]}
                            onChange={(value) =>
                              setRows(
                                rows.map((entry, n) =>
                                  n === index
                                    ? {
                                        ...entry,
                                        existingPositionId: value || undefined,
                                      }
                                    : entry,
                                ),
                              )
                            }
                          />
                          {row.sourcePage !== undefined && (
                            <small>
                              {active.plan.evidence?.format === "PPTX"
                                ? "Slide"
                                : "Página"}{" "}
                              {row.sourcePage}
                            </small>
                          )}
                        </td>
                        <td>
                          <button
                            onClick={() =>
                              setRows(rows.filter((_, n) => n !== index))
                            }
                          >
                            Remover linha {index + 1}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="formal-row">
                <button onClick={() => setRows([...rows, { ...blank }])}>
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
  function compare<T extends { id: string }>(
    old: T[],
    recent: T[],
    label: (row: T) => string,
  ) {
    const previous = new Map(old.map((entry) => [entry.id, entry])),
      next = new Map(recent.map((entry) => [entry.id, entry]));
    return [
      ...recent.flatMap((entry) => {
        const prior = previous.get(entry.id);
        return !prior
          ? [label(entry) + " · adicionada"]
          : JSON.stringify(prior) !== JSON.stringify(entry)
            ? [label(prior) + " → " + label(entry) + " · alterada"]
            : [];
      }),
      ...old
        .filter((entry) => !next.has(entry.id))
        .map((entry) => label(entry) + " · removida"),
    ];
  }
  const diff =
    a.data && b.data
      ? [
          ...compare(a.data.data.units, b.data.data.units, (item) => item.name),
          ...compare(
            a.data.data.positions,
            b.data.data.positions,
            (item) => item.label + " · " + (item.memberName ?? "Vaga"),
          ),
        ]
      : null;
  return (
    <Block title="Comparar capturas">
      <Feedback error={error || list.error || a.error || b.error} busy={busy} />
      {manage && (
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
      )}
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
      {diff &&
        (diff.length ? (
          <ul>
            {diff.map((text, i) => (
              <li key={i}>{text}</li>
            ))}
          </ul>
        ) : (
          <p>Nenhuma diferença entre as capturas.</p>
        ))}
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
  const [tick, setTick] = useState(0),
    [search, setSearch] = useState(""),
    [level, setLevel] = useState(""),
    [zoom, setZoom] = useState("detail"),
    [shape, setShape] = useState("tree");
  const [filter, setFilter] = useState("all"),
    [person, setPerson] = useState(c.bootstrap.membership.id),
    [editing, setEditing] = useState(false);
  const [metric, setMetric] = useState("vacant");
  const focus = useRef<HTMLElement | null>(null);
  const refresh = () => setTick((i) => i + 1);
  const enabled = c.bootstrap.modules.organogram === true;
  const url = new URL(c.path, "http://orgmap.local"),
    mode =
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
  const unit = units.find((u) => u.id === selected),
    seat = positions.find((p) => p.id === selected);
  const manager = seat && positions.find((p) => p.id === seat.reportsTo);
  const name = (id: string | null) =>
    units.find((u) => u.id === id)?.name ?? "";
  const levelsOptions: [string, string][] = levels.map((l) => [l.id, l.name]);
  const unitOptions: [string, string][] = [
    ["", "Sem unidade superior"],
    ...units.map((u): [string, string] => [u.id, u.name]),
  ];
  const memberOptions: [string, string][] = [
    ["", "Vaga"],
    ...c.members
      .filter((m) => m.status === "ACTIVE")
      .map((m): [string, string] => [m.id, m.displayName]),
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
  function open(nextMode: string, nextItem?: string | null) {
    const params = new URLSearchParams();
    if (nextMode !== "map") params.set("view", nextMode);
    if (nextItem) params.set("item", nextItem);
    setEditing(false);
    c.navigate("/organograma" + (params.size ? "?" + params : ""));
  }
  function choose(id: string, node: HTMLElement) {
    focus.current = node;
    open(mode, id);
    requestAnimationFrame(() =>
      document.querySelector<HTMLElement>("#formal-drawer-heading")?.focus(),
    );
  }
  const match = (s: string) =>
    s.toLocaleLowerCase("pt-BR").includes(search.toLocaleLowerCase("pt-BR"));
  const maxDepth = levels.find((l) => l.id === level)?.depth ?? 16;
  const depth = new Map(levels.map((l) => [l.id, l.depth]));
  const shown = units.filter((u) => (depth.get(u.levelId) ?? 0) <= maxDepth);
  const unitSeats = (id: string) => positions.filter((p) => p.unitId === id);
  const rollup = (id: string) => {
    const sub = new Set<string>([id]);
    for (let i = 0; i < levels.length; i++)
      for (const u of units)
        if (u.parentId && sub.has(u.parentId)) sub.add(u.id);
    return positions.filter((p) => sub.has(p.unitId));
  };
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
  function tree(parent: string | null) {
    return shown
      .filter((u) => u.parentId === parent)
      .map((u) => (
        <div key={u.id} className="formal-branch">
          {unitButton(u)}
          {tree(u.id)}
        </div>
      ));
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
  const positionTree = (parent: string | null): React.ReactNode =>
    positions
      .filter((p) => p.reportsTo === parent)
      .map((p) => (
        <div className="formal-branch" key={p.id}>
          {(!search || match(p.label + " " + p.memberName)) &&
            (filter !== "vacant" || !p.memberId) &&
            positionButton(p)}
          {positionTree(p.id)}
        </div>
      ));
  const unitForm = (u?: Unit) => (
    <Form
      key={u?.id ?? "new-unit"}
      label={u ? "Salvar unidade" : "Criar unidade"}
      busy={busy}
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
      <label>
        Nome
        <input name="name" defaultValue={u?.name} required maxLength={180} />
      </label>
      <label>
        Sigla
        <input
          name="abbreviation"
          defaultValue={u?.abbreviation}
          maxLength={24}
        />
      </label>
      <Select
        label="Nível"
        name="levelId"
        required
        options={levelsOptions}
        initial={u?.levelId}
      />
      <Select
        label="Unidade superior"
        name="parentId"
        options={unitOptions.filter(([id]) => id !== u?.id)}
        initial={u?.parentId ?? ""}
      />
      <label>
        <input type="checkbox" name="staff" defaultChecked={u?.staff} /> Unidade
        de staff
      </label>
    </Form>
  );
  const seatForm = (p?: Seat) => (
    <Form
      key={p?.id ?? "new-position"}
      label={p ? "Salvar posição" : "Criar posição"}
      busy={busy}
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
      <label>
        Título da posição
        <input name="label" defaultValue={p?.label} maxLength={180} required />
      </label>
      <Select
        label="Unidade"
        name="unitId"
        required
        options={unitOptions.slice(1)}
        initial={p?.unitId ?? unit?.id}
      />
      {c.bootstrap.modules.positions && (
        <Select
          label="Cargo"
          name="profileId"
          options={profileOptions}
          initial={p?.profileId ?? ""}
        />
      )}
      <Select
        label="Reporta para"
        name="reportsTo"
        options={seatOptions.filter(([id]) => id !== p?.id)}
        initial={p?.reportsTo ?? ""}
      />
      <label>
        <input type="checkbox" name="head" defaultChecked={p?.head} /> Titular
        da unidade
      </label>
    </Form>
  );
  const compare = shown
    .filter((u) => !level || u.levelId === level)
    .map((u) => {
      const all = rollup(u.id),
        own = unitSeats(u.id),
        occupied = all.filter((p) => p.memberId).length;
      const vacant = all.length - occupied,
        head = own.find((p) => p.head);
      const span = head
        ? positions.filter((p) => p.reportsTo === head.id).length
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
      return { u, all: all.length, occupied, vacant, span, linked, progress };
    })
    .sort(
      (a, b) => (b[metric as "vacant"] ?? 0) - (a[metric as "vacant"] ?? 0),
    );
  return (
    <Workspace>
      <div className="formal-toolbar" aria-label="Leituras">
        {modes
          .filter(([key]) => key !== "import" || capabilities.import)
          .map(([key, label]) => (
            <button
              key={key}
              aria-pressed={mode === key}
              onClick={() => open(key, selected)}
            >
              {label}
            </button>
          ))}
      </div>
      <Feedback
        error={error || model.error || live.error || catalog.error}
        busy={busy}
      />
      {(mode === "map" || mode === "people" || mode === "peers") && (
        <div className="formal-toolbar">
          <label>
            Buscar
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Unidade, posição ou pessoa"
            />
          </label>
          <Select
            label={mode === "peers" ? "Nível comparado" : "Nível visível"}
            options={[["", "Todos os níveis"], ...levelsOptions]}
            value={level}
            onChange={setLevel}
          />
          {mode === "map" && (
            <>
              <Select
                label="Apresentação"
                options={[
                  ["tree", "Árvore"],
                  ["layers", "Camadas"],
                  ["circles", "Círculos"],
                ]}
                value={shape}
                onChange={setShape}
              />
              <Select
                label="Detalhe"
                options={[
                  ["detail", "Detalhe"],
                  ["names", "Nomes"],
                  ["map", "Visão geral"],
                ]}
                value={zoom}
                onChange={setZoom}
              />
            </>
          )}
          {mode !== "peers" && (
            <Select
              label="Realçar"
              options={[
                ["all", "Tudo"],
                ["vacant", "Vagas"],
                ...(c.bootstrap.modules.goals
                  ? [["goals", "Objetivos"] as [string, string]]
                  : []),
              ]}
              value={filter}
              onChange={setFilter}
            />
          )}
        </div>
      )}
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
      {mode !== "import" && mode !== "history" && (
        <div className={unit || seat ? "formal-columns" : ""}>
          <div className="formal-stack">
            {mode === "map" && (
              <Block title="Unidades">
                {!units.length && (
                  <p>
                    Crie o primeiro nível e a primeira unidade, ou importe uma
                    planilha.
                  </p>
                )}
                {shape === "circles" && (
                  <Circles
                    units={shown}
                    seats={positions}
                    selected={selected}
                    onOpen={(id) => open(mode, id)}
                  />
                )}
                {shape === "layers" ? (
                  levels
                    .filter((l) => l.depth <= maxDepth)
                    .map((l) => (
                      <section className="formal-band" key={l.id}>
                        <h3>{l.name}</h3>
                        <div className="formal-layer">
                          {shown
                            .filter(
                              (u) =>
                                u.levelId === l.id &&
                                match(u.name) &&
                                (filter !== "vacant" ||
                                  rollup(u.id).some((p) => !p.memberId)),
                            )
                            .map((u) => (
                              <div
                                key={u.id}
                                style={{
                                  flexGrow: Math.max(1, rollup(u.id).length),
                                }}
                              >
                                {unitButton(u)}
                              </div>
                            ))}
                        </div>
                      </section>
                    ))
                ) : shape === "tree" && !search && filter !== "vacant" ? (
                  tree(null)
                ) : (
                  <div className="formal-cards">
                    {shown
                      .filter(
                        (u) =>
                          match(u.name) &&
                          (filter !== "vacant" ||
                            rollup(u.id).some((p) => !p.memberId)),
                      )
                      .map((u) => (
                        <div key={u.id}>{unitButton(u)}</div>
                      ))}
                  </div>
                )}
              </Block>
            )}
            {mode === "people" && (
              <Block title="Linhas de reporte por posição">
                {positions.length ? (
                  positionTree(null)
                ) : (
                  <p>Nenhuma posição cadastrada.</p>
                )}
              </Block>
            )}
            {mode === "peers" && (
              <Block title="Comparar unidades">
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
                <div className="formal-responsive-table">
                  <table>
                    <thead>
                      <tr>
                        <th>Unidade</th>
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
                            <td>{row.occupied}</td>
                            <td>
                              {row.vacant} de {row.all}
                            </td>
                            <td>{row.span}</td>
                            <td>{row.linked}</td>
                            <td>{format(row.progress)}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </Block>
            )}
            {mode === "me" && (
              <Block title="A partir de mim">
                <Select
                  label="Pessoa"
                  value={person}
                  onChange={setPerson}
                  options={memberOptions.slice(1)}
                />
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
                    const team = positions.filter((s) => s.reportsTo === p.id);
                    return (
                      <section className="formal-stack" key={p.id}>
                        {positionButton(p)}
                        <h3>A quem recorrer</h3>
                        {lead ? (
                          positionButton(lead)
                        ) : (
                          <p>Sem reporte formal registrado.</p>
                        )}
                        {!!peers.length && (
                          <>
                            <h3>Pares</h3>
                            <div className="formal-cards">
                              {peers.map(positionButton)}
                            </div>
                          </>
                        )}
                        {!!team.length && (
                          <>
                            <h3>Time</h3>
                            <div className="formal-cards">
                              {team.map(positionButton)}
                            </div>
                          </>
                        )}
                      </section>
                    );
                  })}
                {!positions.some((p) => p.memberId === person) && (
                  <p>Sem posição formal registrada.</p>
                )}
                {(goals.data?.items ?? [])
                  .filter(
                    (g) => g.ownerType === "MEMBER" && g.ownerId === person,
                  )
                  .map((g) => (
                    <button
                      key={g.id}
                      onClick={() => c.navigate("/goals/" + g.id)}
                    >
                      {g.title} · {format(g.progress.display)}
                    </button>
                  ))}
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
                    return role ? (
                      <button
                        key={o.roleId}
                        onClick={() => c.navigate("/roles/" + role.entityId)}
                      >
                        Papel · {role.name}
                      </button>
                    ) : null;
                  })}
              </Block>
            )}
            {mode === "live" && (
              <Block title="Da unidade formal ao círculo">
                {!live.data?.items.length && (
                  <p>
                    Nenhum vínculo de ocupação entre os dois contextos neste
                    recorte.
                  </p>
                )}
                {[
                  ...new Set(
                    (live.data?.items ?? []).map(
                      (row) => row.unitId + "/" + row.circleId,
                    ),
                  ),
                ].map((key) => {
                  const rows = live.data!.items.filter(
                    (row) => row.unitId + "/" + row.circleId === key,
                  );
                  const people = new Set(rows.map((row) => row.memberId));
                  return (
                    <details key={key}>
                      <summary>
                        {name(rows[0].unitId)} → {rows[0].circle} ·{" "}
                        {people.size} {people.size === 1 ? "pessoa" : "pessoas"}
                      </summary>
                      <ul>
                        {rows.map((row) => (
                          <li key={row.memberId + row.roleId}>
                            {c.members.find((m) => m.id === row.memberId)
                              ?.displayName ?? "Pessoa"}{" "}
                            · {row.role}
                          </li>
                        ))}
                      </ul>
                    </details>
                  );
                })}
              </Block>
            )}
            {capabilities.manage && mode === "map" && (
              <details className="formal-block">
                <summary>Configurar níveis, unidades e posições</summary>
                <Form
                  label="Criar nível"
                  busy={busy}
                  onSubmit={(form) =>
                    void save("/organogram/levels", {
                      name: str(form, "name"),
                      depth: Number(str(form, "depth")),
                    })
                  }
                >
                  <label>
                    Nome do nível
                    <input required name="name" />
                  </label>
                  <label>
                    Ordem (começa em 0)
                    <input
                      required
                      type="number"
                      name="depth"
                      min={0}
                      max={15}
                      defaultValue={levels.length}
                    />
                  </label>
                </Form>
                {levels.map((l) => (
                  <Form
                    key={l.id + l.name}
                    label={"Renomear " + l.name}
                    busy={busy}
                    onSubmit={(data) =>
                      void save(
                        "/organogram/levels/" + l.id,
                        { name: str(data, "name"), depth: l.depth },
                        { method: "PATCH", version: currentRevision },
                      )
                    }
                  >
                    <label>
                      Nível {l.depth}
                      <input name="name" required defaultValue={l.name} />
                    </label>
                  </Form>
                ))}
                {levels.length > 0 && unitForm()}
                {units.length > 0 && seatForm()}
              </details>
            )}
          </div>
          {(unit || seat) && (
            <aside
              className="formal-drawer"
              aria-labelledby="formal-drawer-heading"
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  open(mode);
                  requestAnimationFrame(() => focus.current?.focus());
                }
              }}
            >
              <div className="formal-block">
                <button
                  onClick={() => {
                    open(mode);
                    requestAnimationFrame(() => focus.current?.focus());
                  }}
                >
                  Fechar detalhe
                </button>
                <h2 id="formal-drawer-heading" tabIndex={-1}>
                  {unit?.name ?? seat?.label}
                </h2>
                {unit && (
                  <>
                    <p>
                      {levels.find((l) => l.id === unit.levelId)?.name}{" "}
                      {unit.parentId && " · " + name(unit.parentId)}
                    </p>
                    <div className="formal-cards">
                      {unitSeats(unit.id).map(positionButton)}
                    </div>
                    {(goals.data?.items ?? [])
                      .filter((g) => g.formalUnitId === unit.id)
                      .map((g) => (
                        <button
                          key={g.id}
                          onClick={() => c.navigate("/goals/" + g.id)}
                        >
                          {g.title} · {format(g.progress.display)}
                        </button>
                      ))}
                  </>
                )}
                {seat && (
                  <>
                    <button onClick={() => open(mode, seat.unitId)}>
                      {name(seat.unitId)}
                    </button>
                    <p>
                      {seat.memberName ?? "Vaga"}
                      {seat.head ? " · Titular" : ""}
                    </p>
                    {manager && (
                      <button onClick={() => open(mode, manager.id)}>
                        Reporta para{" "}
                        {manager.memberName ?? manager.label + " · vaga"}
                      </button>
                    )}
                    {seat.profileId && (
                      <button
                        onClick={() => c.navigate("/cargos/" + seat.profileId)}
                      >
                        Ficha · {seat.profileTitle}
                      </button>
                    )}
                    {capabilities.manage &&
                      !seat.memberId &&
                      positions.some((p) => p.memberId) && (
                        <details>
                          <summary>
                            Transferir ocupante de outra posição
                          </summary>
                          <Form
                            key={seat.id}
                            label="Transferir ocupação"
                            busy={busy}
                            onSubmit={(data) =>
                              void save(
                                "/organogram/positions/" +
                                  seat.id +
                                  "/transfer",
                                { source: str(data, "source") },
                                { version: currentRevision },
                              )
                            }
                          >
                            <Select
                              label="Posição de origem"
                              name="source"
                              required
                              options={[
                                ["", "Selecione"],
                                ...positions
                                  .filter((p) => p.memberId && p.id !== seat.id)
                                  .map((p): [string, string] => [
                                    p.id,
                                    (p.memberName ?? "") + " · " + p.label,
                                  ]),
                              ]}
                            />
                          </Form>
                        </details>
                      )}
                    {capabilities.manage && (
                      <Form
                        key={seat.id + seat.memberId}
                        label="Salvar ocupação"
                        busy={busy}
                        onSubmit={(data) =>
                          void save(
                            "/organogram/positions/" + seat.id + "/occupancy",
                            { memberId: nil(data, "memberId") },
                            { version: currentRevision },
                          )
                        }
                      >
                        <Select
                          label="Pessoa ocupante"
                          name="memberId"
                          options={memberOptions}
                          initial={seat.memberId ?? ""}
                        />
                      </Form>
                    )}
                  </>
                )}
                {capabilities.manage && (
                  <button onClick={() => setEditing(!editing)}>
                    {editing
                      ? "Fechar edição"
                      : "Editar " + (unit ? "unidade" : "posição")}
                  </button>
                )}
                {editing && (unit ? unitForm(unit) : seatForm(seat))}
              </div>
            </aside>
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
