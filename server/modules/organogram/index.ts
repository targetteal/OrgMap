import { decodeWorkbookRows } from "../platform/xlsx.js";
import { z } from "zod";
import type { FastifyRequest } from "fastify";
import { fail, id, uuid, version, camel, event } from "../../src/core.js";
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
const occupationInput = z.strictObject({ memberId: nullable });
const captureInput = z.strictObject({ label: name });
const rowInput = z.strictObject({
  level: name,
  unit: name,
  parent: z.string().trim().max(180).default(""),
  position: name,
  positionKey: name,
  reportsTo: z.string().trim().max(180).default(""),
  memberId: nullable,
  profileId: nullable,
});
const rowsInput = z.array(rowInput).min(1).max(750);
const importInput = z.union([
  z.strictObject({ sourceName: name, rows: rowsInput }),
  z.strictObject({
    sourceName: name,
    workbookBase64: z
      .string()
      .max(900_000)
      .regex(/^[a-zA-Z0-9+/]+={0,2}$/),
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
        reportsTo: get("reporte"),
        memberId: get("membro_id") || null,
        profileId: get("cargo_id") || null,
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
) => Promise<{ positions: number; occupied: number; members: string[] } | null>;
export type FormalUnitReader = (
  ctx: Ctx,
  id: string,
) => Promise<{ id: string; name: string } | null>;
type Options = {
  can: Grant;
  readProfile: (
    ctx: Ctx,
    id: string,
  ) => Promise<{ id: string; title: string; archived?: boolean } | null>;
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
      `SELECT p.id,m.id AS member_id FROM organogram_positions p
      LEFT JOIN organogram_occupancies o ON o.organization_id=p.organization_id AND o.position_id=p.id AND o.ends_at IS NULL
      LEFT JOIN members m ON m.organization_id=o.organization_id AND m.id=o.member_id AND m.status='ACTIVE' AND m.member_type<>'GUEST'
      WHERE p.organization_id=$1 AND p.profile_id=$2`,
      [profileId],
    );
    return {
      positions: rows.length,
      occupied: rows.filter((row) => row.memberId).length,
      members: [
        ...new Set<string>(
          rows.flatMap((row) => (row.memberId ? [row.memberId] : [])),
        ),
      ],
    };
  };
  return { unit, positions };
}
function plan(rows: SourceRow[]) {
  const units = new Map<
    string,
    { name: string; level: string; parent: string }
  >();
  const seats = new Map<string, SourceRow>();
  const conflicts: string[] = [];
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
  ) {
    for (const [name, item] of items) {
      const seen = new Set([name]);
      let cursor = key(parent(item));
      while (cursor) {
        const next = items.get(cursor);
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
  validate(seats, (node) => node.reportsTo, "Posição");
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

async function publishDraft(
  ctx: Ctx,
  rid: string,
  raw: unknown,
  readProfile: Options["readProfile"],
) {
  const row = { plan: raw };
  const draft = row.plan as ReturnType<typeof plan>;
  if (draft.conflicts.length) fail(422, "IMPORT_UNRESOLVED_CONFLICTS");
  const existingLevels = await values(
    ctx,
    "SELECT id,name,depth FROM organogram_levels WHERE organization_id=$1",
  );
  const normalize = (value: string) => value.toLocaleLowerCase("pt-BR");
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
  const seats = new Map(
    draft.positions.map((p) => [normalize(p.positionKey), uuid()]),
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
    if (p.profileId) {
      const profile = await readProfile(ctx, p.profileId);
      if (!profile || profile.archived) fail(404, "RESOURCE_NOT_FOUND");
    }
    const positionId = seats.get(normalize(p.positionKey));
    await ctx.c.query(
      "INSERT INTO organogram_positions(organization_id,id,unit_id,profile_id,label) VALUES($1,$2,$3,$4,$5)",
      [
        ctx.org.id,
        positionId,
        units.get(normalize(p.unit)),
        p.profileId,
        p.position,
      ],
    );
    if (p.memberId) {
      if (
        !(
          await values(
            ctx,
            "SELECT id FROM members WHERE organization_id=$1 AND id=$2 AND status='ACTIVE' AND member_type<>'GUEST'",
            [p.memberId],
          )
        ).length
      )
        fail(404, "RESOURCE_NOT_FOUND");
      await ctx.c.query(
        "INSERT INTO organogram_occupancies(organization_id,id,position_id,member_id) VALUES($1,$2,$3,$4)",
        [ctx.org.id, uuid(), positionId, p.memberId],
      );
    }
  }
  for (const p of draft.positions)
    if (p.reportsTo)
      await ctx.c.query(
        "UPDATE organogram_positions SET reports_to=$3 WHERE organization_id=$1 AND id=$2",
        [
          ctx.org.id,
          seats.get(normalize(p.positionKey)),
          seats.get(normalize(p.reportsTo)),
        ],
      );
  await ctx.c.query(
    "UPDATE organogram_imports SET stage='PUBLISHED',version=version+1,plan=plan||$3::jsonb WHERE organization_id=$1 AND id=$2",
    [ctx.org.id, rid, { publishedAt: new Date().toISOString() }],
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
  return { idMap: Object.fromEntries([...units, ...seats]) };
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
      const ref = input(reference, data),
        row = await prepare(ctx, ref);
      return row.stage === "PUBLISHED"
        ? { idMap: {} }
        : publishDraft(ctx, ref.id, row.plan, readProfile);
    },
  };
}

export function createOrganogram(options: Options): OrgMapModule {
  return async (app, core) => {
    const root = "/api/v1/organizations/:organizationId/organogram";
    const manage = {
      mode: "write" as const,
      authorize: (ctx: Ctx) => options.can(ctx, "organogram.manage"),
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
    async function change(
      ctx: Ctx,
      r: FastifyRequest,
      target: string,
      kind: string,
      data: unknown,
    ) {
      await ctx.c.query(
        "INSERT INTO organogram_journal(organization_id,actor_id,kind,data) VALUES($1,$2,$3,$4)",
        [ctx.org.id, ctx.member.id, kind, JSON.stringify(data)],
      );
      await core.changed(ctx, r, target, kind);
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
        ON o.organization_id=p.organization_id AND o.position_id=p.id AND o.ends_at IS NULL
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
    app.get(root, (r) =>
      core.tenant(r, false, async (ctx) => {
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
            const seats = (await values(
              ctx,
              "SELECT id,label,unit_id,profile_id,reports_to,head FROM organogram_positions WHERE organization_id=$1",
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
    app.post(root + "/positions/:itemId/occupancy", (r) =>
      core.tenant(r, manage, async (ctx) => {
        await assertRevision(ctx, r);
        const rid = entityId(r),
          { memberId } = input(occupationInput, r.body);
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
        const [current] = await values(
          ctx,
          "SELECT member_id FROM organogram_occupancies WHERE organization_id=$1 AND position_id=$2 AND ends_at IS NULL",
          [rid],
        );
        if ((current?.memberId ?? null) === memberId)
          return { id: rid, memberId };
        await ctx.c.query(
          "UPDATE organogram_occupancies SET ends_at=now() WHERE organization_id=$1 AND position_id=$2 AND ends_at IS NULL",
          [ctx.org.id, rid],
        );
        if (memberId)
          await ctx.c.query(
            "INSERT INTO organogram_occupancies(organization_id,id,position_id,member_id) VALUES($1,$2,$3,$4)",
            [ctx.org.id, uuid(), rid, memberId],
          );
        await change(ctx, r, rid, "organogram.occupancy.changed", {
          before: current?.memberId ?? null,
          after: memberId,
        });
        return { id: rid, memberId };
      }),
    );
    app.post(root + "/positions/:itemId/transfer", (r) =>
      core.tenant(r, manage, async (ctx) => {
        await assertRevision(ctx, r);
        const target = entityId(r);
        const { source } = input(z.strictObject({ source: ref }), r.body);
        if (source === target) fail(422, "DOMAIN_INVARIANT");
        const [from] = await values(
          ctx,
          `SELECT o.member_id FROM organogram_occupancies o JOIN members m
        ON m.organization_id=o.organization_id AND m.id=o.member_id AND m.status='ACTIVE'
        WHERE o.organization_id=$1 AND o.position_id=$2 AND o.ends_at IS NULL`,
          [source],
        );
        const [to] = await values(
          ctx,
          `SELECT p.id,o.member_id FROM organogram_positions p LEFT JOIN organogram_occupancies o
        ON o.organization_id=p.organization_id AND o.position_id=p.id AND o.ends_at IS NULL
        WHERE p.organization_id=$1 AND p.id=$2`,
          [target],
        );
        if (!from || !to) fail(404, "RESOURCE_NOT_FOUND");
        if (to.memberId) fail(409, "STATE_CONFLICT");
        await ctx.c.query(
          "UPDATE organogram_occupancies SET ends_at=now() WHERE organization_id=$1 AND position_id=$2 AND ends_at IS NULL",
          [ctx.org.id, source],
        );
        await ctx.c.query(
          "INSERT INTO organogram_occupancies(organization_id,id,position_id,member_id) VALUES($1,$2,$3,$4)",
          [ctx.org.id, uuid(), target, from.memberId],
        );
        await change(ctx, r, target, "organogram.occupancy.transferred", {
          from: source,
          to: target,
          memberId: from.memberId,
        });
        return { id: target, memberId: from.memberId };
      }),
    );
    app.get(root + "/captures", (r) =>
      core.tenant(r, false, async (ctx) => {
        regular(ctx);
        return {
          items: await values(
            ctx,
            "SELECT id,label,captured_at FROM organogram_captures WHERE organization_id=$1 ORDER BY captured_at DESC LIMIT 100",
          ),
        };
      }),
    );
    app.get(root + "/captures/:itemId", (r) =>
      core.tenant(r, false, async (ctx) => {
        regular(ctx);
        const [row] = await values(
          ctx,
          "SELECT id,label,captured_at,data FROM organogram_captures WHERE organization_id=$1 AND id=$2",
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
    app.post(root + "/imports", (r) =>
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
        const draft = { ...plan(rows), originalRows: rows, suggestions },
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
    app.patch(root + "/imports/:itemId", (r) =>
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
          "SELECT stage,version,plan,source_rows FROM organogram_imports WHERE organization_id=$1 AND id=$2",
          [rid],
        );
        if (!row) fail(404, "RESOURCE_NOT_FOUND");
        version(r, row.version);
        if (row.stage !== "DRAFT") fail(409, "STATE_CONFLICT");
        const draft = {
          ...plan(rows),
          originalRows: row.plan.originalRows ?? row.sourceRows,
          suggestions: row.plan.suggestions ?? [],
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
          const rid = entityId(r);
          const [row] = await values(
            ctx,
            "SELECT stage,version,base_revision,plan FROM organogram_imports WHERE organization_id=$1 AND id=$2",
            [rid],
          );
          if (!row) fail(404, "RESOURCE_NOT_FOUND");
          if (row.stage === "PUBLISHED") return { id: rid, stage: row.stage };
          version(r, row.version);
          if (row.baseRevision !== (await revision(ctx)))
            fail(409, "IMPORT_PREVIEW_STALE");
          await publishDraft(ctx, rid, row.plan, options.readProfile);
          return { id: rid, stage: "PUBLISHED" };
        },
      ),
    );
  };
}
