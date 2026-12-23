import {syncSiteTree} from "./site-tree.js";
import { registerBaseSites } from "./base-sites.js";
import {createPositionCatalogPort,isPositionCatalogPage,type PositionCatalogPort} from "./position-catalog.js";
import { registerPageInvites } from "./page-invites.js";
import { registerDateReminders, type DateReminderPort } from "./date-reminders.js";
import { registerAutomationDataRoutes } from "./automation-data-routes.js";
import { registerAutomations, type AutomationDeliveryPort } from "./automations.js";
import { registerAutomationDestinations, type AutomationDestinationsPort } from "./automation-destinations.js";
import { registerProtectedRows } from "./protected-rows.js";
import { registerCollectionForm } from "./collection-form.js";
import { summarizePage } from "../../../packages/content/page-preview.js";
import { registerDrawing } from "./drawing.js";
import { fluxerEvents } from "./fluxer-events.js";
import { roomNotice } from "./room-notifications.js";
import { currentFixedFluxerViewer, prepareFixedFluxerAuthorization, prepareFluxerCatalog, type FluxerBridge } from "./fluxer-bridge.js";
import type { FluxerAdminClient } from "./fluxer-admin-client.js";
import {
  ensureOrganizationGuild,
  prepareMultiOrgFluxerCatalog,
  syncOrganizationCircleCategories,
} from "./fluxer-provisioner.js";
import { registerMultiOrgFluxerSpaces } from "./fluxer-multi-org-spaces.js";
import { registerMultiOrgFluxerBots } from "./fluxer-multi-org-bots.js";
import { trackRecordProperties } from "./record-properties.js";
import { activeRecord, registerRecordPages, resolveRecordDocument } from "./record-pages.js";
import { creation, registerChannelPolicy } from "./channel-policy.js";
import { visibleRoomAudience } from "./room-search.js";
import { readArchivedMessages } from "./archived-messages.js";
import { tableScope,readPreferences,updatePreferences } from "./table-preferences.js";
import { conversationNote } from "./conversation-note.js";
import { channelReturn } from "../../../packages/contracts/channel-link.js";
import {captureMessages} from "./message-page.js";
import {pagePreviews} from "./page-previews.js";
import { recordSearch } from "./record-search.js";
import { pageSearch } from "./page-search.js";
import { relationDirectory } from "./relation-directory.js";
import { registerWorkshopRounds } from "./workshop-rounds.js";
import { registerAgentJobs } from "./agent-jobs.js";
import type { AgentDirectory } from "./agent-directory.js";
import { createBoardPage } from "./board-page.js";
import {changePresentation} from "./presentation-command.js";
import {backlinks, connections, connectionRevision, pageCitesChannel} from "./backlinks.js";
import { createHash } from "node:crypto";
import type { FastifyRequest } from "fastify";
import { body, fail, Failure, id, text, uuid } from "../../src/core.js";
import type {
  Ctx,
  ModuleRuntime,
  OrgMapModule,
  TenantOptions,
} from "../../src/runtime.js";
import { maxEncodedUpdateLength, mergeSnapshot } from "./documents.js";
import { registerLive } from "./live.js";
import { registerAssistants } from "./assistants.js";

import {
  collaborationPlugins as modules,
  roomPlugin as kinds,
  type RoomKind as Kind,
  type CollaborationPlugin as Module,
} from "../../../packages/contracts/collaboration.js";

type Room = {
  page_locked: boolean;
  protection_revision: number;
  id: string;
  kind: Kind;
  title: string;
  forum: boolean;
  sidebar_card: boolean;
  archived: boolean;
  created_at: Date;
  page_edited_at: Date | null;
  parent_id: string | null;
  circle_id: string | null;
  personal: boolean;
};

function roomView({
  created_at,
  page_edited_at,
  page_locked,
  protection_revision,
  forum,
  sidebar_card,
  id,
  kind,
  title,
  personal,
  parent_id,
  circle_id,
}: Room) {
  return {
    id,
    kind,
    title,
    personal,
    ...(page_locked ? { locked:true } : {}),
    ...(protection_revision ? { protectionRevision: protection_revision } : {}),
    ...(forum ? { forum: true } : {}),
    ...(sidebar_card ? { sidebarCard: true } : {}),
    ...(kind === "page" ? {
      supportsPageProperties: true, pageStudio: true, studioV2: true, inlineReview:true,
      createdAt: created_at.toISOString(),
      ...(page_edited_at ? { pageEditedAt: page_edited_at.toISOString() } : {}),
    } : {}),
    parentId: parent_id,
    circleId: circle_id,
  };
}

function readKind(value: unknown): Kind {
  if (typeof value === "string" && Object.hasOwn(kinds, value))
    return value as Kind;
  return fail(400, "INVALID_REQUEST");
}

function roomTitle(value: unknown) {
  const title = text(value);
  if (title.includes("\0")) return fail(400, "INVALID_REQUEST");
  return title;
}

function position(
  { parentId, circleId }: Record<string, unknown>,
  allowOmission = false,
) {
  const nullableId = (value: unknown) =>
    value === null || (allowOmission && value === undefined)
      ? null
      : id(value).toLowerCase();
  return { parentId: nullableId(parentId), circleId: nullableId(circleId) };
}

async function validatePosition(
  core: ModuleRuntime,
  ctx: Ctx,
  kind: Kind,
  personal: boolean,
  { parentId, circleId }: ReturnType<typeof position>,
) {
  if (
    (personal && kind !== "page" && kind !== "board") ||
    (parentId && kind !== "channel" && kind !== "page") ||
    (circleId && (personal || kind === "dm"))
  )
    return fail(422, "DOMAIN_INVARIANT");
  if (circleId) {
    const port = core.foundationStructure();
    if (!port?.readStructureEntity) return fail(404, "RESOURCE_NOT_FOUND");
    await port.readStructureEntity(ctx, circleId, "CIRCLE");
  }
}

