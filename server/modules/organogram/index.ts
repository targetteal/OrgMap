import {
  projectScenario,
  scenarioInput,
  scenarioSummary,
  type StructureFrame,
  type ScenarioState,
  type StoredScenario,
  type ScheduleEvent,
} from "./scenarios.js";
import { decodeWorkbookRows } from "../platform/xlsx.js";
import { z } from "zod";
import type { FastifyRequest } from "fastify";
import { Failure, fail, id, uuid, version, camel, event } from "../../src/core.js";
import type { ResourceAccessPort } from "../platform/ports.js";
import type { Ctx, ModuleRuntime, OrgMapModule } from "../../src/runtime.js";

const name = z.string().trim().min(1).max(180);
const ref = z.uuid();
const nullable = ref.nullable().default(null);
const levelInput = z.strictObject({
  name,
  depth: z.number().int().min(0).max(15),
});
const unitInput = z.strictObject({
  name,
  levelId: ref,
  parentId: nullable,
  abbreviation: z.string().trim().max(24).default(""),
  staff: z.boolean().default(false),
});
const positionInput = z.strictObject({
  label: name,
  unitId: ref,
  profileId: ref.nullable().optional(),
  reportsTo: nullable,
  head: z.boolean().default(false),
});
const effectiveAt = z.iso.datetime({ offset: true }).optional();
const occupationInput = z.strictObject({ memberId: nullable, effectiveAt });
const captureInput = z.strictObject({ label: name });
const rowInput = z.strictObject({
  level: name,
  unit: name,
  parent: z.string().trim().max(180).default(""),
  position: name,
  positionKey: name,
  reportsTo: z.string().trim().max(180).optional(),
  memberId: ref.nullable().optional(),
  profileId: ref.nullable().optional(),
  existingPositionId: ref.optional(),
  sourcePage: z.number().int().min(1).max(10000).optional(),
});
const rowsInput = z.array(rowInput).min(1).max(750);
const evidenceInput = z
  .strictObject({
    name,
    format: z.enum(["PDF", "PPTX"]),
    pages: z
      .array(
        z.strictObject({
          number: z.number().int().min(1).max(10000),
          lines: z.array(z.string().max(1000)).max(100),
        }),
      )
      .min(1)
      .max(80),
  })
  .refine(
    (source) =>
      source.pages.reduce(
        (n, page) => n + page.lines.reduce((sum, line) => sum + line.length, 0),
        0,
      ) <= 120000,
  );
