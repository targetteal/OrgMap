import * as Y from "yjs";
import { normalize as norm } from "./searchText";
import {
  childMap,
  collectionLimits,
  collectionStore,
  collectionTextSize,
  fitsCollectionText,
  isStatus,
  parseCollection,
  rankOrder,
  readCollection,
  statusChoices,
  statusValue,
  setRecordStatus,
  type CollectionData,
  type Field,
  type Row,
  type Status,
} from "./CollectionData";
import { validPropertyCell } from "../../../../packages/contracts/collection-property";
import { validPeriod } from "../../../../packages/contracts/collection-period";

export type PasteUndo = ((
  liveCollections?: ReadonlyMap<string, CollectionData>,
) => boolean) & {
  dispose: () => void;
};
export type PastePlan = Readonly<{
  preview: readonly {
    label: string;
    before: string;
    after: string;
    row: number;
    destination: string;
    isNew: boolean;
  }[];
  created: number;
}>;
type Change = {
  id: string;
  key: string;
  before: string | undefined;
  after: string | undefined;
};
type Internal = {
  schema: string;
  changes: Change[];
  additions: Row[];
  targets: { id: string; name: string; position: number; isNew: boolean }[];
  append: boolean;
  relations: {
    collectionId?: string;
    targetId: string;
    name: string;
    query?: string;
  }[];
};
const plans = new WeakMap<PastePlan, Internal>();
const maxPasteCharacters = 128 * 1024;
function fail(message: string): never {
  throw new Error(message);
}

function stable(value: unknown): string {
  return JSON.stringify(value, (_, item) =>
    item && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(
          Object.keys(item)
            .sort()
            .map((key) => [key, item[key]]),
        )
      : item,
  );
}
const schema = (data: CollectionData) =>
  stable({
    fields: [...data.fields].sort(rankOrder),
    options: data.statusOptions ?? [],
  });
export function parseDelimited(text: string, delimiter = "\t") {
  if (!text || text.length > maxPasteCharacters)
    fail(
      `Cole uma tabela de até ${maxPasteCharacters.toLocaleString("pt-BR")} caracteres.`,
    );
  const rows: string[][] = [];
  let row: string[] = [],
    cell = "",
    quoted = false,
    closed = false;
  const push = () => {
    row.push(cell);
    cell = "";
    closed = false;
    if (row.length > collectionLimits.fields + 3)
      fail("A tabela colada tem colunas demais.");
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          quoted = false;
          closed = true;
        }
      } else cell += ch;
      continue;
    }
    if (ch === '"' && !cell && !closed) {
      quoted = true;
      continue;
    }
    if (ch === delimiter) {
      push();
      continue;
    }
    if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      push();
      rows.push(row);
      row = [];
      if (rows.length > collectionLimits.rows)
        fail(
          `A colagem ultrapassa o limite de ${collectionLimits.rows} linhas.`,
        );
      continue;
    }
    if (closed) fail("Há uma célula entre aspas malformada na tabela colada.");
    cell += ch;
  }
  if (quoted) fail("Feche as aspas da célula antes de colar.");
  if (cell || row.length || closed || !/[\r\n]$/.test(text)) {
    push();
    rows.push(row);
  }
  if (!rows.length || rows.length > collectionLimits.rows)
    fail(`A colagem deve conter de 1 a ${collectionLimits.rows} linhas.`);
  if (rows.some((item) => item.length !== rows[0].length))
    fail("Todas as linhas coladas precisam ter o mesmo número de colunas.");
  return rows;
}
function period(value: string) {
  if (!value.trim()) return "";
  const date = "(?:\\d{4}-\\d{2}-\\d{2}|\\d{2}/\\d{2}/\\d{4})";
  const match = value
    .trim()
    .match(
      new RegExp(
        "^(" + date + ")(?:\\s*(?:/|a|até|–|—|-)\\s*(" + date + "))?$",
        "i",
      ),
    );
  const iso = (s: string) =>
    s.includes("/")
      ? s.slice(6) + "-" + s.slice(3, 5) + "-" + s.slice(0, 2)
      : s;
  const result = match
    ? iso(match[1]) + (match[2] ? "/" + iso(match[2]) : "")
    : "invalid";
  if (!validPeriod(result))
    fail(
      "Use uma data válida em dd/mm/aaaa ou ISO. O fim deve ser igual ou posterior ao início.",
    );
  return result;
}
function uniqueRowsByName(rows: Row[]) {
  const byName = new Map<string, Row | null>();
  for (const row of rows) {
    const key = norm(row.name);
    byName.set(key, byName.has(key) ? null : row);
  }
  return byName;
}

