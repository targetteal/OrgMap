import { treePreview, syncSiteTree } from "./site-tree.js";
import { randomBytes } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { FastifyInstance, FastifyRequest } from "fastify";
import * as Y from "yjs";
import {
  baseSnapshot,
  renderBaseSite,
  validSiteSettings,
  type BaseSite,
  type SiteNavigation,
  type BaseSnapshot,
} from "../../../packages/content/base-site.js";
import { body, fail, id } from "../../src/core.js";
import { pool } from "../../src/db.js";
import type { Ctx, ModuleRuntime, TenantOptions } from "../../src/runtime.js";
import { isPositionCatalogPage } from "./position-catalog.js";
import { visibleRoomAudience } from "./room-search.js";

type Room = { kind: string; personal: boolean };
type Published = Pick<BaseSite, "settings" | "snapshot"> & {
  navigation?: SiteNavigation;
};
const tokenFormat = /^[A-Za-z0-9_-]{43}$/;
const MiB = 1024 * 1024;

async function published(token: string): Promise<Published | null> {
  const { rows } = await pool.query<{ site: Published | null }>(
    "SELECT collaboration_read_site_tree($1) AS site",
    [token],
  );
  return rows[0]?.site ?? null;
}

export function registerPublicBaseSites(
  app: FastifyInstance,
  load = published,
) {
  async function read(request: FastifyRequest) {
    const { token } = request.params as { token: string };
    const site = tokenFormat.test(token) ? await load(token) : null;
    return { token, site };
  }
  app.get("/api/v1/public/bases/:token", async (request, reply) => {
    reply
      .header("Cache-Control", "no-store")
      .header("X-Robots-Tag", "noindex, nofollow");
    const { site } = await read(request);
    if (!site?.settings.template) return fail(404, "RESOURCE_NOT_FOUND");
    return { data: { snapshot: site.snapshot, settings: site.settings } };
  });
  for (const embed of [false, true]) {
    app.get(
      "/public/bases/:token" + (embed ? "/embed" : ""),
      async (request, reply) => {
        reply
          .type("text/html; charset=utf-8")
          .header("Cache-Control", "no-store")
          .header("X-Content-Type-Options", "nosniff")
          .header("Referrer-Policy", "no-referrer");
        const { token, site } = await read(request);
        const frame = embed && site?.settings.embed ? "*" : "'none'";
        reply.header(
          "Content-Security-Policy",
          "default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors " +
            frame,
        );
        if (embed || !site?.settings.index)
          reply.header("X-Robots-Tag", "noindex, nofollow");
        if (!site || (embed && !site.settings.embed))
          return reply
            .code(404)
            .send(
              '<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Página indisponível</title><main><h1>Página indisponível</h1><p>Este endereço não está ativo.</p></main></html>',
            );
        return renderBaseSite(
          site.snapshot,
          site.settings,
          token,
          site.navigation,
        );
      },
    );
  }
}

async function currentSite(ctx: Ctx, roomId: string) {
  const { rows } = await ctx.c.query<BaseSite>(
    "SELECT version,token,snapshot,settings,(token IS NOT NULL AND inherited_from IS NOT NULL) AS inherited FROM collaboration_base_sites WHERE organization_id=$1 AND room_id=$2",
    [ctx.org.id, roomId],
  );
  return rows[0] ?? null;
}

// Rebuild the exact public projection from the saved room under the tenant lock.
// Client JSON is a review assertion, never the document served to visitors.
export function reviewedSnapshot(
  source: Buffer | null,
  title: string,
  review: unknown,
  hasPages = false,
): BaseSnapshot {
  const doc = new Y.Doc();
  try {
    if (source) Y.applyUpdate(doc, source);
    const snapshot = baseSnapshot(doc, title);
    if (!isDeepStrictEqual(review, snapshot))
      return fail(409, "PREVIEW_REVISION_CONFLICT");
    if (
      (!snapshot.blocks.length && !hasPages) ||
      Buffer.byteLength(JSON.stringify(snapshot)) > 5 * MiB
    )
      return fail(422, "DOMAIN_INVARIANT");
    return snapshot;
  } finally {
    doc.destroy();
  }
}