const importInput = z.union([
  z.strictObject({ sourceName: name, rows: rowsInput }),
  z.strictObject({
    sourceName: name,
    rows: rowsInput.min(0),
    evidence: evidenceInput,
  }),
  z.strictObject({
    sourceName: name,
    workbookBase64: z
      .string()
      .max(900_000)
      .regex(/^[a-zA-Z0-9+/]+={0,2}$/),
    evidence: evidenceInput.optional(),
  }),
]);
function workbookSource(value: string) {
  const [header, ...rows] = decodeWorkbookRows(Buffer.from(value, "base64"));
  const headers = (header ?? []).map((cell) => cell.toLocaleLowerCase("pt-BR"));
  if (
    ["nivel", "unidade", "posicao", "chave"].some(
      (key) => !headers.includes(key),
    )
  )
    fail(422, "INVALID_XLSX");
  return input(
    rowsInput,
    rows.map((cells) => {
      const get = (key: string) => cells[headers.indexOf(key)] ?? "";
      return {
        level: get("nivel"),
        unit: get("unidade"),
        parent: get("unidade_pai"),
        position: get("posicao"),
        positionKey: get("chave"),
        ...(headers.includes("reporte") ? { reportsTo: get("reporte") } : {}),
        ...(headers.includes("membro_id")
          ? { memberId: get("membro_id") || null }
          : {}),
        ...(headers.includes("cargo_id")
          ? { profileId: get("cargo_id") || null }
          : {}),
      };
    }),
  );
}
type Unit = z.output<typeof unitInput> & { id: string };
type Seat = z.output<typeof positionInput> & {
  id: string;
  profileId: string | null;
};
type SourceRow = z.output<typeof rowInput>;
type Grant = (
  ctx: Ctx,
  action: string,
  resourceId?: string,
) => Promise<boolean>;
export type FormalPositionReader = (
  ctx: Ctx,
  profileId: string,
) => Promise<{
  positions: number;
  occupied: number;
  members: string[];
  seats: { id: string; label: string; memberId: string | null }[];
} | null>;
export type FormalUnitReader = (
  ctx: Ctx,
  id: string,
) => Promise<{ id: string; name: string } | null>;
type Options = {
  review: {
    create(ctx: Ctx, r: FastifyRequest, input: {
      id: string; title: string; body: string; movedUnits: string[];
      expected: {id: string; version: number; members: string[]}[];
    }): Promise<{ id: string }>;
    state(ctx: Ctx, id: string, scenarioId: string): Promise<ScenarioState | null>;
    apply(ctx: Ctx, r: FastifyRequest, id: string, scenarioId: string): Promise<void>;
  };
  assertDirectTransferAllowed: (ctx: Ctx, unitId: string) => Promise<void>;
  assertAreaTransferAllowed: (ctx: Ctx, parents: (string | null)[]) => Promise<void>;
  can: Grant;
  readProfile: (
    ctx: Ctx,
    id: string,
  ) => Promise<{ id: string; title: string; archived?: boolean } | null>;
  governance: {
    create(
      ctx: Ctx,
      r: FastifyRequest,
      input: { circleId: string; title: string; body: string },
    ): Promise<{ id: string }>;
    state(
      ctx: Ctx,
      r: FastifyRequest,
      id: string,
    ): Promise<ScenarioState | null>;
  };
  readLive: (ctx: Ctx) => Promise<
    {
      memberId: string;
      roleId: string;
      role: string;
      circleId: string;
      circle: string;
    }[]
  >;
};
function input<S extends z.ZodType>(schema: S, data: unknown): z.output<S> {
  const result = schema.safeParse(data);
  if (!result.success) return fail(400, "INVALID_REQUEST");
  return result.data;
}
function regular(ctx: Ctx) {
  if (ctx.member.member_type === "GUEST") fail(404, "RESOURCE_NOT_FOUND");
}
function entityId(r: FastifyRequest) {
  return id((r.params as { itemId: string }).itemId);
}
async function values(ctx: Ctx, sql: string, args: unknown[] = []) {
  return (await ctx.c.query(sql, [ctx.org.id, ...args])).rows.map(camel);
}
async function changeOccupation(
  ctx: Ctx,
  positionId: string,
  memberId: string | null,
  date?: string,
) {
  const now = (
    await ctx.c.query<{ now: Date }>("SELECT transaction_timestamp() AS now")
  ).rows[0].now.toISOString();
  const at = date ? new Date(date).toISOString() : now;
  if (Date.parse(at) < Date.parse(now) - 60_000)
    fail(422, "OCCUPANCY_DATE_PASSED");
  const [last] = await values(
    ctx,
    `SELECT member_id, starts_at, ends_at FROM organogram_occupancies
     WHERE organization_id=$1 AND position_id=$2 ORDER BY starts_at DESC LIMIT 1`,
    [positionId],
  );
  if (last && (last.startsAt > at || (last.endsAt && last.endsAt > at)))
    fail(409, "OCCUPANCY_SCHEDULE_CONFLICT");
  const before = last && !last.endsAt ? (last.memberId as string) : null;
  if (before === memberId) return { before, after: memberId, effectiveAt: at };
  if (before)
    await ctx.c.query(
      "UPDATE organogram_occupancies SET ends_at=$3 WHERE organization_id=$1 AND position_id=$2 AND ends_at IS NULL",
      [ctx.org.id, positionId, at],
    );
  if (memberId)
    await ctx.c.query(
      "INSERT INTO organogram_occupancies(organization_id,id,position_id,member_id,starts_at) VALUES($1,$2,$3,$4,$5)",
      [ctx.org.id, uuid(), positionId, memberId, at],
    );
  return { before, after: memberId, effectiveAt: at };
}
export async function lockMap(ctx: Ctx) {
  await ctx.c.query("SELECT pg_advisory_xact_lock(hashtext($1),hashtext($2))", [
    "organogram-map",
    ctx.org.id,
  ]);
}
async function revision(ctx: Ctx) {
  return String(
    (
      await ctx.c.query(
        "SELECT coalesce(max(revision),0) AS revision FROM organogram_journal WHERE organization_id=$1",
        [ctx.org.id],
      )
    ).rows[0].revision,
  );
}
function chain<T extends { id: string }>(
  nodes: T[],
  node: T,
  parent: (value: T) => string | null,
) {
  const index = new Map(nodes.map((value) => [value.id, value]));
  const seen = new Set([node.id]);
  let cursor = parent(node);
  while (cursor) {
    if (seen.has(cursor)) fail(422, "HIERARCHY_CYCLE");
    seen.add(cursor);
    const next = index.get(cursor);
    if (!next) return fail(404, "RESOURCE_NOT_FOUND");
    cursor = parent(next);
  }
}
export function organogramPorts(core: ModuleRuntime) {
  async function enabled(ctx: Ctx) {
    return (
      ctx.member.member_type !== "GUEST" &&
      (await core.organizationSettings(ctx)).settings.modules.organogram ===
        true
    );
  }
  const unit: FormalUnitReader = async (ctx, id) =>
    !(await enabled(ctx))
      ? null
      : ((
          await ctx.c.query(
            "SELECT id,name FROM organogram_units WHERE organization_id=$1 AND id=$2",
            [ctx.org.id, id],
          )
        ).rows[0] ?? null);
  const positions: FormalPositionReader = async (ctx, profileId) => {
    if (!(await enabled(ctx))) return null;
    const rows = await values(
      ctx,
      `SELECT p.id,p.label,m.id AS member_id FROM organogram_positions p
      LEFT JOIN organogram_occupancies o ON o.organization_id=p.organization_id AND o.position_id=p.id AND o.starts_at<=now() AND (o.ends_at IS NULL OR o.ends_at>now())
      LEFT JOIN members m ON m.organization_id=o.organization_id AND m.id=o.member_id AND m.status='ACTIVE' AND m.member_type<>'GUEST'
      WHERE p.organization_id=$1 AND p.profile_id=$2 ORDER BY p.label,p.id`,
      [profileId],
    );
    return {
      positions: rows.length,
      occupied: rows.filter((row) => row.memberId).length,
      seats: rows as { id: string; label: string; memberId: string | null }[],
      members: [
        ...new Set<string>(
          rows.flatMap((row) => (row.memberId ? [row.memberId] : [])),
        ),
      ],
    };
  };
  async function audience(ctx: Ctx, id: string, includeChildren: boolean) {
    const target = await unit(ctx, id);
    if (!target) return null;
    const { rows } = await ctx.c.query<{ id: string }>(
      `WITH RECURSIVE scope(id) AS (
         SELECT $2::uuid
         UNION
         SELECT u.id FROM organogram_units u JOIN scope s ON u.parent_id=s.id
          WHERE u.organization_id=$1 AND $3::boolean
       )
       SELECT DISTINCT m.id
         FROM scope s JOIN organogram_positions p ON p.unit_id=s.id
         JOIN organogram_occupancies o ON o.organization_id=p.organization_id AND o.position_id=p.id
         JOIN members m ON m.organization_id=o.organization_id AND m.id=o.member_id
        WHERE p.organization_id=$1 AND m.status='ACTIVE' AND m.member_type='MEMBER'
          AND o.starts_at<=now() AND (o.ends_at IS NULL OR o.ends_at>now())`,
      [ctx.org.id, id, includeChildren],
    );
    return { name: target.name, members: rows.map(row => row.id) };
  }
  async function destinations(ctx: Ctx, ids?: string[]) {
    if (ids?.length === 0 || !await enabled(ctx)) return [];
    const { rows } = await ctx.c.query<{id:string; name:string; parentId:string|null}>(
      `SELECT id, name, parent_id AS "parentId" FROM organogram_units
        WHERE organization_id=$1 AND ($2::uuid[] IS NULL OR id=ANY($2))
        ORDER BY name,id`,
      [ctx.org.id, ids ?? null],
    );
    return rows;
  }
  return { unit, positions, audience, destinations };
}
function plan(rows: SourceRow[], available: Set<string> = new Set()) {
  const units = new Map<
    string,
    { name: string; level: string; parent: string }
  >();
  const seats = new Map<string, SourceRow>();
  const conflicts: string[] = rows.length
    ? []
    : ["Adicione ao menos uma posição ao lote."];
  const key = (value: string) => value.toLocaleLowerCase("pt-BR");
  for (const [index, row] of rows.entries()) {
    const unit = units.get(key(row.unit));
    if (
      unit &&
      (key(unit.parent) !== key(row.parent) ||
        key(unit.level) !== key(row.level))
    )
      conflicts.push(`Linha ${index + 1}: unidade com vínculos diferentes.`);
    else
      units.set(key(row.unit), {
        name: row.unit,
        level: row.level,
        parent: row.parent,
      });
    if (seats.has(key(row.positionKey)))
      conflicts.push(`Linha ${index + 1}: chave de posição repetida.`);
    seats.set(key(row.positionKey), row);
  }
  function validate<T>(
    items: Map<string, T>,
    parent: (node: T) => string,
    label: string,
    external: Set<string> = new Set(),
  ) {
    for (const [name, item] of items) {
      const seen = new Set([name]);
      let cursor = key(parent(item));
      while (cursor) {
        const next = items.get(cursor);
        if (!next && external.has(cursor)) break;
        if (!next || seen.has(cursor)) {
          conflicts.push(
            `${label} ${name}: ${next ? "ciclo" : "referência ausente"} (${cursor}).`,
          );
          break;
        }
        seen.add(cursor);
        cursor = key(parent(next));
      }
    }
  }
  validate(units, (node) => node.parent, "Unidade");
  validate(seats, (node) => node.reportsTo ?? "", "Posição", available);
  return {
    units: [...units.values()],
    positions: [...seats.values()],
    conflicts: [...new Set(conflicts)],
    positionsCount: seats.size,
  };
}
const reusableFields = ["level", "unit", "parent"] as const;
type Mapping = {
  field: (typeof reusableFields)[number];
  from: string;
  to: string;
};
function reusableMappings(
  original: SourceRow[],
  corrected: SourceRow[],
): Mapping[] {
  const entries = new Map<
    string,
    { field: Mapping["field"]; from: string; targets: Set<string> }
  >();
  for (const row of original) {
    const candidates = corrected.filter(
      (next) => next.positionKey === row.positionKey,
    );
    if (candidates.length !== 1) continue;
    const after = candidates[0];
    for (const field of reusableFields) {
      const from = row[field],
        key = field + "\0" + from;
      if (!from) continue;
      const entry = entries.get(key) ?? { field, from, targets: new Set() };
      entry.targets.add(after[field]);
      entries.set(key, entry);
    }
  }
  return [...entries.values()].flatMap((entry) => {
    const [to] = entry.targets;
    return entry.targets.size === 1 && to && to !== entry.from
      ? [{ field: entry.field, from: entry.from, to }]
      : [];
  });
}

const normalizeImportKey = (value: string) => value.toLocaleLowerCase("pt-BR");
type Bindings = Record<string, string>;