function indexRows(rows: Row[]) {
  return {
    byId: new Map(rows.map((row) => [row.id, row])),
    byName: uniqueRowsByName(rows),
  };
}

function cellValue(
  field: Field | undefined,
  value: string,
  relation?: ReturnType<typeof indexRows>,
  members?: ReadonlyMap<string, string>,
) {
  if (value.length > collectionLimits.value)
    fail(`Cada célula pode ter até ${collectionLimits.value} caracteres.`);
  if (!field?.spec) return value;
  let result = value.trim();
  switch (field.spec.kind) {
    case "files":
    case "button":
    case "sequence":
    case "createdAt":
    case "createdBy":
    case "editedAt":
    case "editedBy":
      if (result)
        fail("A coluna “" + field.label + "” não aceita valores colados.");
      return undefined;
    case "duration":
    case "formula":
    case "rollup":
    case "lookup":
      if (result)
        fail(
          "A coluna “" +
            field.label +
            "” é calculada e não pode receber colagem.",
        );
      return undefined;
    case "select":
    case "multiSelect": {
      if (!result) break;
      const { options, kind } = field.spec;
      const parse = (raw: string) => {
        const matches = options.flatMap((option, i) =>
          norm(option) === norm(raw.trim()) &&
          !field.presentation?.hidden?.includes(i)
            ? [i]
            : [],
        );
        if (matches.length === 1) return matches[0];
        if (
          !matches.length &&
          /^(0|[1-9]\d*)$/.test(raw) &&
          options[+raw] !== undefined &&
          !field.presentation?.hidden?.includes(+raw)
        )
          return +raw;
        return -1;
      };
      const direct = parse(result);
      const indices =
        direct >= 0
          ? [direct]
          : kind === "multiSelect"
            ? result.split(/\s*[;,]\s*/).map(parse)
            : [-1];
      if (indices.includes(-1))
        fail("Confira as opções da coluna “" + field.label + "”.");
      result = indices.join(",");
      break;
    }
    case "person":
      if (result && members)
        result = result
          .split(/\s*[,;]\s*/)
          .map((value) => {
            if (members.has(value)) return value;
            const matches = [...members.entries()].filter(
              ([, name]) => norm(name) === norm(value),
            );
            if (matches.length !== 1)
              fail("Confira a pessoa na coluna “" + field.label + "”.");
            return matches[0][0];
          })
          .join(",");
      if (field.presentation?.single && result.includes(","))
        fail("Escolha uma única pessoa para “" + field.label + "”.");
      break;
    case "number":
      if (/^-?(?:\d{1,3}(?:\.\d{3})*|\d+),\d+$/.test(result))
        result = result.replace(/\./g, "").replace(",", ".");
      break;
    case "checkbox": {
      const key = norm(result);
      if (["sim", "true", "1", "x"].includes(key)) result = "true";
      else if (["não", "nao", "false", "0"].includes(key)) result = "false";
      break;
    }
    case "relation":
      if (result) {
        if (!relation)
          fail("A coleção de destino da relação está indisponível.");
        const parts =
          field.spec.multiple && !relation.byName.has(norm(result))
            ? result.split(/\s*;\s*/)
            : [result];
        result = parts
          .map((value) => {
            const found =
              relation.byId.get(value) ?? relation.byName.get(norm(value));
            if (!found)
              fail(
                "A relação “" +
                  value +
                  "” não identifica um único item da coleção.",
              );
            return found.id;
          })
          .join(",");
      }
      break;
  }
  if (!validPropertyCell(field.spec, result))
    fail("Valor inválido na coluna “" + field.label + "”.");
  return result;
}
function display(
  key: string,
  value?: string,
  field?: Field,
  choices = statusChoices(),
  members?: ReadonlyMap<string, string>,
) {
  if (!value) return "";
  if (key === "status" || field?.spec?.kind === "status")
    return choices.find((status) => status.id === value)?.label ?? "";
  if (key === "period")
    return value
      .split("/")
      .map((date) => date.split("-").reverse().join("/"))
      .join(" a ");
  if (field?.spec?.kind === "select" || field?.spec?.kind === "multiSelect") {
    const { options } = field.spec;
    return value
      .split(",")
      .map((i) => options[+i])
      .join(", ");
  }
  if (field?.spec?.kind === "person" && members)
    return value
      .split(",")
      .map((v) => members.get(v) ?? "Pessoa indisponível")
      .join(", ");
  if (field?.spec?.kind === "checkbox") return value === "true" ? "Sim" : "Não";
  if (field?.spec?.kind === "number") return value.replace(".", ",");
  return value;
}

