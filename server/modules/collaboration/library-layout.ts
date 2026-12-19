import { createHash } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { uuid } from "../../../packages/content/collection-data.js";
import { body, fail, id } from "../../src/core.js";
import type { Ctx, ModuleRuntime, TenantOptions } from "../../src/runtime.js";

type Link = { id: string; icon: string };
type Section = {
  favorite?: boolean;
  parentId?: string;
  id: string;
  label: string;
  links: Link[];
  folded?: boolean;
  color?: string;
};
type Layout = {
  active: string;
  compact: boolean;
  books: { id: string; label: string; sections: Section[] }[];
};
function object(v: unknown, keys: string[]): v is Record<string, unknown> {
  return (
    !!v &&
    typeof v === "object" &&
    !Array.isArray(v) &&
    Object.keys(v).every((k) => keys.includes(k))
  );
}
function key(v: unknown): v is string {
  return typeof v === "string" && uuid.test(v) && v === v.toLowerCase();
}
function label(v: unknown) {
  return (
    typeof v === "string" &&
    v.trim() === v &&
    v.length > 0 &&
    v.length <= 60 &&
    !/[\x00-\x1f]/.test(v)
  );
}
export function validLibrary(v: unknown): v is Layout {
  if (
    !object(v, ["active", "compact", "books"]) ||
    typeof v.compact !== "boolean" ||
    typeof v.active !== "string" ||
    !Array.isArray(v.books) ||
    v.books.length > 40
  )
    return false;
  const books = new Set<string>(),
    sections = new Set<string>();
  let links = 0;
  for (const b of v.books) {
    if (
      !object(b, ["id", "label", "sections"]) ||
      !(b.id === "home" || key(b.id)) ||
      books.has(b.id) ||
      !label(b.label) ||
      !Array.isArray(b.sections)
    )
      return false;
    books.add(b.id);
    const parents = new Map<string, string>();
    if (b.sections.length + sections.size > 240) return false;
    for (const s of b.sections) {
      if (
        !object(s, [
          "id",
          "label",
          "links",
          "folded",
          "favorite",
          "color",
          "parentId",
        ]) ||
        !key(s.id) ||
        sections.has(s.id) ||
        !label(s.label) ||
        !Array.isArray(s.links) ||
        (s.favorite !== undefined && typeof s.favorite !== "boolean") ||
        (s.folded !== undefined && typeof s.folded !== "boolean") ||
        (s.color !== undefined &&
          (typeof s.color !== "string" ||
            !["default", "accent", "blue", "green", "amber", "red"].includes(
              s.color,
            )))
      )
        return false;
      if (s.parentId !== undefined && !key(s.parentId)) return false;
      parents.set(s.id, s.parentId ?? "");
      sections.add(s.id);
      const seen = new Set<string>();
      for (const l of s.links) {
        if (
          !object(l, ["id", "icon"]) ||
          !key(l.id) ||
          seen.has(l.id) ||
          typeof l.icon !== "string" ||
          ![
            "page",
            "channel",
            "board",
            "star",
            "flag",
            "compass",
            "book",
          ].includes(l.icon)
        )
          return false;
        seen.add(l.id);
        links++;
      }
    }
    // Each ancestry chain terminates at a root in this same personal library.
    for (const start of parents.keys()) {
      const path = new Set<string>();
      for (let id = start; id; id = parents.get(id)!) {
        if (path.has(id) || !parents.has(id)) return false;
        path.add(id);
      }
    }
  }
  return (
    books.has("home") &&
    books.has(v.active) &&
    sections.size <= 240 &&
    links <= 1800
  );
}
function sections(layout?: Layout) {
  return layout?.books.flatMap((b) => b.sections) ?? [];
}
// A hidden shortcut can become visible again without a layout version change.
function visibilityOf(layout: Layout | undefined, allowed: Set<string>) {
  const visible = new Set(
    sections(layout)
      .flatMap((s) => s.links.map((l) => l.id))
      .filter((id) => allowed.has(id)),
  );
  return createHash("sha256")
    .update([...visible].sort().join(","))
    .digest("hex");
}
async function permitted(
  ctx: Ctx,
  scope: string,
  ...layouts: (Layout | undefined)[]
) {
  const ids = [
    ...new Set(
      layouts.flatMap((l) =>
        sections(l).flatMap((s) => s.links.map((link) => link.id)),
      ),
    ),
  ];
  if (!ids.length) return new Set<string>();
  const { rows } = await ctx.c.query<{ id: string }>(
    `SELECT r.id FROM collaboration_rooms r JOIN collaboration_settings s ON s.organization_id=r.organization_id
 WHERE r.organization_id=$1 AND r.id=ANY($2::uuid[]) AND NOT r.archived
 AND (r.personal_owner_id IS NULL OR r.personal_owner_id=$3)
 AND ($4::uuid IS NULL OR r.circle_id=$4)
 AND CASE r.kind WHEN 'page' THEN 'pages' WHEN 'board' THEN 'boards' WHEN 'channel' THEN 'chat' END = ANY(s.enabled)`,
    [ctx.org.id, ids, ctx.member.id, scope === "all" ? null : scope],
  );
  return new Set(rows.map((row) => row.id));
}
export function registerLibraryLayout(
  app: FastifyInstance,
  core: ModuleRuntime,
  base: string,
  scope: (mode: "read" | "write") => TenantOptions,
) {
  const route = base + "/library-layout/:scope";
  function target(params: unknown) {
    const value = (params as { scope: string }).scope;
    return value === "all" ? value : id(value).toLowerCase();
  }
  async function access(ctx: Ctx, key: string) {
    if (key !== "all") {
      const port = core.foundationStructure();
      if (!port?.readStructureEntity) return fail(404, "RESOURCE_NOT_FOUND");
      await port.readStructureEntity(ctx, key, "CIRCLE");
    }
    const { rows } = await ctx.c.query<{ available: boolean }>(
      `SELECT to_regclass('public.collaboration_library_layouts') IS NOT NULL AS available FROM collaboration_settings WHERE organization_id=$1 AND 'pages'=ANY(enabled)`,
      [ctx.org.id],
    );
    if (!rows.length) return fail(403, "MODULE_DISABLED");
    return rows[0].available;
  }
  async function read(ctx: Ctx, k: string) {
    const { rows } = await ctx.c.query<{ version: number; layout: Layout }>(
      "SELECT version,layout FROM collaboration_library_layouts WHERE organization_id=$1 AND member_id=$2 AND context_key=$3",
      [ctx.org.id, ctx.member.id, k],
    );
    return rows[0] ?? { version: 0, layout: undefined };
  }
  app.get(route, (r) =>
    core.tenant(r, scope("read"), async (ctx) => {
      const k = target(r.params);
      if (!(await access(ctx, k))) return { available: false };
      const { layout, version } = await read(ctx, k);
      const allowed = await permitted(ctx, k, layout);
      for (const s of sections(layout))
        s.links = s.links.filter((l) => allowed.has(l.id));
      return {
        available: true,
        version,
        visibility: visibilityOf(layout, allowed),
        layout: layout ?? null,
      };
    }),
  );
  // An advisory wake-up carries no layout. Waiting never holds a database client.
  const watchers = new Map<string, Set<() => void>>();
  const watchKey = (ctx: Ctx, k: string) =>
    [ctx.org.id, ctx.member.id, k].join("/");
  app.get(route + "/changes", async (r, reply) => {
    const k = target(r.params);
    const { since } = r.query as { since?: string };
    if (typeof since !== "string" || !/^\d{1,10}$/.test(since))
      return fail(400, "INVALID_REQUEST");
    let wake!: () => void;
    const signal = new Promise<void>((resolve) => {
      wake = resolve;
    });
    let key = "";
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const check = () =>
      core.tenant(r, scope("read"), async (ctx) => {
        if (!(await access(ctx, k))) return fail(404, "RESOURCE_NOT_FOUND");
        if (!key) {
          key = watchKey(ctx, k);
          const set = watchers.get(key) ?? new Set<() => void>();
          if (set.size >= 8) return fail(429, "RATE_LIMITED");
          set.add(wake);
          watchers.set(key, set);
        }
        const { rows } = await ctx.c.query<{ version: number }>(
          "SELECT version FROM collaboration_library_layouts WHERE organization_id=$1 AND member_id=$2 AND context_key=$3",
          [ctx.org.id, ctx.member.id, k],
        );
        return { changed: (rows[0]?.version ?? 0) !== Number(since) };
      });
    reply.raw.once("close", wake);
    try {
      const first = await check();
      if (first.data.changed || reply.raw.destroyed) return first;
      // Another API process cannot wake this in-memory listener. Revalidate the
      // cursor between sleeps, keeping one HTTP request and no open transaction.
      for (let round = 1; round <= 5; round++) {
        const notified = await Promise.race([
          signal.then(() => true),
          new Promise<false>((resolve) => {
            timeout = setTimeout(() => resolve(false), 5000);
          }),
        ]);
        clearTimeout(timeout);
        if (reply.raw.destroyed) return first;
        const latest = await check();
        if (latest.data.changed || notified || round === 5) return latest;
      }
      return first;
    } finally {
      clearTimeout(timeout);
      reply.raw.off("close", wake);
      const set = watchers.get(key);
      set?.delete(wake);
      if (!set?.size) watchers.delete(key);
    }
  });
  app.post(route, { bodyLimit: 262144 }, async (r) => {
    const k = target(r.params);
    const guard = scope("write");
    guard.beforeReplay = async (ctx) => {
      if (!(await access(ctx, k))) fail(404, "RESOURCE_NOT_FOUND");
    };
    let key = "";
    const response = await core.tenant(r, guard, async (ctx) => {
      key = watchKey(ctx, k);
      if (!(await access(ctx, k))) return fail(404, "RESOURCE_NOT_FOUND");
      const { version, layout, visibility } = structuredClone(
        body(r, ["version", "layout", "visibility"]),
      );
      if (
        !Number.isSafeInteger(version) ||
        version < 0 ||
        !validLibrary(layout)
      )
        return fail(400, "INVALID_REQUEST");
      const previous = await read(ctx, k);
      if (previous.version !== version) return fail(409, "VERSION_CONFLICT");
      const allowed = await permitted(ctx, k, layout, previous.layout);
      if (version > 0 && visibility !== visibilityOf(previous.layout, allowed))
        return fail(409, "VERSION_CONFLICT");
      const old = new Map(sections(previous.layout).map((s) => [s.id, s]));
      for (const s of sections(layout)) {
        if (s.links.some((l) => !allowed.has(l.id)))
          return fail(404, "RESOURCE_NOT_FOUND");
        // Invisible shortcuts never reach the client. Preserve them in surviving sections.
        old.get(s.id)?.links.forEach((l, i) => {
          if (!allowed.has(l.id)) s.links.splice(i, 0, l);
        });
      }
      if (
        !validLibrary(layout) ||
        Buffer.byteLength(JSON.stringify(layout)) > 220000
      )
        return fail(400, "INVALID_REQUEST");
      const keys = [ctx.org.id, ctx.member.id, k, layout];
      const result =
        version === 0
          ? await ctx.c.query(
              "INSERT INTO collaboration_library_layouts(organization_id,member_id,context_key,layout) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING",
              keys,
            )
          : await ctx.c.query(
              "UPDATE collaboration_library_layouts SET layout=$4,version=version+1 WHERE organization_id=$1 AND member_id=$2 AND context_key=$3 AND version=$5",
              [...keys, version],
            );
      if (result.rowCount !== 1) return fail(409, "VERSION_CONFLICT");
      return {
        version: version + 1,
        visibility: visibilityOf(layout, allowed),
      };
    });
    for (const wake of watchers.get(key) ?? []) wake();
    return response;
  });
}