async function sourceBindings(ctx: Ctx, sourceName: string): Promise<Bindings> {
  const [prior] = await values(
    ctx,
    `SELECT plan->'positionBindings' AS bindings FROM organogram_imports
    WHERE organization_id=$1 AND source_name=$2 AND stage='PUBLISHED' AND plan?'positionBindings'
    ORDER BY plan->>'publishedAt' DESC NULLS LAST,id DESC LIMIT 1`,
    [sourceName],
  );
  return prior?.bindings ?? {};
}
async function reviewedImport(
  ctx: Ctx,
  sourceName: string,
  rows: SourceRow[],
  readProfile: Options["readProfile"],
) {
  const inherited = await sourceBindings(ctx, sourceName);
  const draft = plan(rows, new Set(Object.keys(inherited)));
  const claimed = new Set(Object.values(inherited));
  const matchLocally = rows.some((row) => row.existingPositionId);
  const available = new Set<string>(
    matchLocally
      ? (
          await values(
            ctx,
            "SELECT id FROM organogram_positions WHERE organization_id=$1",
          )
        ).map((row) => row.id)
      : [],
  );
  const otherClaims = new Set<string>();
  if (matchLocally) {
    const found = await values(
      ctx,
      `SELECT DISTINCT binding.value AS id FROM organogram_imports
       CROSS JOIN LATERAL jsonb_each_text(plan->'positionBindings') binding
       WHERE organization_id=$1 AND stage='PUBLISHED' AND source_name<>$2`,
      [sourceName],
    );
    for (const row of found) otherClaims.add(row.id);
  }
  const bindings = new Map(Object.entries(inherited));
  for (const row of rows) {
    if (!row.existingPositionId) continue;
    const key = normalizeImportKey(row.positionKey),
      target = row.existingPositionId;
    if (bindings.get(key) === target) continue;
    if (
      bindings.has(key) ||
      !available.has(target) ||
      claimed.has(target) ||
      otherClaims.has(target)
    ) {
      draft.conflicts.push(
        `Posição ${row.positionKey}: o ID escolhido não pode ser vinculado nesta origem.`,
      );
      continue;
    }
    claimed.add(target);
    bindings.set(key, target);
  }
  const touched = rows.filter((row) =>
    bindings.has(normalizeImportKey(row.positionKey)),
  );
  const requestedMembers = [
    ...new Set(rows.flatMap((row) => (row.memberId ? [row.memberId] : []))),
  ];
  const members = new Set(
    requestedMembers.length
      ? (
          await values(
            ctx,
            `SELECT id FROM members WHERE organization_id=$1 AND id=ANY($2::uuid[]) AND status='ACTIVE' AND member_type='MEMBER'`,
            [requestedMembers],
          )
        ).map((row) => row.id)
      : [],
  );
  const profiles = new Set<string>();
  for (const id of new Set(
    rows.flatMap((row) => (row.profileId ? [row.profileId] : [])),
  )) {
    const profile = await readProfile(ctx, id);
    if (profile && !profile.archived) profiles.add(id);
  }
  for (const [index, row] of rows.entries()) {
    if (row.memberId && !members.has(row.memberId))
      draft.conflicts.push(
        `Linha ${index + 1}: pessoa indisponível. Escolha uma pessoa ativa ou deixe a posição vaga.`,
      );
    if (row.profileId && !profiles.has(row.profileId))
      draft.conflicts.push(
        `Linha ${index + 1}: ficha indisponível. Escolha uma ficha ativa ou publique a posição sem cargo.`,
      );
  }
  return {
    ...draft,
    bindings: Object.fromEntries(bindings),
    updates: touched.length,
  };
}
async function publishDraft(
  ctx: Ctx,
  rid: string,
  raw: unknown,
  readProfile: Options["readProfile"],
) {
  const draft = raw as Awaited<ReturnType<typeof reviewedImport>>;
  if (draft.conflicts.length) fail(422, "IMPORT_UNRESOLVED_CONFLICTS");
  const existingLevels = await values(
    ctx,
    "SELECT id,name,depth FROM organogram_levels WHERE organization_id=$1",
  );
  const normalize = normalizeImportKey;
  const levels = new Map<string, { id: string; depth: number }>(
    existingLevels.map((l) => [
      normalize(l.name),
      { id: l.id, depth: l.depth },
    ]),
  );
  const existingUnits = await values(
    ctx,
    "SELECT id,name,parent_id,level_id FROM organogram_units WHERE organization_id=$1",
  );
  const units = new Map(draft.units.map((u) => [normalize(u.name), uuid()]));
  const persisted = new Map(Object.entries(draft.bindings ?? {}));
  const seats = new Map(
    draft.positions.map((p) => {
      const key = normalize(p.positionKey);
      return [key, persisted.get(key) ?? uuid()];
    }),
  );
  const existingSeats = await values(
    ctx,
    `SELECT p.id,p.unit_id,p.reports_to,p.profile_id,p.head,o.member_id FROM organogram_positions p
    LEFT JOIN organogram_occupancies o ON o.organization_id=p.organization_id AND o.position_id=p.id AND o.starts_at<=now() AND (o.ends_at IS NULL OR o.ends_at>now())
    WHERE p.organization_id=$1`,
  );
  const known = new Map(existingSeats.map((row) => [row.id, row]));
  const graph = new Map(
    existingSeats.map((row) => [
      row.id,
      { id: row.id, reportsTo: row.reportsTo as string | null },
    ]),
  );
  for (const p of draft.positions) {
    const positionId = seats.get(normalize(p.positionKey))!;
    if (persisted.has(normalize(p.positionKey)) && !known.has(positionId))
      fail(409, "IMPORT_POSITION_BINDING_MISSING");
    graph.set(positionId, {
      id: positionId,
      reportsTo:
        p.reportsTo === undefined
          ? (known.get(positionId)?.reportsTo ?? null)
          : (seats.get(normalize(p.reportsTo)) ??
            persisted.get(normalize(p.reportsTo)) ??
            null),
    });
  }
  const graphNodes = [...graph.values()];
  for (const p of draft.positions)
    chain(
      graphNodes,
      graph.get(seats.get(normalize(p.positionKey))!)!,
      (node) => node.reportsTo,
    );

  const pending = [...draft.units];
  const inserted = new Set<string>();
  while (pending.length) {
    const count = pending.length;
    for (let i = pending.length - 1; i >= 0; i--) {
      const u = pending[i],
        parent = normalize(u.parent),
        unit = normalize(u.name),
        level = normalize(u.level);
      if (parent && !inserted.has(parent)) continue;
      const parentDraft = draft.units.find(
        (item) => normalize(item.name) === parent,
      );
      const depth = parentDraft
        ? levels.get(normalize(parentDraft.level))!.depth + 1
        : 0;
      let l = levels.get(level);
      if (!l) {
        if (
          depth > 15 ||
          [...levels.values()].some((item) => item.depth === depth)
        )
          fail(422, "IMPORT_LEVEL_CONFLICT");
        l = { id: uuid(), depth };
        await ctx.c.query("INSERT INTO organogram_levels VALUES($1,$2,$3,$4)", [
          ctx.org.id,
          l.id,
          u.level,
          depth,
        ]);
        levels.set(level, l);
      }
      if (
        parentDraft &&
        l.depth <= levels.get(normalize(parentDraft.level))!.depth
      )
        fail(422, "INVALID_HIERARCHY_LEVEL");
      const parentId = units.get(parent) ?? null;
      const existing = existingUnits.find(
        (row) => row.parentId === parentId && normalize(row.name) === unit,
      );
      if (existing) {
        if (existing.levelId !== l.id) fail(422, "IMPORT_LEVEL_CONFLICT");
        units.set(unit, existing.id);
      } else {
        await ctx.c.query(
          "INSERT INTO organogram_units(organization_id,id,level_id,parent_id,name) VALUES($1,$2,$3,$4,$5)",
          [ctx.org.id, units.get(unit), l.id, parentId, u.name],
        );
      }
      inserted.add(unit);
      pending.splice(i, 1);
    }
    if (count === pending.length) fail(422, "IMPORT_UNRESOLVED_CONFLICTS");
  }
  for (const p of draft.positions) {
    const positionId = seats.get(normalize(p.positionKey))!,
      current = known.get(positionId);
    const profileId =
      p.profileId === undefined ? (current?.profileId ?? null) : p.profileId;
    if (p.profileId && p.profileId !== current?.profileId) {
      const profile = await readProfile(ctx, p.profileId);
      if (!profile || profile.archived) fail(404, "RESOURCE_NOT_FOUND");
    }
    const unitId = units.get(normalize(p.unit));
    if (
      current?.head &&
      current.unitId !== unitId &&
      existingSeats.some(
        (seat) => seat.id !== positionId && seat.unitId === unitId && seat.head,
      )
    )
      fail(409, "ORGANOGRAM_HEAD_EXISTS");
    await ctx.c.query(
      `INSERT INTO organogram_positions(organization_id,id,unit_id,profile_id,label)
       VALUES($1,$2,$3,$4,$5) ON CONFLICT(organization_id,id)
       DO UPDATE SET unit_id=excluded.unit_id,profile_id=excluded.profile_id,label=excluded.label`,
      [ctx.org.id, positionId, unitId, profileId, p.position],
    );
    if (p.memberId === undefined || p.memberId === (current?.memberId ?? null))
      continue;
    if (
      p.memberId &&
      !(
        await values(
          ctx,
          "SELECT id FROM members WHERE organization_id=$1 AND id=$2 AND status='ACTIVE' AND member_type<>'GUEST'",
          [p.memberId],
        )
      ).length
    )
      fail(404, "RESOURCE_NOT_FOUND");
    await changeOccupation(ctx, positionId, p.memberId);
  }
  for (const positionId of seats.values())
    await ctx.c.query(
      "UPDATE organogram_positions SET reports_to=$3 WHERE organization_id=$1 AND id=$2",
      [ctx.org.id, positionId, graph.get(positionId)!.reportsTo],
    );
  await ctx.c.query(
    "UPDATE organogram_imports SET stage='PUBLISHED',version=version+1,plan=plan||$3::jsonb WHERE organization_id=$1 AND id=$2",
    [
      ctx.org.id,
      rid,
      {
        publishedAt: new Date().toISOString(),
        positionBindings: Object.fromEntries([...persisted, ...seats]),
      },
    ],
  );
  await ctx.c.query(
    "INSERT INTO organogram_journal(organization_id,actor_id,kind,data) VALUES($1,$2,'organogram.import.published',$3)",
    [
      ctx.org.id,
      ctx.member.id,
      { units: [...units.values()], positions: [...seats.values()] },
    ],
  );
  await event(
    ctx.c,
    ctx.org.id,
    ctx.account.id,
    rid,
    "organogram.import.published",
    ctx.requestId ?? uuid(),
  );
  return {
    idMap: Object.fromEntries([...units, ...seats]),
    positionBindings: Object.fromEntries(seats),
  };
}