export function registerBaseSites(
  app: FastifyInstance,
  core: ModuleRuntime,
  base: string,
  scope: (mode: TenantOptions["mode"], owner?: boolean) => TenantOptions,
  room: (ctx: Ctx, roomId: string) => Promise<Room>,
) {
  registerPublicBaseSites(app);
  const path = base + "/rooms/:roomId/site";
  const roomIdOf = (r: FastifyRequest) =>
    id((r.params as { roomId: string }).roomId).toLowerCase();
  async function access(ctx: Ctx, roomId: string) {
    const current = await room(ctx, roomId);
    if (
      current.kind !== "page" ||
      current.personal ||
      isPositionCatalogPage(ctx.org.id, roomId)
    )
      return { allowed: false, policy: null };
    const policy = (
      await ctx.c.query<{
        blocked: boolean;
        descendants: boolean;
        inherited: boolean;
        version: number;
      }>(
        `SELECT site_blocked AS blocked, descendants_blocked AS descendants,
        collaboration_site_inherited(organization_id,id) AS inherited, site_policy_version AS version
       FROM collaboration_rooms WHERE organization_id=$1 AND id=$2`,
        [ctx.org.id, roomId],
      )
    ).rows[0];
    if (!policy) return fail(404, "RESOURCE_NOT_FOUND");
    return {
      allowed: !policy.blocked && !policy.inherited,
      policy: { ...policy, canManage: ctx.member.org_role === "OWNER" },
    };
  }
  async function state(ctx: Ctx, roomId: string) {
    const result = await access(ctx, roomId);
    return {
      ...result,
      tree: result.allowed ? await treePreview(ctx, roomId) : null,
      site: result.allowed ? await currentSite(ctx, roomId) : null,
    };
  }
  app.get(path, (request, reply) => {
    reply.header("Cache-Control", "no-store");
    return core.tenant(request, scope("read"), (ctx) =>
      state(ctx, roomIdOf(request)),
    );
  });
  app.post(path + "/policy", { bodyLimit: 1024 }, (request, reply) => {
    reply.header("Cache-Control", "no-store");
    const roomId = roomIdOf(request);
    const guard = scope("write", true);
    guard.beforeReplay = async (ctx, prior) => {
      const current = await access(ctx, roomId);
      if (!current.policy?.canManage) return fail(403, "ACTION_DENIED");
      if (current.policy.version !== prior.version)
        return fail(409, "VERSION_CONFLICT");
    };
    return core.tenant(request, guard, async (ctx) => {
      if (!(await access(ctx, roomId)).policy?.canManage)
        return fail(403, "ACTION_DENIED");
      const input = body(request, ["blocked", "descendants", "version"]);
      if (
        typeof input.blocked !== "boolean" ||
        typeof input.descendants !== "boolean" ||
        !Number.isSafeInteger(input.version)
      )
        return fail(400, "INVALID_REQUEST");
      const { rows } = await ctx.c.query<{ version: number }>(
        `UPDATE collaboration_rooms SET site_blocked=$3,descendants_blocked=$4
         WHERE organization_id=$1 AND id=$2 AND site_policy_version=$5 RETURNING site_policy_version AS version`,
        [ctx.org.id, roomId, input.blocked, input.descendants, input.version],
      );
      if (!rows[0]) return fail(409, "VERSION_CONFLICT");
      await core.changed(ctx, request, roomId, "BaseSitePolicyChanged");
      return rows[0];
    });
  });
  app.get(base + "/sites", (request, reply) => {
    reply.header("Cache-Control", "no-store");
    return core.tenant(request, scope("read"), async (ctx) => {
      const { rows } = await ctx.c.query<{
        id: string;
        title: string;
        token: string;
      }>(
        `SELECT r.id,r.title,s.token FROM collaboration_base_sites s
         JOIN collaboration_rooms r ON r.organization_id=s.organization_id AND r.id=s.room_id
         WHERE s.organization_id=$1 AND s.token IS NOT NULL AND ${visibleRoomAudience}
         ORDER BY r.title,r.id`,
        [ctx.org.id],
      );
      return {
        items: rows.filter((r) => !isPositionCatalogPage(ctx.org.id, r.id)),
      };
    });
  });

  for (const revoke of [false, true]) {
    app.post(
      path + (revoke ? "/revoke" : ""),
      { bodyLimit: revoke ? 1024 : 6 * MiB },
      async (request, reply) => {
        reply.header("Cache-Control", "no-store");
        const roomId = roomIdOf(request);
        const guard = scope("write");
        guard.beforeReplay = async (ctx, prior) => {
          if (!(await access(ctx, roomId)).allowed)
            return fail(403, "ACTION_DENIED");
          if ((await currentSite(ctx, roomId))?.version !== prior.site?.version)
            return fail(409, "VERSION_CONFLICT");
        };
        return core.tenant(request, guard, async (ctx) => {
          if (!(await access(ctx, roomId)).allowed)
            return fail(403, "ACTION_DENIED");
          const input = body(
            request,
            revoke
              ? ["version"]
              : ["version", "settings", "rotate", "snapshot", "treeRevision"],
          );
          if (!Number.isSafeInteger(input.version) || input.version < 0)
            return fail(400, "INVALID_REQUEST");
          const prior = await currentSite(ctx, roomId);
          if ((prior?.version ?? 0) !== input.version)
            return fail(409, "VERSION_CONFLICT");
          const ids = [ctx.org.id, roomId];
          if (revoke) {
            if (!prior?.token) return fail(409, "VERSION_CONFLICT");
            const { rows } = await ctx.c.query<BaseSite>(
              `UPDATE collaboration_base_sites SET token=NULL,version=version+1
             WHERE organization_id=$1 AND room_id=$2 AND version=$3
             RETURNING version,token,snapshot,settings`,
              [...ids, input.version],
            );
            if (!rows[0]) return fail(409, "VERSION_CONFLICT");
            await core.changed(ctx, request, roomId, "BaseSiteRevoked");
            return { site: rows[0] };
          }
          if (
            !validSiteSettings(input.settings) ||
            typeof input.rotate !== "boolean"
          )
            return fail(400, "INVALID_REQUEST");
          const source = (
            await ctx.c.query<{
              snapshot: Buffer | null;
              title: string;
            }>(
              `SELECT snapshot,title FROM collaboration_rooms
           WHERE organization_id=$1 AND id=$2 AND kind='page' AND NOT archived AND personal_owner_id IS NULL
           FOR UPDATE`,
              ids,
            )
          ).rows[0];
          if (!source) return fail(403, "ACTION_DENIED");
          const tree = await treePreview(ctx, roomId);
          if (input.treeRevision !== tree.revision)
            return fail(409, "PREVIEW_REVISION_CONFLICT");
          const snapshot = reviewedSnapshot(
            source.snapshot,
            source.title,
            input.snapshot,
            tree.items.some((i) => i.status !== "private"),
          );
          const token =
            prior?.token && !input.rotate
              ? prior.token
              : randomBytes(32).toString("base64url");
          const { rows } = await ctx.c.query<BaseSite>(
            `INSERT INTO collaboration_base_sites AS p (organization_id,room_id,version,token,snapshot,settings,tree_enabled)
           VALUES ($1,$2,1,$3,$4,$5,true)
           ON CONFLICT (organization_id,room_id) DO UPDATE
           SET tree_enabled=true,inherited_from=NULL,version=p.version+1,token=EXCLUDED.token,snapshot=EXCLUDED.snapshot,settings=EXCLUDED.settings
           WHERE p.version=$6 RETURNING version,token,snapshot,settings`,
            [...ids, token, snapshot, input.settings, input.version],
          );
          if (!rows[0]) return fail(409, "VERSION_CONFLICT");
          await syncSiteTree(ctx, roomId);
          await core.changed(ctx, request, roomId, "BaseSitePublished");
          return { site: rows[0] };
        });
      },
    );
  }
}