export function planPaste(
  data: CollectionData,
  visible: Row[],
  startRowId: string,
  startColumn: number,
  text: string,
  defaultStatus: Status,
  collections?: ReadonlyMap<string, CollectionData>,
  projection?: readonly string[],
  members?: ReadonlyMap<string, string>,
): PastePlan {
  if (!parseCollection(data) || !isStatus(defaultStatus))
    fail(
      "A coleção ou o estado padrão é inválido. Atualize a página antes de colar.",
    );
  const fields = [...data.fields].sort(rankOrder);
  const allColumns = ["name", "status", "period", ...fields.map((f) => f.id)];
  const columns = projection ?? allColumns;
  if (
    columns[0] !== "name" ||
    new Set(columns).size !== columns.length ||
    columns.some((key) => !allColumns.includes(key))
  )
    fail("As colunas visíveis mudaram. Confira a tabela.");
  const choices = statusChoices(data.statusOptions);
  const option = (input: string) =>
    choices.find(
      (status) => status.id === input || norm(status.label) === norm(input),
    );
  if (
    !Number.isInteger(startColumn) ||
    startColumn < 0 ||
    startColumn >= columns.length
  )
    fail("Escolha uma célula válida para iniciar a colagem.");
  const byId = new Map(data.rows.map((row) => [row.id, row]));
  if (
    new Set(visible.map((row) => row.id)).size !== visible.length ||
    visible.some(
      (row) =>
        byId.get(row.id) !== row && stable(byId.get(row.id)) !== stable(row),
    )
  )
    fail("As linhas visíveis mudaram. Atualize a tabela antes de colar.");
  const append = !visible.length && startRowId === "";
  const start = append ? 0 : visible.findIndex((row) => row.id === startRowId);
  if (start < 0) fail("O item inicial não está visível na tabela.");
  const matrix = parseDelimited(text);
  if (startColumn + matrix[0].length > columns.length)
    fail("A colagem ultrapassa a última coluna da coleção.");
  const created = Math.max(0, start + matrix.length - visible.length);
  if (data.rows.length + created > collectionLimits.rows)
    fail(
      `A coleção aceita até ${collectionLimits.rows} itens. Não há espaço para todas as novas linhas.`,
    );
  const maxRank = Math.max(-1, ...data.rows.map((row) => row.rank));
  if (!Number.isSafeInteger(maxRank + created))
    fail(
      "Não foi possível ordenar as novas linhas. Reordene a coleção antes de colar.",
    );
  const additions: Row[] = Array.from({ length: created }, (_, index) => ({
    id: crypto.randomUUID(),
    name: "",
    status: defaultStatus,
    rank: maxRank + index + 1,
    cells: {},
  }));
  const targets = matrix.map(
    (_, index) =>
      visible[start + index] ?? additions[start + index - visible.length],
  );
  // Resolve relations against the final names, including rows created in this same paste.
  const names = new Map(
    targets.map((row, index) => [
      row.id,
      startColumn === 0 ? matrix[index][0] : row.name,
    ]),
  );
  const related = [...data.rows, ...additions].map((row) => ({
    ...row,
    name: names.get(row.id) ?? row.name,
  }));
  const localIndex = indexRows(related);
  const externalIndexes = new Map<string, ReturnType<typeof indexRows>>();
  for (const { spec } of fields) {
    if (
      spec?.kind !== "relation" ||
      !spec.collectionId ||
      externalIndexes.has(spec.collectionId)
    )
      continue;
    const target = collections?.get(spec.collectionId);
    if (target) externalIndexes.set(spec.collectionId, indexRows(target.rows));
  }
  const relationLabel = (
    value: string | undefined,
    source?: Map<string, Row>,
  ) => {
    if (!value) return "";
    return value
      .split(",")
      .map((id) => {
        const item = source?.get(id);
        return item ? item.name || "Item sem nome" : "Item indisponível";
      })
      .join("; ");
  };
  const relations: Internal["relations"] = [];
  const changes: Change[] = [];
  const preview: PastePlan["preview"][number][] = [];
  matrix.forEach((cells, index) =>
    cells.forEach((input, offset) => {
      const row = targets[index],
        column = allColumns.indexOf(columns[startColumn + offset]),
        field = fields[column - 3];
      const key =
        column === 0
          ? "name"
          : column === 1
            ? "status"
            : column === 2
              ? "period"
              : field.id;
      const label =
        column === 0
          ? "Nome"
          : column === 1
            ? "Status"
            : column === 2
              ? "Período"
              : field.label;
      let value: string | undefined;
      const externalId =
        field?.spec?.kind === "relation" ? field.spec.collectionId : undefined;
      const relationIndex = externalId
        ? externalIndexes.get(externalId)
        : localIndex;
      if (column === 0 && row.pageId)
        fail(
          "O título de uma página vinculada só pode ser alterado na origem.",
        );
      if (column === 1) {
        value = input.trim() ? option(input.trim())?.id : defaultStatus;
        if (!value) fail("Status inválido. Escolha um dos status da base.");
      } else if (column === 2) {
        try {
          value = period(input);
        } catch (error) {
          fail(
            "Linha " + (index + 1) + " de dados · " + (error as Error).message,
          );
        }
      } else if (field?.spec?.kind === "status") {
        value = input.trim() ? option(input.trim())?.id : "";
        if (value === undefined)
          fail("Status inválido na coluna “" + field.label + "”.");
      } else value = cellValue(field, input, relationIndex, members);
      if (value === undefined) return;
      const isNew = !byId.has(row.id);
      const before = isNew
        ? undefined
        : key === "name"
          ? row.name
          : key === "status"
            ? statusValue(row, data.statusOptions)
            : key === "period"
              ? row.period
              : row.cells[key];
      const after =
        value === "" && key !== "name" && key !== "status" ? undefined : value;
      if ((before ?? "") !== (after ?? "")) {
        preview.push({
          label,
          before:
            field?.spec?.kind === "relation"
              ? relationLabel(before, externalId ? relationIndex?.byId : byId)
              : display(key, before, field, choices, members),
          after:
            field?.spec?.kind === "relation"
              ? relationLabel(after, relationIndex?.byId)
              : display(key, after, field, choices, members),
          row: start + index + 1,
          destination: isNew ? localIndex.byId.get(row.id)!.name : row.name,
          isNew,
        });
        if (field?.spec?.kind === "relation" && after && relationIndex)
          after.split(",").forEach((targetId, i) => {
            const query = after.includes(",")
              ? input.trim().split(/\s*;\s*/)[i]
              : input.trim();
            relations.push({
              collectionId: externalId,
              targetId,
              name: relationIndex.byId.get(targetId)!.name,
              ...(!relationIndex.byId.has(query) ? { query: norm(query) } : {}),
            });
          });
      }
      if (isNew) {
        if (key === "name") row.name = value;
        else if (key === "status") {
          const choice = choices.find((choice) => choice.id === value)!;
          row.status = choice.phase;
          if (choice.id !== choice.phase) row.stage = choice.id;
        } else if (key === "period") {
          if (after) row.period = after;
        } else if (after !== undefined) row.cells[key] = after;
      } else if ((before ?? "") !== (after ?? ""))
        changes.push({ id: row.id, key, before, after });
    }),
  );
  const plan = Object.freeze({
    preview: Object.freeze(preview.map((item) => Object.freeze(item))),
    created,
  });
  plans.set(plan, {
    schema: schema(data),
    changes,
    additions,
    relations,
    targets: targets.map(({ id, name }, index) => ({
      id,
      name,
      position: start + index,
      isNew: !byId.has(id),
    })),
    append,
  });
  return plan;
}
function currentData(collection: Y.Map<unknown>) {
  try {
    const data = readCollection(collection);
    if (data) return data;
  } catch {
    /* malformed remote state */
  }
  return fail("A coleção mudou ou está inválida. Gere uma nova prévia.");
}
function attached(map: Y.Map<unknown>) {
  return (
    !!map.doc &&
    (map.parent instanceof Y.Map
      ? [...map.parent.values()].includes(map)
      : [...map.doc.share.values()].some((value) => value === (map as unknown)))
  );
}
function projected(
  data: CollectionData,
  changes: Change[],
  additions: Row[],
  undo = false,
) {
  const rows = new Map(
    data.rows.map((row) => [row.id, { ...row, cells: { ...row.cells } }]),
  );
  const choices = statusChoices(data.statusOptions);
  for (const change of changes) {
    const copy = rows.get(change.id)!;
    const value = undo ? change.before : change.after;
    if (change.key === "name") copy.name = value!;
    else if (change.key === "status") {
      const choice = choices.find((choice) => choice.id === value);
      if (!choice) fail("Um status foi removido. Gere uma nova prévia.");
      copy.status = choice.phase;
      if (choice.id === choice.phase) delete copy.stage;
      else copy.stage = choice.id;
    } else if (change.key === "period") {
      if (value === undefined) delete copy.period;
      else copy.period = value;
    } else if (value === undefined) delete copy.cells[change.key];
    else copy.cells[change.key] = value;
  }
  for (const row of additions) {
    if (undo) rows.delete(row.id);
    else rows.set(row.id, row);
  }
  return { ...data, rows: Array.from(rows.values()) };
}
export function applyPaste(
  collection: Y.Map<unknown>,
  plan: PastePlan,
  visible?: readonly Row[],
  collections?: ReadonlyMap<string, CollectionData>,
): PasteUndo {
  const internal = plans.get(plan);
  if (!internal) fail("Plano de colagem inválido. Gere uma nova prévia.");
  const { changes, additions, targets } = internal;
  const data = currentData(collection),
    rows = childMap(collection, "rows"),
    fields = childMap(collection, "fields"),
    doc = collection.doc;
  if (
    !doc ||
    !rows ||
    !fields ||
    !attached(collection) ||
    schema(data) !== internal.schema
  )
    fail(
      "As colunas ou a identidade da coleção mudaram. Gere uma nova prévia.",
    );
  if (rows.size + additions.length > collectionLimits.rows)
    fail(
      "Não há espaço para as novas linhas. Os itens na lixeira também contam para o limite da coleção.",
    );
  for (const { id, name, position, isNew } of targets) {
    const item = rows.get(id);
    if (
      isNew
        ? rows.has(id)
        : !(item instanceof Y.Map) ||
          item.has("trashed") ||
          item.get("name") !== name
    )
      fail(
        "Um item de destino mudou de nome ou foi removido. Gere uma nova prévia.",
      );
    if (
      !internal.append &&
      visible &&
      visible[position]?.id !== (isNew ? undefined : id)
    )
      fail(
        "A ordem ou o filtro mudou as linhas de destino. Gere uma nova prévia.",
      );
  }
  const targetMaps = new Map(
    changes.map((change) => [change.id, rows.get(change.id)!]),
  );
  const options = statusChoices(data.statusOptions);
  function currentValue(change: Change) {
    const row = targetMaps.get(change.id)!;
    if (change.key !== "status") return row.get(change.key);
    return statusValue(
      {
        status: row.get("status") as Status,
        stage: row.get("stage") as string | undefined,
      },
      data.statusOptions,
    );
  }
  function saveChange(change: Change, value: string | undefined) {
    const row = targetMaps.get(change.id)!;
    if (change.key === "status")
      setRecordStatus(
        row,
        options.find((option) => option.id === value)!,
      );
    else if (value === undefined) row.delete(change.key);
    else row.set(change.key, value);
  }
  if (changes.some((change) => currentValue(change) !== change.before))
    fail("Uma célula foi alterada por outra pessoa. Gere uma nova prévia.");
  const next = projected(data, changes, additions);
  const store = collectionStore(doc);
  const localId = [...store].find(
    ([, candidate]) => candidate === collection,
  )?.[0];
  const localIndex = indexRows(next.rows);
  const externalIndexes = new Map<string, ReturnType<typeof indexRows>>();
  for (const relation of internal.relations) {
    const scope = relation.collectionId;
    if (scope && !externalIndexes.has(scope)) {
      const live = collections?.has(scope) ? store.get(scope) : undefined;
      const target = live ? readCollection(live) : null;
      if (!target)
        fail(
          "A coleção de destino da relação mudou ou foi removida. Gere uma nova prévia.",
        );
      externalIndexes.set(
        scope,
        scope === localId ? localIndex : indexRows(target.rows),
      );
    }
    const index = scope ? externalIndexes.get(scope)! : localIndex;
    const target = index.byId.get(relation.targetId);
    if (
      !target ||
      target.name !== relation.name ||
      (relation.query !== undefined &&
        index.byName.get(relation.query)?.id !== target.id)
    )
      fail(
        "O nome de um item relacionado mudou ou ficou ambíguo. Gere uma nova prévia.",
      );
  }
  if (!parseCollection(next))
    fail("A coleção atingiu um limite ou algum valor deixou de ser válido.");
  if (
    !fitsCollectionText(
      doc,
      collectionTextSize(next) - collectionTextSize(data),
    )
  )
    fail("A página atingiu o limite de texto das coleções.");
  const created = new Map<string, Y.Map<unknown>>();
  doc.transact(() => {
    for (const change of changes) saveChange(change, change.after);
    for (const row of additions) {
      const item = new Y.Map<unknown>([
        ["name", row.name],
        ["status", row.status],
        ...(row.stage ? [["stage", row.stage] as [string, string]] : []),
        ["rank", row.rank],
        ...(row.period ? [["period", row.period] as [string, string]] : []),
        ...Object.entries(row.cells),
      ]);
      rows.set(row.id, item);
      created.set(row.id, item);
    }
  }, "collection-paste");
  let invalid = false,
    used = false;
  const watched = new Map<Y.Map<unknown>, Set<string>>();
  for (const { id, key } of changes) {
    const row = targetMaps.get(id)!;
    const keys = watched.get(row) ?? new Set<string>();
    keys.add(key);
    if (key === "status") keys.add("stage");
    watched.set(row, keys);
  }
  const createdMaps = new Set(created.values());
  let disposed = false;
  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    rows.unobserveDeep(onRowsChange);
  };
  function onRowsChange(events: Y.YEvent<Y.AbstractType<unknown>>[]) {
    if (
      events.some((event) => {
        if (!(event instanceof Y.YMapEvent)) return false;
        if (event.target === rows)
          return [...event.keysChanged].some(
            (id) => created.has(id) || targetMaps.has(id),
          );
        const keys = watched.get(event.target);
        return (
          createdMaps.has(event.target) ||
          (keys &&
            (event.keysChanged.has("trashed") ||
              [...event.keysChanged].some((key) => keys.has(key))))
        );
      })
    ) {
      invalid = true;
      cleanup();
    }
  }
  rows.observeDeep(onRowsChange);
  const undo = (liveCollections = collections) => {
    if (used || invalid) return false;
    try {
      const now = currentData(collection);
      if (
        !attached(collection) ||
        childMap(collection, "rows") !== rows ||
        childMap(collection, "fields") !== fields ||
        schema(now) !== internal.schema ||
        changes.some(
          (change) =>
            rows.get(change.id) !== targetMaps.get(change.id) ||
            currentValue(change) !== change.after,
        ) ||
        [...created].some(([id, row]) => rows.get(id) !== row)
      ) {
        invalid = true;
        cleanup();
        return false;
      }
      const undone = projected(now, changes, additions, true);
      const textDelta = collectionTextSize(undone) - collectionTextSize(now);
      const localRows = new Set(undone.rows.map(({ id }) => id));
      const restoreFields = new Map(
        undone.fields.map(({ id, spec }) => [id, spec]),
      );
      const externalRows = new Map<string, Set<string>>();
      const missingRestoredTarget = changes.some(({ key, before }) => {
        const spec = restoreFields.get(key);
        if (spec?.kind !== "relation" || !before) return false;
        const scope = spec.collectionId;
        if (!scope || scope === localId)
          return before.split(",").some((id) => !localRows.has(id));
        if (!externalRows.has(scope)) {
          const candidate = liveCollections?.has(scope)
            ? readCollection(store.get(scope))
            : null;
          externalRows.set(scope, new Set(candidate?.rows.map(({ id }) => id)));
        }
        return before
          .split(",")
          .some((id) => !externalRows.get(scope)!.has(id));
      });
      function linksToCreated(data: CollectionData, local: boolean) {
        const relationFields = data.fields.filter(
          ({ spec }) =>
            spec?.kind === "relation" &&
            (spec.collectionId === undefined
              ? local
              : spec.collectionId === localId),
        );
        return data.rows.some((row) =>
          relationFields.some(({ id }) =>
            row.cells[id]?.split(",").some((key) => created.has(key)),
          ),
        );
      }
      if (
        !parseCollection(undone) ||
        missingRestoredTarget ||
        (textDelta > 0 && !fitsCollectionText(doc, textDelta)) ||
        (created.size > 0 &&
          (linksToCreated(undone, true) ||
            [...store.values()].some(
              (other) =>
                other !== collection &&
                linksToCreated(currentData(other), false),
            )))
      ) {
        invalid = true;
        cleanup();
        return false;
      }
      cleanup();
      used = true;
      doc.transact(() => {
        for (const change of changes) saveChange(change, change.before);
        for (const id of created.keys()) rows.delete(id);
      }, "collection-paste-undo");
      return true;
    } catch {
      invalid = true;
      cleanup();
      return false;
    }
  };
  return Object.assign(undo, {
    dispose: () => {
      used = true;
      cleanup();
    },
  });
}