export function formalUnitSearch(core: ModuleRuntime): ResourceAccessPort {
  const { unit } = organogramPorts(core);
  return {
    async authorize(ctx, id, action) {
      return action === "read" && !!(await unit(ctx, id));
    },
    async lookup(ctx, id) {
      const row = await unit(ctx, id);
      return row
        ? {
            id: row.id,
            title: row.name,
            destination: "/organograma?item=" + row.id,
          }
        : null;
    },
    async search(ctx, query, limit) {
      if (
        ctx.member.member_type === "GUEST" ||
        (await core.organizationSettings(ctx)).settings.modules.organogram !==
          true
      )
        return [];
      const rows = await values(
        ctx,
        `SELECT id,name FROM organogram_units WHERE organization_id=$1 AND
        (strpos(lower(name),lower($2))>0 OR strpos(lower(abbreviation),lower($2))>0) ORDER BY name,id LIMIT $3`,
        [query, limit],
      );
      return rows.map((row) => ({
        type: "organogram-unit",
        id: row.id,
        title: row.name,
      }));
    },
  };
}

export function organogramImportAdapter(
  core: ModuleRuntime,
  can: Grant,
  readProfile: Options["readProfile"],
): ResourceAccessPort {
  const reference = z.strictObject({
    id: ref,
    version: z.number().int().positive(),
  });
  async function get(ctx: Ctx, id: string) {
    const [row] = await values(
      ctx,
      "SELECT id,version,stage,plan,base_revision FROM organogram_imports WHERE organization_id=$1 AND id=$2",
      [id],
    );
    return row;
  }
  async function prepare(ctx: Ctx, ref: z.output<typeof reference>) {
    const row = await get(ctx, ref.id);
    if (!row) return fail(404, "RESOURCE_NOT_FOUND");
    if (row.stage === "PUBLISHED") return row;
    if (
      row.version !== ref.version ||
      row.baseRevision !== (await revision(ctx))
    )
      fail(409, "IMPORT_PREVIEW_STALE");
    if (row.plan.conflicts.length) fail(422, "IMPORT_UNRESOLVED_CONFLICTS");
    return row;
  }
  return {
    async authorize(ctx, id, action) {
      if (
        ctx.member.member_type === "GUEST" ||
        (await core.organizationSettings(ctx)).settings.modules.organogram !==
          true ||
        !(await can(ctx, "organogram.import"))
      )
        return false;
      if (action === "read" || action === "attach")
        return !!(await get(ctx, id));
      return (
        action === "import" &&
        (await can(ctx, "organogram.manage")) &&
        !!(await get(ctx, id))
      );
    },
    async validateImport(ctx, records, kind) {
      if (kind !== "FORMAL_STRUCTURE" || records.length !== 1)
        fail(400, "INVALID_REQUEST");
      const ref = input(reference, records[0]);
      await prepare(ctx, ref);
      return { plan: ref, warnings: [] };
    },
    async applyImport(ctx, data) {
      await lockMap(ctx);
      const ref = input(reference, data),
        row = await prepare(ctx, ref);
      return row.stage === "PUBLISHED"
        ? { idMap: {} }
        : publishDraft(ctx, ref.id, row.plan, readProfile);
    },
  };
}

// Individual cross-area approvals cannot be replaced by a batch scenario.
function changedParents(before: {id:string;parentId:string|null}[], after: {id:string;parentId:string|null}[]) {
  const previous = new Map(before.map(unit => [unit.id, unit.parentId]));
  return after.flatMap(unit => {
    const from = previous.get(unit.id);
    return from !== undefined && from !== unit.parentId ? [from, unit.parentId] : [];
  });
}
export function createScenarioService(
  core: ModuleRuntime,
  options: Pick<Options, "can" | "governance" | "review" | "assertDirectTransferAllowed" | "assertAreaTransferAllowed">,
  queue: { schedule(ctx: Ctx, options: {availableAt: Date}): Promise<void> },
) {
    async function change(
      ctx: Ctx,
      r: FastifyRequest,
      target: string,
      kind: string,
      data: unknown,
    ) {
      await ctx.c.query(
        "INSERT INTO organogram_journal(organization_id,actor_id,kind,data) VALUES($1,$2,$3,$4)",
        [
          ctx.org.id,
          ctx.member.id,
          kind,
          JSON.stringify({ target, ...(data as object) }),
        ],
      );
      await core.changed(ctx, r, target, kind);
    }
    async function scenario(ctx: Ctx, r: FastifyRequest, id: string) {
      const [record] = await values(
        ctx,
        "SELECT id,label,captured_at,data FROM organogram_captures WHERE organization_id=$1 AND id=$2 AND data->>'kind'='SCENARIO'",
        [id],
      );
      if (!record) return fail(404, "RESOURCE_NOT_FOUND");
      const data = record.data as StoredScenario;
      const proposal = data.structural
        ? await options.review.state(ctx, data.proposalId, id)
        : await options.governance.state(ctx, r, data.proposalId);
      if (!proposal) return fail(404, "RESOURCE_NOT_FOUND");
      return {
        id: record.id as string,
        label: record.label as string,
        capturedAt: record.capturedAt as string,
        data,
        proposal,
      };
    }

    async function check(ctx: Ctx, row: Awaited<ReturnType<typeof scenario>>) {
        const { data, proposal } = row;
        if (
          proposal.verdict !== "ADOPT" ||
          (data.structural ? proposal.state !== "READY" : proposal.applyState !== "APPLIED") ||
          proposal.revision !== 1
        )
          fail(409, "ORGANOGRAM_SCENARIO_UNAPPROVED");
        if (data.baseRevision !== (await revision(ctx)))
          fail(409, "ORGANOGRAM_SCENARIO_STALE");
        await options.assertAreaTransferAllowed(ctx, changedParents(data.before.units, data.after.units));
        if (data.structural) {
          if ((await core.organizationSettings(ctx)).settings.modules.governance === true)
            return fail(409, "SCENARIO_REVIEW_CHANGED");
          if (!proposal.mayApply) return fail(403, "ACTION_DENIED");
        } else for (const unit of data.after.units) {
          if (data.changes.units.includes(unit.id) &&
              data.before.units.find(x=>x.id===unit.id)?.parentId !== unit.parentId)
            await options.assertDirectTransferAllowed(ctx,unit.id);
        }

    }
    const pending = (data: StoredScenario) =>
      data.schedule?.action === "SCHEDULED" || data.schedule?.action === "RESCHEDULED";
    async function record(ctx: Ctx, request: FastifyRequest, key: string, data: StoredScenario,
      action: ScheduleEvent["action"], dueAt: string, reason?: string) {
      const entry: ScheduleEvent = { action, dueAt, memberId: ctx.member.id, at: new Date().toISOString(), reason };
      const scheduleHistory = [...(data.scheduleHistory ?? []), entry];
      await ctx.c.query(
        "UPDATE organogram_captures SET data=data||$3::jsonb WHERE organization_id=$1 AND id=$2",
        [ctx.org.id, key, { schedule: entry, scheduleHistory }]);
      // Scheduling is not a map edit. It must not invalidate the approved snapshot.
      await core.changed(ctx, request, key, "organogram.schedule." + action.toLowerCase());
      return { id: key, version: scheduleHistory.length, schedule: entry };
    }
    async function schedule(ctx: Ctx, r: FastifyRequest, key: string) {
      const body = input(z.strictObject({ version: z.number().int().nonnegative(), dueAt: z.iso.datetime().nullable() }), r.body);
      const row = await scenario(ctx, r, key);
      const data = row.data;
      if (data.appliedAt || body.version !== (data.scheduleHistory?.length ?? 0))
        return fail(409, "VERSION_CONFLICT");
      if (!body.dueAt) {
        if (!pending(data)) return fail(409, "VERSION_CONFLICT");
        return record(ctx, r, key, data, "CANCELLED", data.schedule!.dueAt);
      }
      await check(ctx, row);
      const at = new Date(body.dueAt);
      if (!Number.isFinite(at.valueOf()) || at.valueOf() <= Date.now())
        return fail(422, "INVALID_SCHEDULE");
      await queue.schedule(ctx, { availableAt: at });
      return record(ctx, r, key, data, pending(data) ? "RESCHEDULED" : "SCHEDULED", at.toISOString());
    }
    async function apply(ctx: Ctx, r: FastifyRequest, key: string, scheduled?: ScheduleEvent) {
        const row = await scenario(ctx, r, key);
        const { id, data, proposal } = row;
        if (data.appliedAt) return { id, appliedAt: data.appliedAt };
        if (pending(data) !== !!scheduled || (scheduled && (
            data.schedule?.memberId !== ctx.member.id || data.schedule?.dueAt !== scheduled.dueAt)))
          return fail(409, "VERSION_CONFLICT");
        await check(ctx, row);
        if (data.structural) await options.review.apply(ctx, r, data.proposalId, id);
        // Stage names and heads before the final write so valid swaps do not violate uniqueness mid-command.
        for (const unitId of data.changes.units)
          await ctx.c.query(
            "UPDATE organogram_units SET name=$3 WHERE organization_id=$1 AND id=$2",
            [ctx.org.id, unitId, "#" + uuid()],
          );
        await ctx.c.query(
          "UPDATE organogram_positions SET head=false WHERE organization_id=$1 AND id=ANY($2::uuid[])",
          [ctx.org.id, data.changes.positions],
        );
        for (const unit of data.after.units.filter((u) =>
          data.changes.units.includes(u.id),
        ))
          await ctx.c.query(
            "UPDATE organogram_units SET name=$3,parent_id=$4 WHERE organization_id=$1 AND id=$2",
            [ctx.org.id, unit.id, unit.name, unit.parentId],
          );
        for (const seat of data.after.positions.filter((p) =>
          data.changes.positions.includes(p.id),
        ))
          await ctx.c.query(
            "UPDATE organogram_positions SET label=$3,unit_id=$4,reports_to=$5,head=$6 WHERE organization_id=$1 AND id=$2",
            [
              ctx.org.id,
              seat.id,
              seat.label,
              seat.unitId,
              seat.reportsTo,
              seat.head,
            ],
          );
        const appliedAt = new Date().toISOString();
        await ctx.c.query(
          "UPDATE organogram_captures SET data=data||$3::jsonb WHERE organization_id=$1 AND id=$2",
          [ctx.org.id, id, { appliedAt }],
        );
        await change(ctx, r, id, "organogram.scenario.applied", {
          proposalId: proposal.id,
          changes: data.changes,
        });
        if (scheduled) await record(ctx, r, id, data, "APPLIED", scheduled.dueAt);
        return { id, appliedAt };

    }
    async function runDelivery(organizationId: string, memberId: string) {
      return core.withWorkerContext(organizationId, memberId, async ctx => {
        await lockMap(ctx);
        const due = (await ctx.c.query<{id: string; data: StoredScenario}>(`
          SELECT id,data FROM organogram_captures
          WHERE organization_id=$1 AND data->>'kind'='SCENARIO' AND data->>'appliedAt' IS NULL
          AND data #>> '{schedule,memberId}'=$2
          AND data #>> '{schedule,action}' IN ('SCHEDULED','RESCHEDULED')
          AND (data #>> '{schedule,dueAt}')::timestamptz <= clock_timestamp()
          ORDER BY data #>> '{schedule,dueAt}',id LIMIT 11 FOR UPDATE`,
          [ctx.org.id, ctx.member.id])).rows;
        for (const row of due.slice(0,10)) {
          const request = {id:uuid(), headers:{}} as FastifyRequest;
          await ctx.c.query("SAVEPOINT apply_scenario");
          try {
            await core.assertModuleAvailable(ctx, "organogram");
            if (!await options.can(ctx, "organogram.manage")) fail(403, "ACTION_DENIED");
            await apply(ctx, request, row.id, row.data.schedule);
          } catch (error) {
            if (!(error instanceof Failure) || ![403,404,409,422].includes(error.status)) throw error;
            await ctx.c.query("ROLLBACK TO SAVEPOINT apply_scenario");
            await record(ctx, request, row.id, row.data, "BLOCKED", row.data.schedule!.dueAt, error.code);
          }
          await ctx.c.query("RELEASE SAVEPOINT apply_scenario");
        }
        return due.length > 10;
      });
    }
    async function blockSuspended(ctx: Ctx, request: FastifyRequest, memberId: string) {
      // A suspended member cannot enter the worker context. Invalidate the job
      // in the same transaction as revocation, even if the worker is offline.
      await lockMap(ctx);
      const active = await ctx.c.query<{id: string; data: StoredScenario}>(`
        SELECT id,data FROM organogram_captures WHERE organization_id=$1
        AND data->>'kind'='SCENARIO' AND data->>'appliedAt' IS NULL
        AND data #>> '{schedule,memberId}'=$2
        AND data #>> '{schedule,action}' IN ('SCHEDULED','RESCHEDULED')
        ORDER BY id FOR UPDATE`, [ctx.org.id, memberId]);
      for (const {id,data} of active.rows)
        await record(ctx, request, id, data, "BLOCKED", data.schedule!.dueAt, "SCHEDULER_SUSPENDED");
    }
    return { scenario, change, schedule, apply, runDelivery, blockSuspended };
}

