import { createHash, randomBytes } from "node:crypto";
import * as Y from "yjs";
import {
  baseSnapshot,
  type SiteSettings,
} from "../../../packages/content/base-site.js";
import type { Ctx } from "../../src/runtime.js";
import { isPositionCatalogPage } from "./position-catalog.js";
import { visibleRoomAudience } from "./room-search.js";

type Page = {
  id: string;
  parent_id: string | null;
  title: string;
  blocked: boolean;
  descendants_blocked: boolean;
  revision: string;
  token: string | null;
  inherited_from: string | null;
  tree_enabled: boolean;
  settings: SiteSettings | null;
  navigation_parent: string | null;
  version: number | null;
};

async function pages(ctx: Ctx) {
  const { rows } = await ctx.c.query<Page>(
    `SELECT r.id,r.parent_id,r.title,r.site_blocked AS blocked,r.descendants_blocked,r.xmin::text AS revision,
 s.token,s.inherited_from,s.tree_enabled,s.settings,s.navigation_parent,s.version
 FROM collaboration_rooms r LEFT JOIN collaboration_base_sites s ON s.organization_id=r.organization_id AND s.room_id=r.id
 WHERE r.organization_id=$1 AND r.kind='page' AND NOT r.archived AND r.personal_owner_id IS NULL AND ${visibleRoomAudience}
 ORDER BY r.title,r.id`,
    [ctx.org.id],
  );
  const children = new Map<string, Page[]>(),
    byId = new Map(rows.map((p) => [p.id, p]));
  for (const p of rows) {
    if (p.id[14] === "8" && isPositionCatalogPage(ctx.org.id, p.id))
      p.blocked = true;
    if (p.parent_id) {
      const list = children.get(p.parent_id) ?? [];
      list.push(p);
      children.set(p.parent_id, list);
    }
  }
  return { rows, children, byId };
}

// Only a matching review can extend the audience of existing descendants.
export async function treePreview(ctx: Ctx, id: string) {
  const { children, byId } = await pages(ctx);
  const root = byId.get(id);
  const items: {
    title: string;
    depth: number;
    status: "private" | "independent" | "included";
  }[] = [];
  const digest = createHash("sha256");
  digest.update(JSON.stringify([id, root?.descendants_blocked]));
  function visit(
    parent: string,
    depth: number,
    restricted: boolean,
    independent: boolean,
  ) {
    for (const page of children.get(parent) ?? []) {
      const own = !!page.token && !page.inherited_from;
      const status =
        restricted || page.blocked
          ? "private"
          : own || (independent && page.token)
            ? "independent"
            : "included";
      items.push({ title: page.title, depth, status });
      digest.update(
        JSON.stringify([page.id, parent, page.revision, page.version, status]),
      );
      visit(
        page.id,
        depth + 1,
        restricted || page.descendants_blocked,
        independent || own,
      );
    }
  }
  visit(id, 0, !!root?.descendants_blocked, false);
  return { items, revision: digest.digest("hex") };
}

async function project(ctx: Ctx, page: Page) {
  const { rows } = await ctx.c.query<{ snapshot: Buffer | null }>(
    "SELECT snapshot FROM collaboration_rooms WHERE organization_id=$1 AND id=$2",
    [ctx.org.id, page.id],
  );
  const doc = new Y.Doc();
  try {
    if (rows[0]?.snapshot) Y.applyUpdate(doc, rows[0].snapshot);
    return baseSnapshot(doc, page.title);
  } finally {
    doc.destroy();
  }
}

export async function syncSiteTree(ctx: Ctx, reviewed?: string) {
  const changes = (
    await ctx.c.query<{ changes: string }>(
      "SELECT current_setting('orgmap.site_changes',true) AS changes",
    )
  ).rows[0]?.changes;
  if (!changes && !reviewed) return;
  const attached = new Set<string>(),
    edited = new Set<string>();
  for (const pair of changes?.split(",") ?? []) {
    const [kind, id] = pair.split(":");
    if (kind === "attach") attached.add(id);
    if (kind === "content") edited.add(id);
  }
  if (changes)
    await ctx.c.query("SELECT set_config('orgmap.site_changes','',true)");
  const org = ctx.org.id;
  if (
    !reviewed &&
    !(
      await ctx.c.query(
        "SELECT 1 FROM collaboration_base_sites WHERE organization_id=$1 AND token IS NOT NULL AND tree_enabled LIMIT 1",
        [org],
      )
    ).rowCount
  )
    return;
  const { rows, children, byId } = await pages(ctx);
  async function visit(
    p: Page,
    source: Page | undefined,
    parent: string | null,
    include: boolean,
    blocked: boolean,
  ) {
    const own = !!p.token && !p.inherited_from;
    const eligible = !blocked && !p.blocked;
    const attach = include || attached.has(p.id) || p.id === reviewed;
    if (eligible && source && !own && (attach || p.token)) {
      if (
        !p.token ||
        edited.has(p.id) ||
        attach ||
        p.inherited_from !== source.id
      ) {
        const token = p.token || randomBytes(32).toString("base64url");
        const snapshot = await project(ctx, p);
        const settings = { ...source.settings!, template: false, embed: false };
        await ctx.c.query(
          `INSERT INTO collaboration_base_sites AS s (organization_id,room_id,version,token,snapshot,settings,inherited_from,navigation_parent)
       VALUES ($1,$2,1,$3,$4,$5,$6,$7) ON CONFLICT(organization_id,room_id) DO UPDATE
       SET version=s.version+1,token=EXCLUDED.token,snapshot=EXCLUDED.snapshot,settings=EXCLUDED.settings,
       inherited_from=EXCLUDED.inherited_from,navigation_parent=EXCLUDED.navigation_parent,tree_enabled=false
       WHERE s.token IS NULL OR s.inherited_from IS NOT NULL`,
          [org, p.id, token, snapshot, settings, source.id, parent],
        );
        p.token = token;
        p.navigation_parent = parent;
      }
    }
    const active = eligible && !!p.token && (own || !!source);
    if (active && p.navigation_parent !== parent)
      await ctx.c.query(
        "UPDATE collaboration_base_sites SET navigation_parent=$3 WHERE organization_id=$1 AND room_id=$2",
        [org, p.id, parent],
      );
    const next = own && p.tree_enabled ? p : source;
    for (const child of children.get(p.id) ?? [])
      await visit(
        child,
        next,
        next ? (active ? p.id : parent) : null,
        attach,
        blocked || p.descendants_blocked,
      );
  }
  for (const p of rows)
    if (!p.parent_id || !byId.has(p.parent_id))
      await visit(p, undefined, null, false, false);
}