async function writeRoomPosition(ctx: Ctx, query: string, values: unknown[]) {
  try {
    await ctx.c.query(query, values);
  } catch (error) {
    if (
      error instanceof Error &&
      ["COLLABORATION_PARENT_MISMATCH", "COLLABORATION_PARENT_CYCLE"].includes(
        error.message,
      )
    )
      return fail(422, "DOMAIN_INVARIANT");
    throw error;
  }
}

async function enabled(ctx: Ctx): Promise<Module[]> {
  const { rows } = await ctx.c.query<{ enabled: Module[] }>(
    "SELECT enabled FROM collaboration_settings WHERE organization_id=$1",
    [ctx.org.id],
  );
  return rows[0]?.enabled ?? [];
}

async function requireEnabled(ctx: Ctx, kind: Kind) {
  if (!(await enabled(ctx)).includes(kinds[kind])) fail(403, "MODULE_DISABLED");
}

async function room(ctx: Ctx, roomId: string, allowArchived = false) {
  const { rows } = await ctx.c.query<{
    id: string;
    kind: Kind;
    personal: boolean;
    forum: boolean;
  }>(
    `SELECT id,kind,forum,personal_owner_id IS NOT NULL AS personal
      FROM collaboration_rooms r WHERE organization_id=$1 AND id=$2 AND ($3 OR NOT archived)
        AND ${visibleRoomAudience}`,
    [ctx.org.id, roomId, allowArchived],
  );
  const current = rows[0];
  if (!current) return fail(404, "RESOURCE_NOT_FOUND");
  await requireEnabled(ctx, current.kind);
  return current;
}

async function managedRoom(ctx: Ctx, roomId: string, allowArchived = false) {
  const current = await room(ctx, roomId, allowArchived);
  if (current.kind === "dm") return fail(422, "DOMAIN_INVARIANT");
  if (!current.personal && ctx.member.org_role !== "OWNER")
    return fail(403, "ACTION_DENIED");
  return current;
}

async function collectionAttachmentRecord(ctx: Ctx, assetId: string, attach: boolean, includeFiles = false) {
  if (ctx.member.member_type !== "MEMBER") return false;
  await ctx.c.query("SELECT set_config('orgmap.collaboration_member_id',$1,true)", [ctx.member.id]);
  const { rows: [ref] } = await ctx.c.query<{
    roomId: string; path: string; collectionId: string; recordId: string;
  }>(
    `SELECT room_id AS "roomId", parent_path AS path, collection_id AS "collectionId", record_id AS "recordId"
     FROM collaboration_record_properties WHERE organization_id=$1 AND asset_id=$2`,
    [ctx.org.id, assetId],
  );
  if (!ref) return false;
  try {
    const snapshot = await resolveRecordDocument(ctx, {
      ...ref, ids: ref.path ? ref.path.split("/") : [],
    }, room, attach);
    return activeRecord(snapshot, ref.collectionId, ref.recordId, includeFiles);
  } catch (error) {
    if (error instanceof Failure && [403, 404].includes(error.status)) return false;
    throw error;
  }
}

// Drawing files use the same membership, RLS and feature gate as their room.
export const drawingFileAdapters = {
  "collection-record": {
    async authorize(ctx: Ctx, assetId: string, action: string) {
      if (!["read", "attach"].includes(action)) return false;
      return !!await collectionAttachmentRecord(ctx, assetId, action === "attach");
    },
    async linkedFileIds(ctx: Ctx, assetId: string) {
      const record = await collectionAttachmentRecord(ctx, assetId, false, true);
      return record ? record.files ?? [] : [];
    },
  },
  "drawing-board-image": {
    async authorize(ctx: Ctx, id: string, action: string) {
      if (ctx.member.member_type !== "MEMBER" || !["read", "attach"].includes(action))
        return false;
      await ctx.c.query("SELECT set_config('orgmap.collaboration_member_id',$1,true)", [ctx.member.id]);
      try {
        return (await room(ctx, id)).kind === "board";
      } catch (error) {
        if (error instanceof Failure && [403, 404].includes(error.status)) return false;
        throw error;
      }
    },
  },
  "drawing-private-image": {
    async authorize(ctx: Ctx, id: string, action: string) {
      return ctx.member.member_type === "MEMBER" && ctx.member.id === id &&
        ["read", "attach"].includes(action) && (await enabled(ctx)).includes("boards");
    },
  },
};

const pathRoomId = (request: FastifyRequest) =>
  id((request.params as { roomId: string }).roomId);