export function createOrganogram(options: Options & { scenarios: ReturnType<typeof createScenarioService> }): OrgMapModule {
  const { scenario, change, schedule, apply } = options.scenarios;
  return async (app, core) => {
    const root = "/api/v1/organizations/:organizationId/organogram";
    const manage = {
      mode: "write" as const,
      async authorize(ctx: Ctx) {
        const allowed = await options.can(ctx, "organogram.manage");
        if (allowed) await lockMap(ctx);
        return allowed;
      },
    };
    const imports = {
      mode: "write" as const,
      authorize: (ctx: Ctx) => options.can(ctx, "organogram.import"),
    };
    async function assertRevision(ctx: Ctx, r: FastifyRequest) {
      const current = await revision(ctx);
      if (r.headers["if-match"] === undefined)
        fail(428, "PRECONDITION_REQUIRED");
      if (r.headers["if-match"] !== '"' + current + '"')
        fail(409, "VERSION_CONFLICT");
    }
    async function organization(ctx: Ctx) {
      const levels = await values(
        ctx,
        "SELECT id,name,depth FROM organogram_levels WHERE organization_id=$1 ORDER BY depth",
      );
      const units = (await values(
        ctx,
        "SELECT id,name,level_id,parent_id,abbreviation,staff FROM organogram_units WHERE organization_id=$1 ORDER BY name",
      )) as Unit[];
      const positions = (await values(
        ctx,
        `SELECT p.id,p.label,p.unit_id,p.profile_id,p.reports_to,p.head,
        m.id AS member_id,a.display_name AS member_name
        FROM organogram_positions p LEFT JOIN organogram_occupancies o
        ON o.organization_id=p.organization_id AND o.position_id=p.id AND o.starts_at<=now() AND (o.ends_at IS NULL OR o.ends_at>now())
        LEFT JOIN members m ON m.organization_id=o.organization_id AND m.id=o.member_id AND m.status='ACTIVE'
        LEFT JOIN accounts a ON a.id=m.account_id
        WHERE p.organization_id=$1 ORDER BY p.label,p.id`,
      )) as (Seat & { memberId: string | null; memberName: string | null })[];
      const profiles = new Map<string, { id: string; title: string } | null>();
      for (const pid of new Set(
        positions.flatMap((p) => (p.profileId ? [p.profileId] : [])),
      ))
        profiles.set(pid, await options.readProfile(ctx, pid));
      return {
        revision: await revision(ctx),
        levels,
        units,
        positions: positions.map((p) => ({
          ...p,
          profileId:
            p.profileId && profiles.get(p.profileId) ? p.profileId : null,
          profileTitle: p.profileId ? profiles.get(p.profileId)?.title : null,
        })),
      };
    }
    app.post(root + "/levels/order", (r) =>
      core.tenant(r, manage, async (ctx) => {
        await assertRevision(ctx, r);
        const { ids } = input(
          z.strictObject({ ids: z.array(ref).min(1).max(16) }),
          r.body,
        );
        const levels = await values(
          ctx,
          "SELECT id,depth FROM organogram_levels WHERE organization_id=$1 ORDER BY depth",
        );
        const ranks = new Map(
          ids.map((id, index) => [id, levels[index]?.depth as number]),
        );
        if (
          levels.length !== ids.length ||
          ranks.size !== ids.length ||
          levels.some((level) => !ranks.has(level.id))
        )
          fail(422, "INVALID_LEVEL_ORDER");
        const links = await values(
          ctx,
          `SELECT child.level_id AS child_level,parent.level_id AS parent_level FROM organogram_units child
         JOIN organogram_units parent ON parent.organization_id=child.organization_id AND parent.id=child.parent_id
         WHERE child.organization_id=$1`,
        );
        if (
          links.some(
            (link) =>
              ranks.get(link.parentLevel)! >= ranks.get(link.childLevel)!,
          )
        )
          fail(422, "INVALID_HIERARCHY_LEVEL");
        await ctx.c.query("SET CONSTRAINTS organogram_level_order DEFERRED");
        await ctx.c.query(
          `UPDATE organogram_levels level SET depth=changes.depth FROM unnest($2::uuid[],$3::int[]) changes(id,depth)
         WHERE level.organization_id=$1 AND level.id=changes.id`,
          [ctx.org.id, ids, [...ranks.values()]],
        );
        await change(ctx, r, ids[0], "organogram.levels.reordered", {
          before: levels,
          order: ids,
        });
        return { ids };
      }),
    );
    app.delete(root + "/levels/:itemId", (r) =>
      core.tenant(r, manage, async (ctx) => {
        await assertRevision(ctx, r);
        const rid = entityId(r);
        const units = await values(
          ctx,
          "SELECT id FROM organogram_units WHERE organization_id=$1 AND level_id=$2 LIMIT 1",
          [rid],
        );
        if (units.length) fail(409, "ORGANOGRAM_LEVEL_IN_USE");
        const [removed] = await values(
          ctx,
          "DELETE FROM organogram_levels WHERE organization_id=$1 AND id=$2 RETURNING id,name,depth",
          [rid],
        );
        if (!removed) fail(404, "RESOURCE_NOT_FOUND");
        await change(ctx, r, rid, "organogram.level.removed", {
          before: removed,
        });
        return { id: rid };
      }),
    );
    app.get(root, (r) =>
      core.tenant(r, { mode: "read", sharedRead: true }, async (ctx) => {
        regular(ctx);
        return {
          ...(await organization(ctx)),
          capabilities: {
            manage: await options.can(ctx, "organogram.manage"),
            import: await options.can(ctx, "organogram.import"),
          },
        };
      }),
    );
    app.get(root + "/live", (r) =>
      core.tenant(r, false, async (ctx) => {
        regular(ctx);
        const current = await organization(ctx);
        const positions = new Map<string, Set<string>>();
        for (const seat of current.positions)
          if (seat.memberId) {
            const units = positions.get(seat.memberId) ?? new Set();
            units.add(seat.unitId);
            positions.set(seat.memberId, units);
          }
        return {
          items: (await options.readLive(ctx)).flatMap((item) =>
            [...(positions.get(item.memberId) ?? [])].map((unitId) => ({
              ...item,
              unitId,
            })),
          ),
        };
      }),
    );
    for (const method of ["POST", "PATCH"] as const) {
      const isCreate = method === "POST";
      app.route({
        method,
        url: root + "/levels" + (isCreate ? "" : "/:itemId"),
        handler: (r) =>
          core.tenant(r, manage, async (ctx) => {
            if (!isCreate) await assertRevision(ctx, r);
            const data = input(levelInput, r.body),
              rid = isCreate ? uuid() : entityId(r);
            const before = (
              await values(
                ctx,
                "SELECT id,name,depth FROM organogram_levels WHERE organization_id=$1",
              )
            ).find((row) => row.id === rid);
            if (!isCreate && !before) fail(404, "RESOURCE_NOT_FOUND");
            if (before && before.depth !== data.depth)
              fail(422, "LEVEL_DEPTH_IMMUTABLE");
            await ctx.c.query(
              `INSERT INTO organogram_levels (organization_id,id,name,depth) VALUES($1,$2,$3,$4)
          ON CONFLICT (organization_id,id) DO UPDATE SET name=excluded.name`,
              [ctx.org.id, rid, data.name, data.depth],
            );
            await change(ctx, r, rid, "organogram.level.changed", {
              before,
              after: { id: rid, ...data },
            });
            return { id: rid, ...data };
          }),
      });
      app.route({
        method,
        url: root + "/units" + (isCreate ? "" : "/:itemId"),
        handler: (r) =>
          core.tenant(r, manage, async (ctx) => {
            if (!isCreate) await assertRevision(ctx, r);
            const rid = isCreate ? uuid() : entityId(r),
              data = input(unitInput, r.body);
            const units = (await values(
              ctx,
              "SELECT id,name,level_id,parent_id,abbreviation,staff FROM organogram_units WHERE organization_id=$1",
            )) as Unit[];
            const before = units.find((unit) => unit.id === rid);
            if (before && before.parentId !== data.parentId) {
              await options.assertDirectTransferAllowed(ctx,rid);
              await options.assertAreaTransferAllowed(ctx,[before.parentId, data.parentId]);
            }
            if (!isCreate && !before) fail(404, "RESOURCE_NOT_FOUND");
            const levels = await values(
              ctx,
              "SELECT id,depth FROM organogram_levels WHERE organization_id=$1",
            );
            const depths = new Map(levels.map((row) => [row.id, row.depth]));
            const parent = units.find((unit) => unit.id === data.parentId);
            if (!depths.has(data.levelId) || (data.parentId && !parent))
              fail(404, "RESOURCE_NOT_FOUND");
            chain(units, { id: rid, ...data }, (unit) => unit.parentId);
            const depth = depths.get(data.levelId);
            if (
              (parent && depth <= depths.get(parent.levelId)) ||
              units.some(
                (unit) =>
                  unit.parentId === rid && depth >= depths.get(unit.levelId),
              )
            )
              fail(422, "INVALID_HIERARCHY_LEVEL");
            await ctx.c.query(
              `INSERT INTO organogram_units(organization_id,id,level_id,parent_id,name,abbreviation,staff) VALUES($1,$2,$3,$4,$5,$6,$7)
          ON CONFLICT (organization_id,id) DO UPDATE SET level_id=excluded.level_id,parent_id=excluded.parent_id,name=excluded.name,abbreviation=excluded.abbreviation,staff=excluded.staff`,
              [
                ctx.org.id,
                rid,
                data.levelId,
                data.parentId,
                data.name,
                data.abbreviation,
                data.staff,
              ],
            );
            await change(ctx, r, rid, "organogram.unit.changed", {
              before,
              after: { id: rid, ...data },
            });
            return { id: rid, ...data };
          }),
      });
      app.route({
        method,
        url: root + "/positions" + (isCreate ? "" : "/:itemId"),
        handler: (r) =>
          core.tenant(r, manage, async (ctx) => {
            if (!isCreate) await assertRevision(ctx, r);
            const rid = isCreate ? uuid() : entityId(r),
              patch = input(positionInput, r.body);
            // Only the edited seat and its proposed reporting chain are
            // relevant. UNION also terminates if stored data contains a cycle.
            const seats = isCreate && !patch.reportsTo ? [] : (await values(
              ctx,
              `WITH RECURSIVE path AS (
                 SELECT id,label,unit_id,profile_id,reports_to,head
                 FROM organogram_positions WHERE organization_id=$1 AND id=$2
                 UNION
                 SELECT p.id,p.label,p.unit_id,p.profile_id,p.reports_to,p.head
                 FROM organogram_positions p JOIN path ON path.reports_to=p.id
                 WHERE p.organization_id=$1
               )
               SELECT * FROM path
               UNION ALL
               SELECT id,label,unit_id,profile_id,reports_to,head
               FROM organogram_positions WHERE organization_id=$1 AND id=$3`,
              [patch.reportsTo ?? null, isCreate ? null : rid],
            )) as Seat[];
            const before = seats.find((seat) => seat.id === rid);
            const data = {
              ...patch,
              profileId:
                patch.profileId === undefined
                  ? (before?.profileId ?? null)
                  : patch.profileId,
            };
            if (!isCreate && !before) fail(404, "RESOURCE_NOT_FOUND");
            if (!(await organogramPorts(core).unit(ctx, data.unitId)))
              fail(404, "RESOURCE_NOT_FOUND");
            if (data.profileId && data.profileId !== before?.profileId) {
              const profile = await options.readProfile(ctx, data.profileId);
              if (!profile || profile.archived) fail(404, "RESOURCE_NOT_FOUND");
            }
            chain(seats, { id: rid, ...data }, (seat) => seat.reportsTo);
            await ctx.c.query(
              `INSERT INTO organogram_positions(organization_id,id,unit_id,profile_id,reports_to,label,head) VALUES($1,$2,$3,$4,$5,$6,$7)
          ON CONFLICT (organization_id,id) DO UPDATE SET unit_id=excluded.unit_id,profile_id=excluded.profile_id,reports_to=excluded.reports_to,label=excluded.label,head=excluded.head`,
              [
                ctx.org.id,
                rid,
                data.unitId,
                data.profileId,
                data.reportsTo,
                data.label,
                data.head,
              ],
            );
            await change(ctx, r, rid, "organogram.position.changed", {
              before,
              after: { id: rid, ...data },
            });
            return { id: rid, ...data };
          }),
      });
    }
    app.get(root + "/positions/:itemId/occupancies", (r) =>
      core.tenant(
        r,
        {
          mode: "read",
          authorize: (ctx) => options.can(ctx, "organogram.manage"),
        },
        async (ctx) => {
          const id = entityId(r);
          const items = await values(
            ctx,
            `SELECT o.id,o.member_id,o.starts_at,o.ends_at,a.display_name FROM organogram_occupancies o
         JOIN members m ON m.organization_id=o.organization_id AND m.id=o.member_id
         JOIN accounts a ON a.id=m.account_id WHERE o.organization_id=$1 AND o.position_id=$2
         ORDER BY o.starts_at DESC LIMIT 100`,
            [id],
          );
          return { items };
        },
      ),
    );
    app.post(root + "/positions/:itemId/occupancy", (r) =>
      core.tenant(r, manage, async (ctx) => {
        await assertRevision(ctx, r);
        const rid = entityId(r),
          { memberId, effectiveAt } = input(occupationInput, r.body);
        if (
          !(
            await values(
              ctx,
              "SELECT id FROM organogram_positions WHERE organization_id=$1 AND id=$2",
              [rid],
            )
          ).length
        )
          fail(404, "RESOURCE_NOT_FOUND");
        if (
          memberId &&
          !(
            await values(
              ctx,
              "SELECT id FROM members WHERE organization_id=$1 AND id=$2 AND status='ACTIVE' AND member_type<>'GUEST'",
              [memberId],
            )
          ).length
        )
          fail(404, "RESOURCE_NOT_FOUND");
        const result = await changeOccupation(ctx, rid, memberId, effectiveAt);
        if (result.before !== result.after)
          await change(ctx, r, rid, "organogram.occupancy.changed", {
            positionId: rid,
            ...result,
          });
        return { id: rid, memberId, effectiveAt: result.effectiveAt };
      }),
    );
    app.post(root + "/positions/:itemId/transfer", (r) =>
      core.tenant(r, manage, async (ctx) => {
        await assertRevision(ctx, r);
        const target = entityId(r);
        const data = input(
          z.strictObject({ source: ref, effectiveAt }),
          r.body,
        );
        if (data.source === target) fail(422, "DOMAIN_INVARIANT");
        const [from] = await values(
          ctx,
          `SELECT o.member_id FROM organogram_occupancies o JOIN members m
           ON m.organization_id=o.organization_id AND m.id=o.member_id AND m.status='ACTIVE'
           WHERE o.organization_id=$1 AND o.position_id=$2 AND o.starts_at<=coalesce($3::timestamptz,now())
           AND (o.ends_at IS NULL OR o.ends_at>coalesce($3::timestamptz,now()))`,
          [data.source, data.effectiveAt ?? null],
        );
        const [to] = await values(
          ctx,
          `SELECT p.id,o.member_id FROM organogram_positions p LEFT JOIN organogram_occupancies o
           ON o.organization_id=p.organization_id AND o.position_id=p.id AND o.starts_at<=coalesce($3::timestamptz,now())
           AND (o.ends_at IS NULL OR o.ends_at>coalesce($3::timestamptz,now()))
           WHERE p.organization_id=$1 AND p.id=$2`,
          [target, data.effectiveAt ?? null],
        );
        if (!from || !to) fail(404, "RESOURCE_NOT_FOUND");
        if (to.memberId) fail(409, "STATE_CONFLICT");
        const vacant = await changeOccupation(
          ctx,
          data.source,
          null,
          data.effectiveAt,
        );
        await changeOccupation(ctx, target, from.memberId, vacant.effectiveAt);
        await change(ctx, r, target, "organogram.occupancy.transferred", {
          from: data.source,
          to: target,
          memberId: from.memberId,
          effectiveAt: vacant.effectiveAt,
        });
        return {
          id: target,
          memberId: from.memberId,
          effectiveAt: vacant.effectiveAt,
        };
      }),
    );
    app.get(root + "/history/events", (r) =>
      core.tenant(
        r,
        {
          mode: "read",
          authorize: (ctx) => options.can(ctx, "organogram.manage"),
        },
        async (ctx) => {
          const { from, to } = input(
            z.strictObject({
              from: z.string().regex(/^\d{1,18}$/),
              to: z.string().regex(/^\d{1,18}$/),
            }),
            r.query,
          );
          if (BigInt(from) > BigInt(to)) fail(422, "INVALID_REQUEST");
          const rows = await values(
            ctx,
            `SELECT j.revision::text,j.at,j.kind,j.data->>'target' AS target,j.data->>'effectiveAt' AS effective_at,
                j.data->>'proposalId' AS proposal_id,a.display_name AS author
         FROM organogram_journal j LEFT JOIN members m ON m.organization_id=j.organization_id AND m.id=j.actor_id
         LEFT JOIN accounts a ON a.id=m.account_id
         WHERE j.organization_id=$1 AND j.revision>$2 AND j.revision<=$3
         ORDER BY j.revision DESC LIMIT 101`,
            [from, to],
          );
          return { items: rows.slice(0, 100), truncated: rows.length > 100 };
        },
      ),
    );
    app.get(root + "/captures", (r) =>
      core.tenant(r, false, async (ctx) => {
        regular(ctx);
        return {
          items: await values(
            ctx,
            "SELECT id,label,captured_at FROM organogram_captures WHERE organization_id=$1 AND NOT (data ? 'proposalId') ORDER BY captured_at DESC LIMIT 100",
          ),
        };
      }),
    );
    app.get(root + "/captures/:itemId", (r) =>
      core.tenant(r, false, async (ctx) => {
        regular(ctx);
        const [row] = await values(
          ctx,
          "SELECT id,label,captured_at,data FROM organogram_captures WHERE organization_id=$1 AND id=$2 AND NOT (data ? 'proposalId')",
          [entityId(r)],
        );
        if (!row) fail(404, "RESOURCE_NOT_FOUND");
        return row;
      }),
    );
    app.post(root + "/captures", (r) =>
      core.tenant(r, manage, async (ctx) => {
        const { label } = input(captureInput, r.body),
          rid = uuid();
        const current = await organization(ctx);
        const safe = {
          ...current,
          positions: current.positions.map(
            ({ profileId: _, profileTitle: __, ...position }) => position,
          ),
        };
        await ctx.c.query(
          "INSERT INTO organogram_captures(organization_id,id,label,data) VALUES($1,$2,$3,$4)",
          [ctx.org.id, rid, label, safe],
        );
        return { id: rid, label };
      }),
    );
    app.get(root + "/scenarios", (r) =>
      core.tenant(r, false, async (ctx) => {
        regular(ctx);
        const rows = await values(
          ctx,
          "SELECT id,label,captured_at,data->>'proposalId' AS proposal_id,data->>'structural' AS structural,data->>'plannedFor' AS planned_for,data->>'appliedAt' AS applied_at FROM organogram_captures WHERE organization_id=$1 AND data->>'kind'='SCENARIO' ORDER BY captured_at DESC LIMIT 100",
        );
        const items = [];
        for (const row of rows) {
          const proposal = row.structural === "true"
            ? await options.review.state(ctx, row.proposalId, row.id)
            : await options.governance.state(ctx, r, row.proposalId);
          if (proposal) items.push({ ...row, proposal });
        }
        return { items };
      }),
    );
    app.get(root + "/scenarios/:itemId", (r) =>
      core.tenant(r, false, async (ctx) => {
        regular(ctx);
        const row = await scenario(ctx, r, entityId(r));
        const { previousScenarioId, ...data } = row.data;
        let previous;
        if (previousScenarioId) {
          const [source] = await values(ctx,
            "SELECT label,data->>'proposalId' AS proposal_id,data->>'structural' AS structural FROM organogram_captures WHERE organization_id=$1 AND id=$2 AND data->>'kind'='SCENARIO'",
            [previousScenarioId]);
          if (source && (source.structural === "true"
              ? await options.review.state(ctx, source.proposalId, previousScenarioId)
              : await options.governance.state(ctx, r, source.proposalId)))
            previous = { id: previousScenarioId, label: source.label };
        }
        return {
          ...row,
          data,
          previous,
          stale: row.data.baseRevision !== (await revision(ctx)),
        };
      }),
    );
    app.post(root + "/scenarios", (r) =>
      core.tenant(r, manage, async (ctx) => {
        await assertRevision(ctx, r);
        const plan = input(scenarioInput, r.body),
          current = await organization(ctx),
          rid = uuid();
        const before: StructureFrame = {
          ...current,
          levels: current.levels.map((l) => ({
            id: l.id,
            name: l.name,
            depth: l.depth,
          })),
          positions: current.positions.map(
            ({ profileId: _, profileTitle: __, ...seat }) => seat,
          ),
        };
        if (plan.previousScenarioId)
          await scenario(ctx, r, plan.previousScenarioId);
        const computed = projectScenario(before, plan),
          lines = scenarioSummary(before, computed.after, computed.changes);
        const structural = (await core.organizationSettings(ctx)).settings.modules.governance !== true;
        const body = [`Cenário formal previsto para ${plan.plannedFor}`, plan.reason, ...lines].join("\n\n");
        if (structural ? (!plan.approvals || plan.circleId) : (!plan.circleId || plan.approvals))
          return fail(409, "SCENARIO_REVIEW_CHANGED");
        const movedUnits = computed.changes.units.filter(id =>
          before.units.find(u => u.id === id)?.parentId !== computed.after.units.find(u => u.id === id)?.parentId);
        await options.assertAreaTransferAllowed(ctx, changedParents(before.units, computed.after.units));
        const proposal = structural
          ? await options.review.create(ctx, r, { id: rid, title: plan.label, body, movedUnits, expected: plan.approvals! })
          : await options.governance.create(ctx, r, { circleId: plan.circleId!, title: plan.label, body });
        const data: StoredScenario = {
          kind: "SCENARIO",
          proposalId: proposal.id,
          previousScenarioId: plan.previousScenarioId,
          structural,
          plannedFor: plan.plannedFor,
          baseRevision: before.revision,
          before,
          ...computed,
        };
        await ctx.c.query(
          "INSERT INTO organogram_captures(organization_id,id,label,data) VALUES($1,$2,$3,$4)",
          [ctx.org.id, rid, plan.label, data],
        );
        await core.changed(ctx, r, rid, "organogram.scenario.created");
        return { id: rid };
      }),
    );
    app.post(root + "/scenarios/:itemId/apply", (r) =>
      core.tenant(r, manage, ctx => apply(ctx, r, entityId(r))),
    );
    app.post(root + "/scenarios/:itemId/schedule", (r) =>
      core.tenant(r, manage, ctx => schedule(ctx, r, entityId(r))),
    );
    app.get(root + "/imports", (r) =>
      core.tenant(
        r,
        {
          mode: "read",
          authorize: (ctx) => options.can(ctx, "organogram.import"),
        },
        async (ctx) => ({
          items: await values(
            ctx,
            "SELECT id,source_name,source_rows,plan,stage,version,base_revision FROM organogram_imports WHERE organization_id=$1 ORDER BY id DESC LIMIT 100",
          ),
        }),
      ),
    );
    app.post(root + "/imports/columns", { bodyLimit: 1_000_000 }, (r) =>
      core.tenant(r, imports, async () => {
        const { workbookBase64 } = input(
          z.strictObject({
            workbookBase64: z
              .string()
              .max(900_000)
              .regex(/^[a-zA-Z0-9+/]+={0,2}$/),
          }),
          r.body,
        );
        const [headers, ...rows] = decodeWorkbookRows(
          Buffer.from(workbookBase64, "base64"),
        );
        if (!headers?.length || headers.length > 100 || rows.length > 750)
          fail(422, "INVALID_XLSX");
        return { headers, rows };
      }),
    );
    app.post(root + "/imports", { bodyLimit: 1_500_000 }, (r) =>
      core.tenant(r, imports, async (ctx) => {
        const source = input(importInput, r.body);
        const rows =
          "rows" in source
            ? source.rows
            : workbookSource(source.workbookBase64);
        const [previous] = await values(
          ctx,
          `SELECT plan->'mappings' AS mappings FROM organogram_imports
          WHERE organization_id=$1 AND source_name=$2 AND stage='PUBLISHED' AND plan?'mappings'
          ORDER BY plan->>'publishedAt' DESC NULLS LAST,id DESC LIMIT 1`,
          [source.sourceName],
        );
        const suggestions = (previous?.mappings ?? []) as Mapping[];
        const draft = {
            ...(await reviewedImport(
              ctx,
              source.sourceName,
              rows,
              options.readProfile,
            )),
            originalRows: rows,
            suggestions,
            ...("evidence" in source && source.evidence
              ? { evidence: source.evidence }
              : {}),
          },
          rid = uuid(),
          baseRevision = await revision(ctx);
        await ctx.c.query(
          "INSERT INTO organogram_imports(organization_id,id,source_name,source_rows,plan,base_revision,stage) VALUES($1,$2,$3,$4,$5,$6,'DRAFT')",
          [
            ctx.org.id,
            rid,
            source.sourceName,
            JSON.stringify(rows),
            draft,
            baseRevision,
          ],
        );
        return { id: rid, plan: draft, version: 1, baseRevision, rows };
      }),
    );
    app.patch(root + "/imports/:itemId", { bodyLimit: 1_000_000 }, (r) =>
      core.tenant(r, imports, async (ctx) => {
        const rid = entityId(r);
        const request = Array.isArray(r.body)
          ? { rows: input(rowsInput, r.body), remember: false }
          : input(
              z.strictObject({
                rows: rowsInput,
                remember: z.boolean().default(false),
              }),
              r.body,
            );
        const rows = request.rows;
        const [row] = await values(
          ctx,
          "SELECT stage,version,plan,source_rows,source_name FROM organogram_imports WHERE organization_id=$1 AND id=$2 FOR UPDATE",
          [rid],
        );
        if (!row) fail(404, "RESOURCE_NOT_FOUND");
        version(r, row.version);
        if (row.stage !== "DRAFT") fail(409, "STATE_CONFLICT");
        const draft = {
          ...(await reviewedImport(
            ctx,
            row.sourceName,
            rows,
            options.readProfile,
          )),
          originalRows: row.plan.originalRows ?? row.sourceRows,
          suggestions: row.plan.suggestions ?? [],
          ...(row.plan.evidence ? { evidence: row.plan.evidence } : {}),
          ...(request.remember
            ? {
                mappings: reusableMappings(
                  row.plan.originalRows ?? row.sourceRows,
                  rows,
                ),
              }
            : {}),
        };
        await ctx.c.query(
          "UPDATE organogram_imports SET source_rows=$3,plan=$4,base_revision=$5,version=version+1 WHERE organization_id=$1 AND id=$2",
          [ctx.org.id, rid, JSON.stringify(rows), draft, await revision(ctx)],
        );
        return { id: rid, plan: draft, version: row.version + 1 };
      }),
    );
    app.post(root + "/imports/:itemId/publish", (r) =>
      core.tenant(
        r,
        {
          mode: "write",
          authorize: async (ctx) =>
            (await options.can(ctx, "organogram.import")) &&
            (await options.can(ctx, "organogram.manage")),
        },
        async (ctx) => {
          await lockMap(ctx);
          const rid = entityId(r);
          const [row] = await values(
            ctx,
            "SELECT stage,version,base_revision,plan FROM organogram_imports WHERE organization_id=$1 AND id=$2 FOR UPDATE",
            [rid],
          );
          if (!row) fail(404, "RESOURCE_NOT_FOUND");
          if (row.stage === "PUBLISHED") return { id: rid, stage: row.stage };
          version(r, row.version);
          if (row.baseRevision !== (await revision(ctx)))
            fail(409, "IMPORT_PREVIEW_STALE");
          const published = await publishDraft(
            ctx,
            rid,
            row.plan,
            options.readProfile,
          );
          return { id: rid, stage: "PUBLISHED", ...published };
        },
      ),
    );
  };
}

/** The decisions module never updates map tables directly. Verify both the
 * original parent and current level constraints at proposal and execution. */
export async function reviewedUnitTransfer(
  ctx: Ctx,
  request: FastifyRequest,
  core: ModuleRuntime,
  change: {
    unitId: string;
    sourceId: string | null;
    destinationId: string;
    decisionId: string;
    apply: boolean;
  },
) {
  await core.assertModuleAvailable(ctx, "organogram");
  await lockMap(ctx);
  const units = (await values(
    ctx,
    `SELECT u.id,u.name,u.level_id,u.parent_id,u.abbreviation,u.staff,l.depth
     FROM organogram_units u JOIN organogram_levels l ON l.organization_id=u.organization_id AND l.id=u.level_id
     WHERE u.organization_id=$1`,
  )) as (Unit & { depth: number })[];
  const current = units.find((row) => row.id === change.unitId);
  const destination = units.find((row) => row.id === change.destinationId);
  if (!current || !destination) return fail(404, "RESOURCE_NOT_FOUND");
  if (
    current.parentId !== change.sourceId ||
    current.parentId === destination.id
  )
    fail(409, "VERSION_CONFLICT");
  if (destination.depth >= current.depth) fail(422, "INVALID_HIERARCHY_LEVEL");
  chain(units, { ...current, parentId: destination.id }, (row) => row.parentId);
  if (!change.apply) return;
  const { depth, ...before } = current;
  const after = { ...before, parentId: destination.id };
  await ctx.c.query(
    "UPDATE organogram_units SET parent_id=$3 WHERE organization_id=$1 AND id=$2",
    [ctx.org.id, current.id, destination.id],
  );
  await ctx.c.query(
    "INSERT INTO organogram_journal(organization_id,actor_id,kind,data) VALUES($1,$2,$3,$4)",
    [
      ctx.org.id,
      ctx.member.id,
      "organogram.unit.changed",
      JSON.stringify({
        target: current.id,
        before,
        after,
        decisionId: change.decisionId,
      }),
    ],
  );
  await core.changed(ctx, request, current.id, "organogram.unit.changed");
}