export const createCollaborationModule = (directory?: AgentDirectory, fluxer?: FluxerBridge, automationDelivery?: AutomationDeliveryPort & AutomationDestinationsPort, fluxerAdmin?: FluxerAdminClient, shellOrigin?: string, connectCatalog?: (port:PositionCatalogPort)=>void, reminders?:DateReminderPort): OrgMapModule => async (app, core) => {
  const base = "/api/v1/organizations/:organizationId/collaboration";
  if (fluxer) await fluxerEvents(fluxer)(app,core);
  if (fluxerAdmin) {
    registerMultiOrgFluxerSpaces(app, core, base, fluxerAdmin, shellOrigin);
    registerMultiOrgFluxerBots(app, core, fluxerAdmin);
  }

  // This scope is entered only after the shared tenant guard has resolved the
  // current active member by session and acquired the organization lock.
  const scope = (
    mode: TenantOptions["mode"],
    owner = false,
  ): TenantOptions => ({
    mode,
    afterWrite: ctx => syncSiteTree(ctx),
    authorize: async (ctx) => {
      if (
        ctx.member.member_type !== "MEMBER" ||
        (owner && ctx.member.org_role !== "OWNER")
      )
        return false;
      await ctx.c.query(
        "SELECT set_config('orgmap.collaboration_member_id',$1,true)",
        [ctx.member.id],
      );
      return true;
    },
  });

  registerPageInvites(app, core, base, scope, room);
  if(reminders)registerDateReminders(app,core,base,scope,reminders);
  registerBaseSites(app, core, base, scope, room);
  registerAutomationDataRoutes(app, core, base, scope);
  const wake = registerLive(app, core, base, scope, room);
  const emitAutomation = registerAutomations(app, core, base, scope, automationDelivery, wake);
  connectCatalog?.(createPositionCatalogPort(emitAutomation));
  if (automationDelivery) registerAutomationDestinations(app, core, base, scope, automationDelivery);
  registerDrawing(app, core, base, scope, room, wake.drawing);
  registerRecordPages(app, core, base, scope, room, wake.records, wake, wake.catalog, emitAutomation);
  registerCollectionForm(app, core, base, scope, wake, emitAutomation);
  registerProtectedRows(app, core, base, scope, request => { wake(request, true); wake.catalog(request); });
  registerAssistants(app, core, base, scope, room);
  registerChannelPolicy(app, core, base, scope);
  registerWorkshopRounds(app, core, base, scope, room);
  registerAgentJobs(app, core, base, { scope, room, wake, directory, emitAutomation });

  app.post(
    base + "/rooms/:roomId/message-page",
    { bodyLimit: 4096 },
    async (request, reply) => {
      const channelId = pathRoomId(request).toLowerCase();
      const guard = scope("write");
      guard.beforeReplay = async (ctx, prior) => {
        await room(ctx, channelId);
        await room(ctx, prior.id);
      };
      const result = await core.tenant(request, guard, async (ctx) => {
        const source = await room(ctx, channelId);
        if (source.kind !== "channel") return fail(422, "DOMAIN_INVARIANT");
        await requireEnabled(ctx, "page");
        const input = body(request, [
          "messages",
          "pageId",
          "title",
          "personal",
          "circleId",
        ]);
        if (input.pageId !== undefined) {
          if (
            input.title !== undefined ||
            input.personal !== undefined ||
            input.circleId !== undefined
          )
            return fail(400, "INVALID_REQUEST");
          const captured = await captureMessages(ctx, channelId, input.messages, {
            pageId: id(input.pageId).toLowerCase(),
          }, emitAutomation);
          if (captured.added) await core.publishNotification(ctx, roomNotice(captured.id, "page", ctx.member.id));
          return captured;
        }
        if (typeof input.personal !== "boolean")
          return fail(400, "INVALID_REQUEST");
        const target = position(input, true);
        await validatePosition(core, ctx, "page", input.personal, target);
        return captureMessages(ctx, channelId, input.messages, {
          title: roomTitle(input.title),
          personal: input.personal,
          circleId: target.circleId,
        });
      });
      wake(request, false, result.data.id);
      return reply.code(201).send(result);
    },
  );

  for (const mode of ["page-from-notes", "linked-page", "page-from-votes"] as const) {
    app.post(base + "/rooms/:roomId/" + mode, async (request, reply) => {
      const roomId = pathRoomId(request);
      const guard = scope("write");
      guard.beforeReplay = async (ctx, prior) => {
        await room(ctx, roomId);
        await room(ctx, prior.id);
      };
      const result = await core.tenant(request, guard, async (ctx) => {
        const board = await room(ctx, roomId);
        if (board.kind !== "board") return fail(422, "DOMAIN_INVARIANT");
        await requireEnabled(ctx, "page");
        const input = body(request, [
          "title", mode === "linked-page" ? "from" : mode === "page-from-votes" ? "report" : "notes", "x", "y",
        ]);
        const created = await createBoardPage(ctx, roomId, roomTitle(input.title), input, mode);
        if (!board.personal) await core.publishNotification(ctx, roomNotice(roomId, "board", ctx.member.id));
        return created;
      });
      wake(request);
      return reply.code(201).send(result);
    });
  }

  app.post(base + "/rooms/:roomId/presentation", async (request) => {
    const roomId = pathRoomId(request);
    const guard = scope("write");
    guard.beforeReplay = async (ctx) => { await room(ctx, roomId); };
    const result = await core.tenant(request, guard, async (ctx) =>
      changePresentation(ctx, await room(ctx,roomId), body(request, ["action","frameId","memberId","sessionId","inviteId"])),
    );
    wake(request);
    return result;
  });

  app.post(base + "/page-previews", { bodyLimit: 4096 }, (request) =>
    core.tenant(request, scope("read"), async (ctx) => {
      await requireEnabled(ctx, "page");
      return pagePreviews(ctx, body(request, ["pages"]).pages);
    }),
  );

  app.get(base + "/relation-directory", (request, reply) => {
    reply.header("Cache-Control", "no-store");
    return core.tenant(request, scope("read"), async (ctx) => {
      await requireEnabled(ctx, "page");
      const query = request.query as { pageIds?: unknown; revision?: unknown; lookup?: unknown };
      return relationDirectory(ctx, query.pageIds, query.revision, query.lookup);
    });
  });

  app.post(base + "/page-search", { bodyLimit: 4096 }, (request) =>
    core.tenant(request, scope("read"), async (ctx) => {
      await requireEnabled(ctx, "page");
      const input = body(request, ["pages", "query"]);
      return pageSearch(ctx, input.pages, input.query);
    }),
  );

  app.post(base + "/record-search", { bodyLimit: 8192 }, (request, reply) => {
    reply.header("Cache-Control", "no-store");
    return core.tenant(request, scope("read"), async (ctx) => {
      await requireEnabled(ctx, "page");
      return recordSearch(ctx, body(request, ["pages", "query", "cursor"]));
    });
  });

  app.get(base + "/plugins", (request, reply) => {
    const inspect = (request.query as { diagnostics?: string }).diagnostics === "1";
    if (inspect) reply.header("Cache-Control", "no-store");
    return core.tenant(request, scope("read", inspect), async (ctx) => {
      const active = await enabled(ctx);
      // Public client address only. Never provision a user or probe private
      // channel membership for the settings screen.
      const origin = fluxer ? fluxer.origin : fluxerAdmin?.publicOrigin;
      return {
        enabled: active,
        ...(inspect && active.includes("chat") && origin ? { fluxerOrigin: origin } : {}),
      };
    });
  });

  if (fluxer) {
    app.get(base + "/fluxer-authorization", async (request, reply) => {
      reply.header("Cache-Control", "no-store");
      const started = performance.now();
      let verify: Awaited<ReturnType<typeof prepareFluxerCatalog>>;
      const initial = await core.tenant(request, scope("read"), async (ctx) => {
        verify = await prepareFixedFluxerAuthorization(ctx, fluxer);
        if (!verify) return fail(403, "ACTION_DENIED");
        return { accountId: ctx.account.id, memberId: ctx.member.id };
      });
      const probeStarted = performance.now();
      const checked = await verify?.();
      if (!checked) return fail(403, "ACTION_DENIED");
      const confirmStarted = performance.now();
      const current = await core.tenant(request, scope("read"), async (ctx) => {
        if (
          ctx.account.id !== initial.data.accountId ||
          ctx.member.id !== initial.data.memberId ||
          currentFixedFluxerViewer(ctx, fluxer) !== checked.fluxerViewer ||
          !(await prepareFixedFluxerAuthorization(ctx, fluxer))
        ) return fail(403, "ACTION_DENIED");
        return { accountId: ctx.account.id, memberId: ctx.member.id, fluxerViewer: checked.fluxerViewer };
      });
      if (current.meta.authorizationRevision !== initial.meta.authorizationRevision)
        return fail(403, "ACTION_DENIED");
      reply.header("Server-Timing", [
        `orgmap-fluxer-resolve;dur=${(probeStarted - started).toFixed(1)}`,
        `orgmap-fluxer-probe;dur=${(confirmStarted - probeStarted).toFixed(1)}`,
        `orgmap-fluxer-confirm;dur=${(performance.now() - confirmStarted).toFixed(1)}`,
      ].join(", "));
      return current;
    });
  }

  app.get(base, async (request) => {
    // Base, boards and search need authorized room titles (including channel
    // references), never a remote chat grant or provisioning side effects.
    const resourcesOnly = (request.query as { scope?: string }).scope === "resources";
    let verify: Awaited<ReturnType<typeof prepareFluxerCatalog>>;
    let verifyMultiOrg: Awaited<ReturnType<typeof prepareMultiOrgFluxerCatalog>>;
    const result = await core.tenant(request, scope("read"), async (ctx) => {
      const active = await enabled(ctx);
      const { rows } = await ctx.c.query<Room>(
        `SELECT r.id,r.kind,r.page_locked,r.protection_revision,r.forum,r.sidebar_card,r.archived,r.created_at,r.page_edited_at,r.parent_id,r.circle_id,r.personal_owner_id IS NOT NULL AS personal,
                r.title
         FROM collaboration_rooms r
        WHERE r.organization_id=$1 AND r.kind=ANY($2::text[]) AND r.kind<>'dm'
          AND ${visibleRoomAudience}
        ORDER BY r.created_at,r.id`,
        [
          ctx.org.id,
          Object.keys(kinds).filter((kind) =>
            active.includes(kinds[kind as Kind]),
          ),
        ],
      );
      const view = (entry: Room) => ({
        ...roomView(entry),
        ...(entry.kind === "page" && isPositionCatalogPage(ctx.org.id, entry.id)
          ? { managedBy: "positions" as const }
          : {}),
      });
      const archived = rows
        .filter((entry) => entry.archived)
        .map((entry) => ({
          ...view(entry),
          ...(entry.kind === "channel"
            ? { createdAt: entry.created_at.toISOString() }
            : {}),
        }));
      const rooms = rows.filter((entry) => !entry.archived).map(view);
      if (resourcesOnly) return { enabled: active, rooms, ...(archived.length ? { archived } : {}) };
      if (fluxer && active.includes("chat")) verify = await prepareFluxerCatalog(ctx, rooms, fluxer);
      else if (fluxerAdmin && active.includes("chat")) verifyMultiOrg = await prepareMultiOrgFluxerCatalog(ctx, fluxerAdmin);
      return {
        enabled: active,
        rooms,
        ...(active.includes("chat")
          ? { channelCreation: await creation(core, ctx) }
          : {}),
        ...(archived.length ? { archived } : {}),
      };
    });
    if (verify && fluxer) {
      const checked = await verify();
      if (checked) {
        // Re-read the caller under RLS after the remote probe, without holding
        // organization locks during network I/O.
        const current = await core.tenant(request, scope("read"), async (ctx) => {
          return currentFixedFluxerViewer(ctx, fluxer) === checked.fluxerViewer &&
            !!(await prepareFixedFluxerAuthorization(ctx, fluxer));
        });
        if (current.data && current.meta.authorizationRevision === result.meta.authorizationRevision)
          Object.assign(result.data, checked, {
            fluxerCreation: fluxer.channelAdmission
              ? (fluxerAdmin ? "both" : "channels")
              : (fluxerAdmin ? "spaces" : "none"),
          }, fluxer.origin ? { fluxerOrigin: fluxer.origin } : {});
      }
    } else if (verifyMultiOrg && fluxerAdmin) {
      const provisioned = await verifyMultiOrg();
      if (provisioned) {
        const refreshed = await core.tenant(request, scope("read"), async (ctx) => {
          const active = await enabled(ctx);
          if (!active.includes("chat")) return null;
          const { rows } = await ctx.c.query<Room>(
            `SELECT r.id,r.kind,r.page_locked,r.protection_revision,r.forum,r.sidebar_card,r.archived,r.created_at,r.page_edited_at,r.parent_id,r.circle_id,r.personal_owner_id IS NOT NULL AS personal,
                    r.title
               FROM collaboration_rooms r
              WHERE r.organization_id=$1 AND r.kind=ANY($2::text[]) AND r.kind<>'dm' AND NOT r.archived
                AND ${visibleRoomAudience}
              ORDER BY r.created_at,r.id`,
            [
              ctx.org.id,
              Object.keys(kinds).filter((kind) => active.includes(kinds[kind as Kind])),
            ],
          );
          return rows.map(roomView);
        });
        if (refreshed.data && refreshed.meta.authorizationRevision === result.meta.authorizationRevision) {
          result.data.rooms = refreshed.data;
          // The nominal audience may have changed during provisioning.
          const visible = new Set(refreshed.data.map((room: ReturnType<typeof roomView>) => room.id));
          const fluxerRoutes = Object.fromEntries(
            Object.entries(provisioned.fluxerRoutes).filter(([id]) => visible.has(id)),
          );
          if (!Object.keys(fluxerRoutes).length) return result;
          Object.assign(result.data, {
            fluxerCreation: "spaces",
            fluxerRoutes,
            fluxerViewer: provisioned.fluxerViewer,
            fluxerOrigin: provisioned.fluxerOrigin,
          });
        }
      }
    }
    return result;
  });

  app.post(base + "/settings", async (request) => {
    let provisionTarget: { organizationId: string; memberId: string; organizationName: string } | undefined;
    const result = await core.tenant(request, scope("write", true), async (ctx) => {
      const input = body(request, ["plugin", "active", "enabled"]);
      // A switch only sets its own bit. Use the current row on conflict, even
      // when two owners opened Settings before either of them made a change.
      if ("plugin" in input || "active" in input) {
        const { plugin, active } = input;
        if ("enabled" in input || !modules.includes(plugin) || typeof active !== "boolean")
          return fail(400, "INVALID_REQUEST");
        const { rows } = await ctx.c.query<{ enabled: Module[] }>(
          `INSERT INTO collaboration_settings AS current_settings (organization_id, enabled)
           VALUES ($1, CASE WHEN $3::boolean THEN ARRAY[$2::text] ELSE ARRAY[]::text[] END)
           ON CONFLICT (organization_id) DO UPDATE SET enabled = ARRAY(
             SELECT name FROM unnest($4::text[]) WITH ORDINALITY AS plugins(name, position)
             WHERE CASE WHEN name = $2 THEN $3 ELSE name = ANY(current_settings.enabled) END
             ORDER BY position
           ) RETURNING enabled`,
          [ctx.org.id, plugin, active, modules],
        );
        if (fluxerAdmin && rows[0].enabled.includes("chat")) {
          provisionTarget = { organizationId: ctx.org.id, memberId: ctx.member.id, organizationName: ctx.org.name };
        }
        return rows[0];
      }
      // Explicit replacement remains available to callers managing the full set.
      const requested = input.enabled;
      if (
        !Array.isArray(requested) ||
        requested.length > modules.length ||
        new Set(requested).size !== requested.length ||
        requested.some((value) => !modules.includes(value))
      )
        fail(400, "INVALID_REQUEST");

      const updated = modules.filter((module) => requested.includes(module));
      await ctx.c.query(
        `INSERT INTO collaboration_settings (organization_id,enabled) VALUES($1,$2)
       ON CONFLICT (organization_id) DO UPDATE SET enabled=EXCLUDED.enabled`,
        [ctx.org.id, updated],
      );
      if (fluxerAdmin && updated.includes("chat")) {
        provisionTarget = { organizationId: ctx.org.id, memberId: ctx.member.id, organizationName: ctx.org.name };
      }
      return { enabled: updated };
    });
    if (provisionTarget && fluxerAdmin) {
      await ensureOrganizationGuild(
        provisionTarget.organizationId,
        provisionTarget.memberId,
        provisionTarget.organizationName,
        fluxerAdmin,
      )
        .then(() =>
          syncOrganizationCircleCategories(
            provisionTarget!.organizationId,
            provisionTarget!.memberId,
            fluxerAdmin,
            { force: true },
          ),
        )
        .catch(() => {});
    }
    wake.plugins(request);
    return result;
  });

  app.post(base + "/rooms/:roomId/sidebar-card", async (request) => {
    const roomId = pathRoomId(request);
    const check = async (ctx: Ctx) => {
      await requireEnabled(ctx, "channel");
      const target = await managedRoom(ctx, roomId);
      if (target.personal || !["channel", "page"].includes(target.kind))
        return fail(422, "DOMAIN_INVARIANT");
    };
    const result = await core.tenant(
      request,
      { ...scope("write", true), beforeReplay: check },
      async (ctx) => {
        await check(ctx);
        const { active } = body(request, ["active"]);
        if (typeof active !== "boolean") return fail(400, "INVALID_REQUEST");
        await ctx.c.query(
          "UPDATE collaboration_rooms SET sidebar_card=$3 WHERE organization_id=$1 AND id=$2",
          [ctx.org.id, roomId, active],
        );
        return { id: roomId };
      },
    );
    wake(request);
    return result;
  });

  app.post(base + "/rooms", async (request, reply) => {
    const guard = scope("write");
    guard.beforeReplay = async (ctx, prior) => {
      const existing = await room(ctx, prior.id);
      if (existing.kind !== "page" && existing.kind !== "board") fail(403, "ACTION_DENIED");
      if ((request.body as Record<string, unknown>).sidebarCard) {
        if (ctx.member.org_role !== "OWNER") fail(403, "ACTION_DENIED");
        await requireEnabled(ctx, "channel");
      }
    };
    const response = await core.tenant(request, guard, async (ctx) => {
      const input = body(request, [
        "channelLink",
        "kind",
        "title",
        "peerId",
        "forum",
        "sidebarCard",
        "personal",
        "parentId",
        "circleId",
      ]);
      const kind = readKind(input.kind);
      if (kind !== "page" && kind !== "board") return fail(403, "ACTION_DENIED");
      if (input.peerId !== undefined || input.forum !== undefined) return fail(400, "INVALID_REQUEST");
      const sidebarCard = input.sidebarCard === true;
      if (
        input.sidebarCard !== undefined &&
        (typeof input.sidebarCard !== "boolean" ||
          kind !== "page" ||
          input.personal)
      )
        fail(400, "INVALID_REQUEST");
      if (sidebarCard) {
        if (ctx.member.org_role !== "OWNER") fail(403, "ACTION_DENIED");
        await requireEnabled(ctx, "channel");
      }
      const title = roomTitle(input.title);
      await requireEnabled(ctx, kind);
      if (input.personal !== undefined && typeof input.personal !== "boolean")
        return fail(400, "INVALID_REQUEST");
      const personal = input.personal ?? false;
      const context = position(input, true);
      await validatePosition(core, ctx, kind, personal, context);
      let snapshot: Buffer | null = null;
      if (input.channelLink !== undefined) {
        const link = typeof input.channelLink === "string" && channelReturn(input.channelLink);
        const origin = request.headers.origin;
        if (kind !== "page" || !personal || !origin || !link || link !== input.channelLink)
          return fail(400, "INVALID_REQUEST");
        const source = await room(ctx, id(link.split("?")[0].split("/")[2]));
        if (source.kind !== "channel") return fail(422, "DOMAIN_INVARIANT");
        snapshot = conversationNote(ctx.member.id, source.id, new URL(link, origin));
      }
      const roomId = uuid();
      await writeRoomPosition(
        ctx,
        `INSERT INTO collaboration_rooms (organization_id,id,kind,title,personal_owner_id,parent_id,circle_id,sidebar_card,snapshot)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [
          ctx.org.id,
          roomId,
          kind,
          title,
          personal ? ctx.member.id : null,
          context.parentId,
          context.circleId,
          sidebarCard,
          snapshot,
        ],
      );
      return { id: roomId };
    });
    return reply.code(201).send(response);
  });

  app.get(base + "/rooms/:roomId/versions", request =>
    core.tenant(request, scope("read"), async ctx => {
      const roomId = pathRoomId(request);
      if ((await room(ctx,roomId)).kind !== "page") return fail(422,"DOMAIN_INVARIANT");
      const {rows} = await ctx.c.query(
        `SELECT page_edits AS edits, coalesce(page_edited_at,created_at) AS at, page_editor AS author,
            ARRAY(SELECT v - 'source' FROM jsonb_array_elements(page_history) v) AS versions
         FROM collaboration_rooms WHERE organization_id=$1 AND id=$2 AND NOT archived`,
        [ctx.org.id,roomId]);
      return rows[0] ?? fail(404,"RESOURCE_NOT_FOUND");
    }));

  app.get(base + "/rooms/:roomId/versions/:version", (request, reply) => {
    reply.header("Cache-Control", "no-store");
    return core.tenant(request, scope("read"), async ctx => {
      const roomId = pathRoomId(request);
      const { version } = request.params as { version: string };
      if (!/^[0-9]{1,19}$/.test(version)) return fail(400, "INVALID_REQUEST");
      if ((await room(ctx, roomId)).kind !== "page") return fail(422, "DOMAIN_INVARIANT");
      const { rows } = await ctx.c.query<{ source: Buffer }>(
        `SELECT decode(v->>'source','base64') AS source
           FROM collaboration_rooms r CROSS JOIN LATERAL jsonb_array_elements(r.page_history) v
          WHERE r.organization_id=$1 AND r.id=$2 AND NOT r.archived AND v->>'version'=$3`,
        [ctx.org.id, roomId, version],
      );
      if (!rows[0]?.source) return fail(404, "RESOURCE_NOT_FOUND");
      return { version, text: summarizePage(rows[0].source).text ?? "" };
    });
  });

  app.post(base + "/rooms/:roomId/lock", async request => {
    const roomId=pathRoomId(request);
    const guard=scope("write");
    guard.beforeReplay=async ctx=>{await managedRoom(ctx,roomId)};
    const result=await core.tenant(request,guard,async ctx=>{
      if((await managedRoom(ctx,roomId)).kind!=="page") return fail(422,"DOMAIN_INVARIANT");
      const {locked}=body(request,["locked"]);
      if(typeof locked!=="boolean") return fail(400,"INVALID_REQUEST");
      if(!locked && isPositionCatalogPage(ctx.org.id,roomId)) return fail(403,"ACTION_DENIED");
      const updated=await ctx.c.query("UPDATE collaboration_rooms SET page_locked=$3 WHERE organization_id=$1 AND id=$2 AND NOT archived AND page_locked<>$3",[ctx.org.id,roomId,locked]);
      if(!updated.rowCount) return fail(409,"VERSION_CONFLICT");
      return {id:roomId};
    });
    wake.catalog(request);
    return result;
  });

  app.post(base + "/rooms/:roomId/copy", async request=>{
    const roomId=pathRoomId(request);
    const guard=scope("write");
    const {version}=body(request,["version"]);
    if(version!==undefined && (typeof version!=="string" || !/^[0-9]{1,19}$/.test(version))) return fail(400,"INVALID_REQUEST");
    guard.beforeReplay=async (ctx,prior)=>{
      await room(ctx,roomId);
      if (version !== undefined) {
        const lock = await ctx.c.query("SELECT page_locked FROM collaboration_rooms WHERE organization_id=$1 AND id=$2 FOR UPDATE", [ctx.org.id,roomId]);
        if (lock.rows[0]?.page_locked) return fail(403,"ACTION_DENIED");
      }
      await room(ctx,prior.id);
    };
    const result=await core.tenant(request,guard,async ctx=>{
      const current=await room(ctx,roomId);
      if(current.kind!=="page") return fail(422,"DOMAIN_INVARIANT");
      const {rows}=await ctx.c.query(
        `SELECT title,parent_id,circle_id,personal_owner_id,page_locked,
            CASE WHEN $3::text IS NULL THEN snapshot ELSE
            (SELECT decode(v->>'source','base64') FROM jsonb_array_elements(page_history) v WHERE v->>'version'=$3) END AS source
          FROM collaboration_rooms WHERE organization_id=$1 AND id=$2 AND NOT archived FOR UPDATE`,
          [ctx.org.id,roomId,version??null]);
      const original=rows[0];
      if (version !== undefined && original?.page_locked) return fail(403,"ACTION_DENIED");
      if(!original || (version!==undefined && !original.source)) return fail(409,"VERSION_CONFLICT");
      await validatePosition(core,ctx,"page",current.personal,{parentId:original.parent_id,circleId:original.circle_id});
      const target=uuid();
      const title=Array.from((version ? "Versão "+version+" · " : "Cópia de ")+original.title).slice(0,200).join("");
      await writeRoomPosition(ctx,
        `INSERT INTO collaboration_rooms(organization_id,id,kind,title,personal_owner_id,parent_id,circle_id)
          VALUES ($1,$2,'page',$3,$4,$5,$6)`,
        [ctx.org.id,target,title,original.personal_owner_id,original.parent_id,original.circle_id]);
      if(original.source) await ctx.c.query("UPDATE collaboration_rooms SET snapshot=$3 WHERE organization_id=$1 AND id=$2",[ctx.org.id,target,original.source]);
      // Record bodies have their own timeline. Copy their current state under the new root.
      await ctx.c.query(`INSERT INTO collaboration_record_pages(organization_id,room_id,path,snapshot)
        SELECT organization_id,$3,path,snapshot FROM collaboration_record_pages
        WHERE organization_id=$1 AND room_id=$2`,[ctx.org.id,roomId,target]);
      return {id:target};
    });
    wake.catalog(request);
    return result;
  });

  app.post(base + "/rooms/:roomId/rename", async (request) => {
    const roomId = pathRoomId(request);
    const guard = scope("write");
    guard.beforeReplay = async (ctx) => {
      await managedRoom(ctx, roomId);
    };
    let changed = false;
    const response = await core.tenant(request, guard, async (ctx) => {
      const current = await managedRoom(ctx, roomId);
      const input = body(request, ["title", "expectedTitle"]);
      const title = roomTitle(input.title);
      const expected =
        input.expectedTitle === undefined ? null : roomTitle(input.expectedTitle);
      const result = await ctx.c.query(
        `WITH previous AS (
           SELECT title FROM collaboration_rooms WHERE organization_id=$1 AND id=$2 AND NOT page_locked
             AND ($4::text IS NULL OR title=$4) FOR UPDATE
         )
         UPDATE collaboration_rooms SET title=$3 FROM previous
         WHERE organization_id=$1 AND id=$2
         RETURNING previous.title AS previous_title, previous.title IS DISTINCT FROM $3 AS changed`,
        [ctx.org.id, roomId, title, expected],
      );
      if (!result.rowCount) return fail(409, "VERSION_CONFLICT");
      changed = result.rows[0].changed;
      if (changed && current.kind === "page" && !current.personal) await emitAutomation(ctx, roomId, { title: { before: result.rows[0].previous_title, after: title } });
      return { id: roomId };
    });
    if (changed) wake.catalog(request);
    return response;
  });

  app.post(base + "/rooms/:roomId/archive", async (request) => {
    const roomId = pathRoomId(request);
    const guard = scope("write");
    guard.beforeReplay = async (ctx) => {
      await managedRoom(ctx, roomId, true);
    };
    const response = await core.tenant(request, guard, async (ctx) => {
      await managedRoom(ctx, roomId, true);
      const { archived } = body(request, ["archived"]);
      if (typeof archived !== "boolean") return fail(400, "INVALID_REQUEST");
      await ctx.c.query(
        "UPDATE collaboration_rooms SET archived=$3 WHERE organization_id=$1 AND id=$2",
        [ctx.org.id, roomId, archived],
      );
      return { id: roomId };
    });
    wake(request, true);
    return response;
  });

  app.post(base + "/rooms/:roomId/share-with-organization", async request => {
    const roomId = pathRoomId(request);
    const guard = scope("write");
    guard.beforeReplay = async ctx => {
      if ((await room(ctx, roomId)).personal) return fail(409, "VERSION_CONFLICT");
    };
    const result = await core.tenant(request, guard, async ctx => {
      const { parentId, confirmedAudience } = body(request, ["parentId", "confirmedAudience"]);
      if (confirmedAudience !== "organization") return fail(400, "INVALID_REQUEST");
      const parent = parentId === null ? null : id(parentId).toLowerCase();
      const { rows } = await ctx.c.query<{ result: string }>(
        "SELECT orgmap_share_personal_page($1,$2) AS result", [roomId,parent],
      );
      switch (rows[0]?.result) {
        case "shared": return { id: roomId };
        case "locked": return fail(403, "ACTION_DENIED");
        case "children": return fail(422, "DOMAIN_INVARIANT");
        default: return fail(404, "RESOURCE_NOT_FOUND");
      }
    });
    wake.catalog(request);
    return result;
  });

  app.post(base + "/rooms/:roomId/context", (request) => {
    const roomId = pathRoomId(request);
    const guard = scope("write");
    guard.beforeReplay = async (ctx) => {
      await managedRoom(ctx, roomId);
    };
    return core.tenant(request, guard, async (ctx) => {
      const current = await managedRoom(ctx, roomId);
      const context = position(body(request, ["parentId", "circleId"]));
      if (
        context.parentId &&
        current.kind === "channel" &&
        (current.forum || (await room(ctx, context.parentId)).forum)
      )
        fail(422, "DOMAIN_INVARIANT");
      await validatePosition(
        core,
        ctx,
        current.kind,
        current.personal,
        context,
      );
      await writeRoomPosition(
        ctx,
        "UPDATE collaboration_rooms SET parent_id=$3,circle_id=$4 WHERE organization_id=$1 AND id=$2",
        [ctx.org.id, roomId, context.parentId, context.circleId],
      );
      return { id: roomId };
    });
  });

  app.get(base + "/rooms/:roomId/backlinks", (request) =>
    core.tenant(request, scope("read"), async (ctx) => {
      const current = await room(ctx, pathRoomId(request));
      if (current.kind === "dm")
        return fail(422, "DOMAIN_INVARIANT");
      const { after, viaPage, connections: graphMode } = request.query as {
        after?: unknown; viaPage?: unknown; connections?: string;
      };
      const active = await enabled(ctx);
      if (viaPage !== undefined) {
        if (current.kind !== "channel" || graphMode !== undefined)
          return fail(400, "INVALID_REQUEST");
        const page = id(viaPage).toLowerCase();
        if (!active.includes("pages") || !(await pageCitesChannel(ctx, page, current.id)))
          return fail(404, "RESOURCE_NOT_FOUND");
        if (!active.includes("boards")) return { sources: [] };
        return backlinks(ctx, { id: page, kind: "page" }, ["board"],
          after === undefined ? undefined : id(after));
      }
      const types = (["page", "board"] as const).filter(
        (kind) => active.includes(kinds[kind]) && (current.kind !== "channel" || kind === "page"),
      );
      if (graphMode === "1") {
        const visible = (["channel", "page", "board"] as const).filter(
          (kind) => active.includes(kinds[kind]),
        );
        const { known } = request.query as { known?: unknown };
        if (known !== undefined && (typeof known !== "string" || !/^[0-9a-f]{64}$/.test(known)))
          return fail(400, "INVALID_REQUEST");
        const revision = await connectionRevision(ctx, current.id, visible);
        if (revision === known) return { revision, unchanged: true };
        const graph = await connections(ctx, { id: current.id, kind: current.kind }, visible);
        if (!graph) return fail(404, "RESOURCE_NOT_FOUND");
        return { revision, ...graph, ...await backlinks(ctx, current, types) };
      }
      return backlinks(ctx, current, types, after === undefined ? undefined : id(after));
    }),
  );

  app.get(base + "/rooms/:roomId", (request) =>
    core.tenant(request, scope("read"), async (ctx) => {
      const current = await room(ctx, pathRoomId(request));
      const args = [ctx.org.id, current.id];
      const { after, known } = request.query as {
        after?: unknown;
        known?: unknown;
      };
      if (kinds[current.kind] === "chat") {
        if (known !== undefined) return fail(400, "INVALID_REQUEST");
        return readArchivedMessages(ctx, current.id, after);
      }
      if (
        after !== undefined ||
        (known !== undefined &&
          (typeof known !== "string" || !/^[0-9a-f]{64}$/.test(known)))
      )
        return fail(400, "INVALID_REQUEST");
      const { rows } = await ctx.c.query<{ snapshot: Buffer | null; protection_revision: number }>(
        "SELECT snapshot,protection_revision FROM collaboration_rooms WHERE organization_id=$1 AND id=$2",
        args,
      );
      const snapshot = rows[0]?.snapshot;
      const revision = createHash("sha256")
        .update(snapshot ?? "")
        .digest("hex");
      return {
        messages: [],
        updates:
          snapshot && known !== revision ? [snapshot.toString("base64")] : [],
        revision,
        protectionRevision: rows[0]?.protection_revision ?? 0,
      };
    }),
  );

  const tablePath = base + "/rooms/:roomId/tables/:collectionId/:viewKey/preferences";
  app.get(tablePath, (request) => core.tenant(request, scope("read"), async (ctx) => {
    const target = tableScope(request.params);
    if ((await room(ctx, target.roomId)).kind !== "page") return fail(422, "DOMAIN_INVARIANT");
    return readPreferences(ctx, target);
  }));
  app.post(tablePath, { bodyLimit: 1024 }, async (request) => {
    const target = tableScope(request.params);
    const guard = scope("write");
    guard.beforeReplay = async (ctx) => { await room(ctx, target.roomId); };
    return core.tenant(request, guard, async (ctx) => {
      if ((await room(ctx, target.roomId)).kind !== "page") return fail(422, "DOMAIN_INVARIANT");
      return updatePreferences(ctx, target, body(request, ["column","kind","value"]));
    });
  });

  app.post(
    base + "/rooms/:roomId/updates",
    { bodyLimit: maxEncodedUpdateLength + 220 },
    async (request, reply) => {
      const roomId = pathRoomId(request);
      const guard = scope("write");
      guard.beforeReplay = async (ctx) => {
        await room(ctx, roomId);
      };
      const response = await core.tenant(request, guard, async (ctx) => {
        const current = await room(ctx, roomId);
        const { kind } = current;
        if (kind !== "page" && kind !== "board")
          return fail(422, "DOMAIN_INVARIANT");
        const { rows } = await ctx.c.query<{ snapshot: Buffer | null; page_locked:boolean; protection_revision: number }>(
          "SELECT snapshot,page_locked,protection_revision FROM collaboration_rooms WHERE organization_id=$1 AND id=$2 FOR UPDATE",
          [ctx.org.id, roomId],
        );
        if (rows[0]?.page_locked) return fail(403,"ACTION_DENIED");
        const { update, expectedRevision, memberId, protectionRevision } =
          body(request, ["update", "expectedRevision", "memberId", "protectionRevision"]);
        if ((protectionRevision ?? 0) !== rows[0]?.protection_revision &&
            (protectionRevision !== undefined || expectedRevision === undefined))
          return fail(409, "VERSION_CONFLICT");
        if (memberId !== undefined && memberId !== ctx.member.id) return fail(403, "ACTION_DENIED");
        if (expectedRevision !== undefined) {
          if (kind !== "page" || typeof expectedRevision !== "string" || !/^[a-f0-9]{64}$/.test(expectedRevision))
            return fail(400, "INVALID_REQUEST");
          // A reviewed suggestion must match the version locked by this write.
          const revision = createHash("sha256").update(rows[0]?.snapshot ?? "").digest("hex");
          if (revision !== expectedRevision) return fail(409, "VERSION_CONFLICT");
        }
        const addedComments: string[] = [];
        const snapshot = mergeSnapshot(
          kind,
          rows[0]?.snapshot ?? null,
          update,
          ctx.member.id,
          addedComments,
        );
        await ctx.c.query(
          "UPDATE collaboration_rooms SET snapshot=$3 WHERE organization_id=$1 AND id=$2",
          [ctx.org.id, roomId, snapshot],
        );
        if (kind === "page") {
          await trackRecordProperties(ctx, { roomId, path: "" }, rows[0]?.snapshot ?? null, snapshot);
        }
        if (!current.personal && !snapshot.equals(rows[0]?.snapshot ?? Buffer.alloc(0))) {
          await core.publishNotification(ctx, roomNotice(roomId, kind, ctx.member.id, addedComments));
          if (kind === "page") await emitAutomation(ctx, roomId, { before: rows[0]?.snapshot ?? null, after: snapshot });
        }
        return { id: uuid() };
      });
      wake(request);
      return reply.code(201).send(response);
    },
  );
};

export const collaborationModule = createCollaborationModule();
