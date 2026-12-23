import { deliberationFormats, type DeliberationFormat } from "../../../packages/contracts/deliberation.js";
import { createPlatformScheduling, type ScopeSchedulingPort } from "../platform/scheduling.js";
import { lockRound, persistResult, finalizeRound, scheduleDeadline, managerRecipients } from "./lifecycle.js";
import { channelCardScheduling, queueChannelCardResult } from "./channel-card-result.js";
import type { DeliberationUnitPort, DeliberationSourcePort, DeliberationChannelPort } from "./ports.js";
import type { FastifyRequest } from "fastify";
import type { Ctx, OrgMapModule, TenantOptions } from "../../src/runtime.js";
import {
  body as parseBody,
  fail,
  id,
  text,
  uuid,
  version,
} from "../../src/core.js";
import {
  ContentValidationError,
  toPlainText,
  validateRichDocument,
} from "../../../packages/content/index.js";
import {
  parseConfig,
  parseMethod,
  parseOptions,
  parseResponse,
  tally,
  type DeliberationConfig,
  type DeliberationMethod,
  type DeliberationOption,
} from "./domain.js";

const iso = (value: unknown): string | null =>
  value === null || value === undefined
    ? null
    : value instanceof Date
      ? value.toISOString()
      : String(value);

const dateOnly = (value: unknown): string | null =>
  value === null || value === undefined
    ? null
    : typeof value === "string"
      ? value.slice(0, 10)
      : new Date(value as any).toISOString().slice(0, 10);

function plainDescription(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") return fail(400, "INVALID_REQUEST");
  if ([...value].length > 20000) return fail(400, "INVALID_REQUEST");
  return value.trim();
}

function richDocument(value: unknown): { document: unknown; plain: string } {
  try {
    const document = validateRichDocument(value);
    return { document, plain: toPlainText(document) };
  } catch (error) {
    if (error instanceof ContentValidationError) fail(400, "INVALID_RICH_DOCUMENT");
    throw error;
  }
}

function parseDeadline(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value)))
    return fail(400,"INVALID_REQUEST");
  return new Date(value).toISOString();
}

function readBody(
  request: FastifyRequest,
  keys: string[],
  allowEmpty = false,
): Record<string, any> {
  if (
    allowEmpty &&
    (request.body === undefined || request.body === null)
  )
    return {};
  return parseBody(request, keys);
}

export function createDeliberationModule({
  units,
  destinations,
  source,
  channels,
  scheduling = createPlatformScheduling("deliberation"),
}: {
  units?: DeliberationUnitPort;
  destinations?: (ctx: Ctx, ids?: string[]) => Promise<{id:string; name:string; parentId:string|null}[]>;
  source?: DeliberationSourcePort;
  channels?: DeliberationChannelPort;
  scheduling?: ScopeSchedulingPort;
} = {}): OrgMapModule {
  return async (app, core) => {
    const base = "/api/v1/organizations/:organizationId/deliberations";

    const scope = (mode: "read" | "write", owner = false): TenantOptions => ({
      mode,
      authorize: async (ctx) => {
        if (ctx.member.member_type !== "MEMBER") return false;
        if (owner && ctx.member.org_role !== "OWNER") return false;
        await ctx.c.query(
          "SELECT set_config('orgmap.deliberation_member_id',$1,true)",
          [ctx.member.id],
        );
        return true;
      },
    });

    async function enabled(ctx: Ctx): Promise<boolean> {
      const { rows } = await ctx.c.query<{ enabled: boolean }>(
        "SELECT enabled FROM deliberation_settings WHERE organization_id=$1",
        [ctx.org.id],
      );
      return rows[0]?.enabled === true;
    }
    async function requireEnabled(ctx: Ctx) {
      if (!(await enabled(ctx))) fail(403, "MODULE_DISABLED");
    }

    async function audience(ctx: Ctx, target: unknown, includeChildren: unknown) {
      if (includeChildren !== undefined && typeof includeChildren !== "boolean")
        fail(400, "INVALID_REQUEST");
      const targetId = target === undefined || target === null ? null : id(target);
      const include = targetId !== null && includeChildren === true;
      const unit = targetId && units ? await units(ctx, targetId, include) : null;
      if (targetId && !unit) fail(404, "RESOURCE_NOT_FOUND");
      const { rows } = await ctx.c.query<{ id: string; name: string }>(
        `SELECT m.id,a.display_name AS name FROM members m JOIN accounts a ON a.id=m.account_id
          WHERE m.organization_id=$1 AND m.member_type='MEMBER' AND m.status='ACTIVE'
            AND ($2::uuid[] IS NULL OR m.id=ANY($2)) ORDER BY a.display_name,m.id`,
        [ctx.org.id, unit?.members ?? null],
      );
      return { targetId, includeChildren: include, targetName: unit?.name ?? null, members: rows };
    }

    function formatFor(value: unknown, method: DeliberationMethod) {
      if (value === undefined)
        return method === "POSITION" ? "custom" :
          Object.keys(deliberationFormats).find(key => deliberationFormats[key as DeliberationFormat] === method)!;
      if (typeof value !== "string" || !Object.hasOwn(deliberationFormats, value) ||
          deliberationFormats[value as DeliberationFormat] !== method)
        return fail(400, "INVALID_REQUEST");
      return value;
    }

    async function loadDeliberation(ctx: Ctx, did: string) {
      const row = (
        await ctx.c.query(
          `SELECT d.*,a.display_name AS created_by_name
           FROM deliberations d JOIN members m
             ON m.organization_id=d.organization_id AND m.id=coalesce(d.original_author_id,d.created_by)
           JOIN accounts a ON a.id=m.account_id WHERE d.organization_id=$1 AND d.id=$2`,
          [ctx.org.id, did],
        )
      ).rows[0];
      if (!row) fail(404, "RESOURCE_NOT_FOUND");
      return row;
    }

    async function loadRound(ctx: Ctx, did: string, rid: string) {
      const row = (
        await ctx.c.query(
          `SELECT r.*,(r.closes_at IS NOT NULL AND r.closes_at <= clock_timestamp()) AS expired
             FROM deliberation_rounds r
            WHERE r.organization_id=$1 AND r.id=$2 AND r.deliberation_id=$3`,
          [ctx.org.id, rid, did],
        )
      ).rows[0];
      if (!row) fail(404, "RESOURCE_NOT_FOUND");
      return row;
    }

    async function notifyVoters(
      ctx: Ctx,
      event: "DeliberationOpened" | "DeliberationOutcomePublished",
      did: string,
      rid: string,
      title: string,
      excerpt: string,
    ) {
      const voters = (
        await ctx.c.query(
          "SELECT member_id FROM deliberation_round_voters WHERE organization_id=$1 AND round_id=$2",
          [ctx.org.id, rid],
        )
      ).rows;
      await core.publishNotification(ctx, {
        eventId: uuid(),
        event,
        includeActor: true,
        ref: { type: "deliberation", id: did },
        recipients: [...new Set<string>([
          ...voters.map(row => row.member_id),
          ...(event === "DeliberationOutcomePublished" ? await managerRecipients(ctx, ctx.member.id) : []),
        ])].map(memberId => ({ memberId, nominal: true })),
        context: { resourceTitle: title, excerpt: excerpt.slice(0, 500) },
      });
    }

    async function detail(ctx: Ctx, did: string) {
      const row = await loadDeliberation(ctx, did);
      const rounds = (
        await ctx.c.query(
          `SELECT r.*,(r.closes_at IS NOT NULL AND r.closes_at <= clock_timestamp()) AS expired
             FROM deliberation_rounds r
            WHERE r.organization_id=$1 AND r.deliberation_id=$2
            ORDER BY r.ordinal`,
          [ctx.org.id, did],
        )
      ).rows;
      const rids = rounds.map((r: any) => r.id);
      const mine = rids.length
        ? (
            await ctx.c.query(
              `SELECT round_id,response,version,cast_at,updated_at FROM deliberation_ballots
                WHERE organization_id=$1 AND round_id=ANY($2::uuid[]) AND member_id=$3`,
              [ctx.org.id, rids, ctx.member.id],
            )
          ).rows
        : [];
      const outcomes = rids.length
        ? (
            await ctx.c.query(
              "SELECT * FROM deliberation_outcomes WHERE organization_id=$1 AND round_id=ANY($2::uuid[])",
              [ctx.org.id, rids],
            )
          ).rows
        : [];
      const voters = rids.length ? (await ctx.c.query<{
        round_id: string; id: string; name: string; voted: boolean;
      }>(
        `SELECT v.round_id,v.member_id AS id,a.display_name AS name,v.voted
           FROM deliberation_round_voters v JOIN members m
             ON m.organization_id=v.organization_id AND m.id=v.member_id
           JOIN accounts a ON a.id=m.account_id
          WHERE v.organization_id=$1 AND v.round_id=ANY($2::uuid[]) ORDER BY a.display_name,m.id`,
        [ctx.org.id, rids],
      )).rows : [];
      const mineByRound = new Map(mine.map((b: any) => [b.round_id, b]));
      const outcomeByRound = new Map(outcomes.map((o: any) => [o.round_id, o]));
      const canManage = row.created_by === ctx.member.id || ctx.member.org_role === "OWNER";
      const sourceRef = row.source_room_id && source && await source(ctx, row.source_room_id)
        ? "/channels/" + row.source_room_id + "?fluxerMessage=" + row.source_message_id
        : null;
      const publication = row.publication_room_id && canManage
        ? await channels?.resolve(ctx, row.publication_room_id).catch(() => null)
        : null;
      const roundViews = [];
      for (const round of rounds) {
        const effectiveClosed =
          round.state === "CLOSED" || (round.state === "OPEN" && round.expired === true);
        let result = round.result ?? null;
        if (effectiveClosed && !round.cancelled_at && !result) {
          const ballots = (
            await ctx.c.query(
              "SELECT member_id,response FROM deliberation_ballots WHERE organization_id=$1 AND round_id=$2",
              [ctx.org.id, round.id],
            )
          ).rows;
          result = tally(
            round.method as DeliberationMethod,
            round.config as DeliberationConfig,
            round.options as DeliberationOption[],
            ballots.map((b: any) => ({
              memberId: b.member_id,
              response: b.response,
            })),
          );
        }
        const roster = voters.filter(voter => voter.round_id === round.id);
        const isEligible = roster.some(voter => voter.id === ctx.member.id);
        const ballot = mineByRound.get(round.id);
        const outcome = outcomeByRound.get(round.id);
        roundViews.push({
          id: round.id,
          deliberationId: round.deliberation_id,
          ordinal: round.ordinal,
          method: round.method,
          format: round.format,
          cancelled: round.cancelled_at !== null,
          closedByDeadline: round.deadline_notified_at !== null,
          config: round.config,
          options: round.options,
          state: round.state,
          createdBy: round.created_by,
          openedAt: iso(round.opened_at),
          closesAt: iso(round.closes_at),
          closedAt: iso(round.closed_at),
          createdAt: iso(round.created_at),
          updatedAt: iso(round.updated_at),
          version: round.version,
          expired: round.expired === true,
          ...(canManage && round.channel_card_status ? {
            channelCardStatus: round.channel_card_status,
            channelCardResultStatus: round.channel_card_result_updated_at ? "UPDATED" :
              round.channel_card_result_due_at ? "PENDING" :
                round.channel_card_result_attempts ? "UNCONFIRMED" : null,
            channelCardHref: publication && round.channel_card_target_id === publication.channelId && round.channel_card_message_id
              ? "/channels/" + row.publication_room_id + "?fluxerMessage=" + round.channel_card_message_id : null,
          } : {}),
          effectiveClosed,
          voterCount: roster.length,
          eligibleCount: roster.length,
          submittedCount: roster.filter(voter => voter.voted).length,
          isEligible,
          eligible: canManage || isEligible ? roster.map(({ id, name, voted }) => ({ id, name, voted })) : [],
          myBallot: ballot
            ? {
                response: ballot.response,
                version: ballot.version,
                castAt: iso(ballot.cast_at),
                updatedAt: iso(ballot.updated_at),
              }
            : null,
          result: effectiveClosed ? result : null,
          outcome: outcome
            ? {
                id: outcome.id,
                roundId: outcome.round_id,
                authorId: outcome.author_id,
                content: outcome.content,
                contentRich: outcome.content_rich ?? null,
                reviewAt: dateOnly(outcome.review_at),
                publishedAt: iso(outcome.published_at),
                version: outcome.version,
                createdAt: iso(outcome.created_at),
                updatedAt: iso(outcome.updated_at),
              }
            : null,
        });
      }

      return {
        deliberation: {
          id: row.id,
          title: row.title,
          description: row.description,
          descriptionRich: row.description_rich ?? null,
          createdBy: row.original_author_id ?? row.created_by,
          createdByName: row.created_by_name,
          managedBy: row.created_by,
          targetId: row.target_entity_id,
          targetName: row.target_entity_id ? (await destinations?.(ctx, [row.target_entity_id]))?.[0]?.name : undefined,
          restricted: row.audience_ids !== null,
          includeChildren: row.include_children,
          sourceHref: sourceRef,
          ...(publication ? { publicationChannel: publication.name } : {}),
          publishedAt: iso(row.published_at),
          archivedAt: iso(row.archived_at),
          createdAt: iso(row.created_at),
          updatedAt: iso(row.updated_at),
          version: row.version,
        },
        rounds: roundViews,
        canManage,
      };
    }

    app.get(base + "/plugins", (request) =>
      core.tenant(request, scope("read"), async (ctx) => ({
        enabled: await enabled(ctx),
      })),
    );

    app.get(base + "/channels/:roomId/card", (request) =>
      core.tenant(request, scope("read"), async ctx => {
        await requireEnabled(ctx);
        const roomId = id((request.params as { roomId: string }).roomId);
        return { channel: (await channels?.resolve(ctx, roomId))?.name ?? null };
      }),
    );

    async function openRounds(ctx: Ctx) {
      const { rows } = await ctx.c.query(
        `SELECT d.id, d.title, r.closes_at AS "closesAt", count(*) OVER ()::int AS total
           FROM deliberation_rounds r
           JOIN deliberations d ON d.organization_id=r.organization_id AND d.id=r.deliberation_id
          WHERE r.organization_id=$1 AND r.state='OPEN'
          ORDER BY r.closes_at NULLS LAST, d.id LIMIT 5`,
        [ctx.org.id],
      );
      return { count: rows[0]?.total ?? 0, rounds: rows.map(({ id, title, closesAt }) => ({ id, title, closesAt })) };
    }

    app.get(base + "/impact", (request) =>
      core.tenant(request, scope("read", true), openRounds),
    );

    app.post(base + "/settings", (request) =>
      core.tenant(request, scope("write", true), async (ctx) => {
        const input = parseBody(request, ["enabled"]);
        if (typeof input.enabled !== "boolean") fail(400, "INVALID_REQUEST");
        // Serialize with both ways to open a round. The preview may be stale.
        await ctx.c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", ["deliberation-settings:" + ctx.org.id]);
        if (!input.enabled && (await openRounds(ctx)).count) fail(409, "DOMAIN_INVARIANT");
        const { rows } = await ctx.c.query(
          `INSERT INTO deliberation_settings(organization_id,enabled) VALUES($1,$2)
           ON CONFLICT (organization_id) DO UPDATE SET enabled=EXCLUDED.enabled
           RETURNING enabled`,
          [ctx.org.id, input.enabled],
        );
        if (rows[0].enabled) {
          const { rows: deadlines } = await ctx.c.query(
            "SELECT created_by,closes_at FROM deliberation_rounds WHERE organization_id=$1 AND state='OPEN' AND closes_at IS NOT NULL",
            [ctx.org.id],
          );
          for (const row of deadlines)
            await scheduleDeadline(ctx, scheduling, row.created_by, row.closes_at);
        }
        return { enabled: rows[0].enabled };
      }),
    );

    app.get(base + "/formal-targets", (request) =>
      core.tenant(request, scope("read"), async ctx => {
        await requireEnabled(ctx);
        return { units: await destinations?.(ctx) ?? [] };
      }),
    );

    app.post(base + "/audience-preview", (request) =>
      core.tenant(request, scope("read"), async (ctx) => {
        await requireEnabled(ctx);
        const input = parseBody(request, ["targetId", "includeChildren"]);
        const result = await audience(ctx, input.targetId, input.includeChildren);
        return { ...result, eligibleCount: result.members.length };
      }),
    );

    app.get(base, (request) =>
      core.tenant(request, scope("read"), async (ctx) => {
        await requireEnabled(ctx);
        const query = request.query as Record<string, string>;
        const q = typeof query.q === "string" ? query.q.trim().slice(0,200) : "";
        const status = query.pending === "1" ? "pending" : query.status ?? "all";
        if (!["all","open","closed","draft","archived","pending"].includes(status))
          fail(400, "INVALID_REQUEST");
        if (query.format && query.format !== "custom" && !Object.hasOwn(deliberationFormats, query.format))
          fail(400, "INVALID_REQUEST");
        const page = Number(query.page ?? 1);
        if (!Number.isSafeInteger(page) || page < 1 || page > 10000) fail(400, "INVALID_REQUEST");
        const from = parseDeadline(query.from);
        const to = parseDeadline(query.to);
        if (from && to && from > to) fail(400,"INVALID_REQUEST");
        const params = [ctx.org.id, ctx.member.id, q,
          query.entityId ? id(query.entityId) : null, query.format ?? null, status,
          from, to, (page - 1) * 30];
        const deliberations = (await ctx.c.query(
          `SELECT d.*,a.display_name AS created_by_name
             FROM deliberations d JOIN members m
               ON m.organization_id=d.organization_id AND m.id=coalesce(d.original_author_id,d.created_by)
             JOIN accounts a ON a.id=m.account_id
            WHERE d.organization_id=$1 AND ($4::uuid IS NULL OR d.target_entity_id=$4)
              AND ($7::timestamptz IS NULL OR d.created_at >= $7)
              AND ($8::timestamptz IS NULL OR d.created_at < $8)
              AND (($6='archived')=(d.archived_at IS NOT NULL))
              AND ($3='' OR strpos(lower(d.title || ' ' || d.description), lower($3))>0
                OR EXISTS (SELECT FROM deliberation_rounds r JOIN deliberation_outcomes o
                   ON o.organization_id=r.organization_id AND o.round_id=r.id
                   WHERE r.organization_id=d.organization_id AND r.deliberation_id=d.id
                     AND strpos(lower(o.content), lower($3))>0))
              AND EXISTS (SELECT FROM deliberation_rounds r
                WHERE r.organization_id=d.organization_id AND r.deliberation_id=d.id
                  AND ($5::text IS NULL OR r.format=$5)
                  AND ($6 IN ('all','archived') OR CASE
                    WHEN $6='draft' THEN r.state='DRAFT'
                    WHEN $6='closed' THEN r.state='CLOSED' OR (r.state='OPEN' AND r.closes_at<=clock_timestamp())
                    ELSE r.state='OPEN' AND (r.closes_at IS NULL OR r.closes_at>clock_timestamp())
                      AND ($6='open' OR EXISTS (SELECT FROM deliberation_round_voters v
                        WHERE v.organization_id=$1 AND v.round_id=r.id AND v.member_id=$2 AND NOT v.voted))
                  END))
            ORDER BY d.created_at DESC,d.id DESC LIMIT 31 OFFSET $9`, params,
        )).rows;
        const selected = deliberations.slice(0,30);
        const ids = [...new Set<string>(selected.flatMap(row => row.target_entity_id ? [row.target_entity_id] : []))];
        const names = new Map((await destinations?.(ctx, ids) ?? []).map(row => [row.id, row.name]));
        const rounds = (await ctx.c.query(
          `SELECT r.*, count(v.member_id)::int AS eligible_count,
                  count(v.member_id) FILTER (WHERE v.voted)::int AS submitted_count,
                  coalesce(bool_or(v.member_id=$3),false) AS is_eligible,
                  coalesce(bool_or(v.member_id=$3 AND v.voted),false) AS has_voted,
                  (r.closes_at <= clock_timestamp()) IS TRUE AS expired
             FROM deliberation_rounds r LEFT JOIN deliberation_round_voters v
               ON v.organization_id=r.organization_id AND v.round_id=r.id
            WHERE r.organization_id=$1 AND r.deliberation_id=ANY($2::uuid[])
            GROUP BY r.organization_id,r.id ORDER BY r.deliberation_id,r.ordinal`,
          [ctx.org.id, selected.map(d => d.id), ctx.member.id],
        )).rows;
        const byDeliberation = new Map<string, any[]>();
        for (const round of rounds) {
          const list = byDeliberation.get(round.deliberation_id) ?? [];
          const effectiveClosed =
            round.state === "CLOSED" || (round.state === "OPEN" && round.expired === true);
          list.push({
            id: round.id,
            ordinal: round.ordinal,
            method: round.method,
            format: round.format,
            eligibleCount: round.eligible_count,
            submittedCount: round.submitted_count,
            isEligible: round.is_eligible,
            hasVoted: round.has_voted,
            cancelled: round.cancelled_at !== null,
            closedByDeadline: round.deadline_notified_at !== null,
            state: round.state,
            createdBy: round.created_by,
            openedAt: iso(round.opened_at),
            closesAt: iso(round.closes_at),
            closedAt: iso(round.closed_at),
            effectiveClosed,
          });
          byDeliberation.set(round.deliberation_id, list);
        }
        return {
          hasMore: deliberations.length > selected.length,
          deliberations: selected.map((d: any) => ({
            id: d.id,
            title: d.title,
            description: d.description,
            createdBy: d.original_author_id ?? d.created_by,
            createdByName: d.created_by_name,
            managedBy: d.created_by,
            targetId: d.target_entity_id,
            targetName: names.get(d.target_entity_id),
            restricted: d.audience_ids !== null,
            includeChildren: d.include_children,
            publishedAt: iso(d.published_at),
            archivedAt: iso(d.archived_at),
            createdAt: iso(d.created_at),
            updatedAt: iso(d.updated_at),
            version: d.version,
            rounds: byDeliberation.get(d.id) ?? [],
          })),
        };
      }),
    );

    app.post(base, async (request, reply) => {
      const result = await core.tenant(request, scope("write"), async (ctx) => {
        await requireEnabled(ctx);
        const input = parseBody(request, [
          "title",
          "description",
          "descriptionRich",
          "method",
          "config",
          "options","format","targetId","includeChildren","source","open","closesAt","publicationRoomId","restricted","expectedVoters",
        ]);
        const title = text(input.title, 200);
        let description = plainDescription(input.description);
        let descriptionRich: unknown = null;
        if (input.descriptionRich !== undefined && input.descriptionRich !== null) {
          const rich = richDocument(input.descriptionRich);
          descriptionRich = rich.document;
          description = rich.plain.trim();
          if ([...description].length > 20000) fail(400, "INVALID_REQUEST");
        }
        const method = parseMethod(input.method);
        const format = formatFor(input.format,method);
        const destination = await audience(ctx,input.targetId,input.includeChildren);
        const options = parseOptions(input.options);
        const config = parseConfig(method, input.config, options);
        if (input.restricted !== undefined && typeof input.restricted !== "boolean")
          fail(400, "INVALID_REQUEST");
        if (input.restricted && (!destination.targetId || input.publicationRoomId))
          fail(422, "DOMAIN_INVARIANT");
        const did = uuid();
        const rid = uuid();
        let origin: { roomId: string; messageId: string } | null = null;
        if (input.source !== undefined) {
          const roomId = id(input.source?.roomId);
          const messageId = input.source?.messageId;
          if (typeof messageId !== "string" || !/^[1-9][0-9]{15,19}$/.test(messageId))
            fail(400, "INVALID_REQUEST");
          if (!source || !await source(ctx, roomId, messageId))
            fail(404, "RESOURCE_NOT_FOUND");
          origin = { roomId, messageId };
        }
        const publicationRoomId = input.publicationRoomId === undefined ? null : id(input.publicationRoomId);
        if (publicationRoomId && (origin && origin.roomId !== publicationRoomId ||
            !await channels?.resolve(ctx, publicationRoomId))) fail(403, "ACTION_DENIED");
        await ctx.c.query(
          `INSERT INTO deliberations(organization_id,id,title,description,description_rich,created_by,
                                      target_entity_id,include_children,source_room_id,source_message_id,publication_room_id,audience_ids)
           VALUES($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9,$10,$11,$12)`,
          [
            ctx.org.id,
            did,
            title,
            description,
            descriptionRich === null ? null : JSON.stringify(descriptionRich),
            ctx.member.id,
            destination.targetId, destination.includeChildren, origin?.roomId ?? null, origin?.messageId ?? null,
            publicationRoomId, input.restricted ? [] : null,
          ],
        );
        await ctx.c.query(
          `INSERT INTO deliberation_rounds(organization_id,deliberation_id,id,ordinal,method,config,options,created_by,format,closes_at)
           VALUES($1,$2,$3,1,$4,$5::jsonb,$6::jsonb,$7,$8,$9)`,
          [
            ctx.org.id,
            did,
            rid,
            method,
            JSON.stringify(config),
            JSON.stringify(options),
            ctx.member.id, format, parseDeadline(input.closesAt),
          ],
        );
        if (input.open !== undefined && typeof input.open !== "boolean") fail(400,"INVALID_REQUEST");
        if (input.open) await openRound(ctx, did, rid, parseDeadline(input.closesAt), input.expectedVoters);
        return detail(ctx, did);
      });
      return reply.code(201).send(result);
    });

    app.get(base + "/:deliberationId", (request) =>
      core.tenant(request, scope("read"), async (ctx) => {
        await requireEnabled(ctx);
        return detail(ctx, id((request.params as any).deliberationId));
      }),
    );

    app.patch(base + "/:deliberationId", (request) =>
      core.tenant(request, scope("write"), async (ctx) => {
        await requireEnabled(ctx);
        const did = id((request.params as any).deliberationId);
        const input = parseBody(request, [
          "title","description","descriptionRich","targetId","includeChildren","restricted","method","format","options","config","closesAt",
        ]);
        const rid = (await ctx.c.query(
          "SELECT id FROM deliberation_rounds WHERE organization_id=$1 AND deliberation_id=$2 ORDER BY ordinal DESC LIMIT 1",
          [ctx.org.id, did],
        )).rows[0]?.id;
        if (!rid) fail(404, "RESOURCE_NOT_FOUND");
        await lockRound(ctx, rid);
        const row = await loadDeliberation(ctx, did);
        const round = await loadRound(ctx, did, rid);
        version(request, row.version);
        if (row.created_by !== ctx.member.id) fail(403, "ACTION_DENIED");
        if (row.published_at || row.archived_at || round.state !== "DRAFT")
          fail(422, "DOMAIN_INVARIANT");
        const destination = await audience(ctx, input.targetId === undefined ? row.target_entity_id : input.targetId,
          input.includeChildren ?? row.include_children);
        const restricted = input.restricted === undefined ? row.audience_ids !== null : input.restricted;
        if (typeof restricted !== "boolean") fail(400, "INVALID_REQUEST");
        if (restricted && (!destination.targetId || row.publication_room_id)) fail(422, "DOMAIN_INVARIANT");
        const method = input.method === undefined ? round.method : parseMethod(input.method);
        const options = input.options === undefined ? round.options : parseOptions(input.options);
        const config = parseConfig(method, input.config ?? round.config, options);
        const format = input.format === undefined && method === round.method ? round.format : formatFor(input.format,method);
        const closesAt = parseDeadline(input.closesAt === undefined ? iso(round.closes_at) : input.closesAt);
        await ctx.c.query(
          `UPDATE deliberation_rounds SET method=$3,options=$4::jsonb,config=$5::jsonb,format=$6,
              closes_at=$7,updated_at=clock_timestamp(),version=version+1 WHERE organization_id=$1 AND id=$2`,
          [ctx.org.id,rid,method,JSON.stringify(options),JSON.stringify(config),format,closesAt],
        );
        const title = input.title !== undefined ? text(input.title, 200) : row.title;
        let description = row.description;
        let descriptionRich = row.description_rich ?? null;
        if (input.descriptionRich !== undefined) {
          if (input.descriptionRich === null) descriptionRich = null;
          else {
            const rich = richDocument(input.descriptionRich);
            descriptionRich = rich.document;
            description = rich.plain.trim();
            if ([...description].length > 20000) fail(400, "INVALID_REQUEST");
          }
        } else if (input.description !== undefined) {
          description = plainDescription(input.description);
          if (description !== row.description) descriptionRich = null;
        }
        const updated = await ctx.c.query(
          `UPDATE deliberations
              SET title=$3,description=$4,description_rich=$5::jsonb,target_entity_id=$7,include_children=$8,audience_ids=$9,
                  updated_at=clock_timestamp(),version=version+1
            WHERE organization_id=$1 AND id=$2 AND version=$6
            RETURNING id`,
          [
            ctx.org.id,
            did,
            title,
            description,
            descriptionRich === null ? null : JSON.stringify(descriptionRich),
            row.version, destination.targetId, destination.includeChildren, restricted ? [] : null,
          ],
        );
        if (!updated.rowCount) fail(409, "VERSION_CONFLICT");
        return detail(ctx, did);
      }),
    );

    app.post(base + "/:deliberationId/archive", (request) =>
      core.tenant(request, scope("write"), async (ctx) => {
        await requireEnabled(ctx);
        const did = id((request.params as any).deliberationId);
        const input = readBody(request, ["archived"]);
        if (typeof input.archived !== "boolean") fail(400, "INVALID_REQUEST");
        const row = await loadDeliberation(ctx, did);
        if (row.created_by !== ctx.member.id && ctx.member.org_role !== "OWNER")
          fail(403, "ACTION_DENIED");
        const latest = (await ctx.c.query(
          "SELECT id,state FROM deliberation_rounds WHERE organization_id=$1 AND deliberation_id=$2 ORDER BY ordinal DESC LIMIT 1",
          [ctx.org.id,did],
        )).rows[0];
        if (latest) {
          await lockRound(ctx, latest.id);
          const round = await loadRound(ctx,did,latest.id);
          if (round.state === "OPEN" || (!input.archived && round.cancelled_at)) fail(422,"DOMAIN_INVARIANT");
        }
        const updated = await ctx.c.query(
          `UPDATE deliberations
              SET archived_at=CASE WHEN $3 THEN clock_timestamp() ELSE NULL END,
                  updated_at=clock_timestamp(),version=version+1
            WHERE organization_id=$1 AND id=$2 RETURNING id`,
          [ctx.org.id, did, input.archived],
        );
        if (!updated.rowCount) fail(404, "RESOURCE_NOT_FOUND");
        return detail(ctx, did);
      }),
    );

    async function openRound(ctx: Ctx, did: string, rid: string, deadline?: string | null, expectedVoters?: unknown) {
      // A row lock would also require the owner's UPDATE policy for ordinary authors.
      await ctx.c.query("SELECT pg_advisory_xact_lock_shared(hashtextextended($1,0))", ["deliberation-settings:" + ctx.org.id]);
      await requireEnabled(ctx);
      await lockRound(ctx, rid);
      const round = await loadRound(ctx, did, rid);
      const closesAt = deadline === undefined ? iso(round.closes_at) : deadline;
      if (round.created_by !== ctx.member.id) fail(403, "ACTION_DENIED");
      if (round.state !== "DRAFT" || round.cancelled_at) fail(422, "DOMAIN_INVARIANT");
      const deliberation = await loadDeliberation(ctx, did);
      if (deliberation.archived_at) fail(422, "DOMAIN_INVARIANT");
      const other = (
        await ctx.c.query(
          `SELECT 1 FROM deliberation_rounds
            WHERE organization_id=$1 AND deliberation_id=$2
              AND state IN ('DRAFT','OPEN') AND id<>$3`,
          [ctx.org.id, did, rid],
        )
      ).rowCount;
      if (other) fail(422, "DOMAIN_INVARIANT");
      const voters = await audience(ctx, deliberation.target_entity_id, deliberation.include_children);
      const audienceIds = voters.members.map(member => member.id);
      if (expectedVoters !== undefined) {
        if (!Array.isArray(expectedVoters)) return fail(400, "INVALID_REQUEST");
        const expected = new Set(expectedVoters.map(value => id(value)));
        if (expected.size !== audienceIds.length || audienceIds.some(value => !expected.has(value)))
          fail(409, "VERSION_CONFLICT");
      }
      if (!voters.members.length) fail(422, "DELIBERATION_EMPTY_AUDIENCE");
      await ctx.c.query(
        `INSERT INTO deliberation_round_voters(organization_id,round_id,member_id,added_by)
         SELECT $1,$2,unnest($4::uuid[]),$3`,
        [ctx.org.id, rid, ctx.member.id, audienceIds],
      );
      const opened = await ctx.c.query(
        `UPDATE deliberation_rounds
            SET state='OPEN',opened_at=clock_timestamp(),closes_at=$3::timestamptz,
                updated_at=clock_timestamp(),version=version+1
          WHERE organization_id=$1 AND id=$2 AND state='DRAFT'
            AND ($3::timestamptz IS NULL OR $3::timestamptz > clock_timestamp())
          RETURNING id`,
        [ctx.org.id, rid, closesAt],
      );
      if (!opened.rowCount) fail(400, "INVALID_REQUEST");
      await ctx.c.query(
        `UPDATE deliberations
            SET published_at=coalesce(published_at,clock_timestamp()),
                audience_ids=CASE WHEN audience_ids IS NULL THEN NULL ELSE $3::uuid[] END,
                updated_at=clock_timestamp(),version=version+1
          WHERE organization_id=$1 AND id=$2`,
        [ctx.org.id, did, audienceIds],
      );
      await scheduleDeadline(ctx, scheduling, round.created_by, closesAt ? new Date(closesAt) : null);
      const publication = deliberation.publication_room_id &&
        await channels?.resolve(ctx, deliberation.publication_room_id);
      if (publication) {
        await ctx.c.query(
          `UPDATE deliberation_rounds SET channel_card_status='PENDING',channel_card_target_id=$3,
                   channel_card_due_at=clock_timestamp() WHERE organization_id=$1 AND id=$2`,
          [ctx.org.id, rid, publication.channelId],
        );
        await channelCardScheduling.schedule(ctx);
      }
      await notifyVoters(
        ctx,
        "DeliberationOpened",
        did,
        rid,
        deliberation.title,
        deliberation.description || "",
      );
    }

    app.post(base + "/:deliberationId/rounds/:roundId/open", (request) =>
      core.tenant(request, scope("write"), async (ctx) => {
        await requireEnabled(ctx);
        const did = id((request.params as any).deliberationId);
        const rid = id((request.params as any).roundId);
        const input = readBody(request, ["closesAt","expectedVoters"], true);
        await openRound(ctx,did,rid,input.closesAt === undefined ? undefined : parseDeadline(input.closesAt),input.expectedVoters);
        return detail(ctx, did);
      }),
    );

    app.patch(base + "/:deliberationId/rounds/:roundId", (request) =>
      core.tenant(request, scope("write"), async (ctx) => {
        await requireEnabled(ctx);
        const did = id((request.params as any).deliberationId);
        const rid = id((request.params as any).roundId);
        const input = parseBody(request, ["closesAt"]);
        const closesAt = parseDeadline(input.closesAt);
        await lockRound(ctx,rid);
        const round = await loadRound(ctx,did,rid);
        if (round.created_by !== ctx.member.id && ctx.member.org_role !== "OWNER")
          fail(403,"ACTION_DENIED");
        version(request,round.version);
        if (round.state !== "OPEN" || round.expired || !closesAt) return fail(422,"DOMAIN_INVARIANT");
        const { rowCount } = await ctx.c.query(
          `UPDATE deliberation_rounds SET closes_at=$3,
              updated_at=clock_timestamp(),version=version+1
            WHERE organization_id=$1 AND id=$2 AND state='OPEN'
              AND $3::timestamptz>clock_timestamp()
              AND (closes_at IS NULL OR (closes_at>clock_timestamp() AND $3::timestamptz>closes_at))`,
          [ctx.org.id,rid,closesAt],
        );
        if (!rowCount) fail(422,"DOMAIN_INVARIANT");
        await scheduleDeadline(ctx,scheduling,round.created_by,new Date(closesAt));
        await core.changed(ctx,request,rid,"Deliberation.deadline-extended");
        return detail(ctx,did);
      }),
    );

    app.post(base + "/:deliberationId/rounds/:roundId/cancel", (request) =>
      core.tenant(request, scope("write"), async (ctx) => {
        await requireEnabled(ctx);
        const did = id((request.params as any).deliberationId);
        const rid = id((request.params as any).roundId);
        readBody(request, [], true);
        await lockRound(ctx,rid);
        const round = await loadRound(ctx,did,rid);
        if (round.created_by !== ctx.member.id && ctx.member.org_role !== "OWNER")
          fail(403,"ACTION_DENIED");
        if (round.cancelled_at) return detail(ctx,did);
        if (round.state === "CLOSED" || round.expired && round.state === "OPEN")
          fail(422,"DOMAIN_INVARIANT");
        const { rowCount } = await ctx.c.query(
          "SELECT 1 FROM deliberation_round_voters WHERE organization_id=$1 AND round_id=$2 AND voted LIMIT 1",
          [ctx.org.id,rid],
        );
        if (rowCount) fail(422,"DOMAIN_INVARIANT");
        // A discarded draft stays private. An opened round remains accessible by its link.
        const cancelled = await ctx.c.query(
          `UPDATE deliberation_rounds SET cancelled_at=clock_timestamp(),updated_at=clock_timestamp(),
              version=version+1,state=CASE WHEN state='OPEN' THEN 'CLOSED' ELSE state END,
              closed_at=CASE WHEN state='OPEN' THEN clock_timestamp() ELSE closed_at END
            WHERE organization_id=$1 AND id=$2
              AND (state='DRAFT' OR (state='OPEN' AND (closes_at IS NULL OR closes_at>clock_timestamp())))`,
          [ctx.org.id,rid],
        );
        if (!cancelled.rowCount) fail(422,"DOMAIN_INVARIANT");
        await queueChannelCardResult(ctx, rid);
        await ctx.c.query(
          "UPDATE deliberations SET archived_at=clock_timestamp(),version=version+1,updated_at=clock_timestamp() WHERE organization_id=$1 AND id=$2",
          [ctx.org.id,did],
        );
        await core.changed(ctx,request,rid,"Deliberation.cancelled");
        return detail(ctx,did);
      }),
    );

    app.post(base + "/:deliberationId/transfer", (request) =>
      core.tenant(request, scope("write",true), async (ctx) => {
        await requireEnabled(ctx);
        const did = id((request.params as any).deliberationId);
        const next = id(parseBody(request, ["memberId"]).memberId);
        const current = await loadDeliberation(ctx,did);
        if (current.audience_ids !== null && !current.audience_ids.includes(next)) fail(403,"ACTION_DENIED");
        if (!current.published_at) fail(422,"DOMAIN_INVARIANT");
        if (!(await ctx.c.query(
          "SELECT 1 FROM members WHERE organization_id=$1 AND id=$2 AND status='ACTIVE' AND member_type='MEMBER'",
          [ctx.org.id,next],
        )).rowCount) fail(404,"RESOURCE_NOT_FOUND");
        const rounds = (await ctx.c.query(
          "SELECT id FROM deliberation_rounds WHERE organization_id=$1 AND deliberation_id=$2 ORDER BY id",
          [ctx.org.id,did],
        )).rows;
        for (const { id: rid } of rounds) await lockRound(ctx,rid);
        await ctx.c.query(
          `UPDATE deliberations SET original_author_id=coalesce(original_author_id,created_by),created_by=$3,
              version=version+1,updated_at=clock_timestamp() WHERE organization_id=$1 AND id=$2`,
          [ctx.org.id,did,next],
        );
        const { rows: updated } = await ctx.c.query(
          `UPDATE deliberation_rounds SET created_by=$3,version=version+1,updated_at=clock_timestamp()
            WHERE organization_id=$1 AND deliberation_id=$2
            RETURNING state,closes_at,channel_card_status,channel_card_due_at,channel_card_result_due_at`,
          [ctx.org.id,did,next],
        );
        for (const round of updated) {
          if (round.state === "OPEN") await scheduleDeadline(ctx,scheduling,next,round.closes_at);
          if (round.channel_card_status === "PENDING")
            await channelCardScheduling.schedule(ctx, { memberId: next, availableAt: round.channel_card_due_at });
          if (round.channel_card_result_due_at)
            await channelCardScheduling.schedule(ctx, { memberId: next, availableAt: round.channel_card_result_due_at });
        }
        await core.changed(ctx,request,did,"Deliberation.transferred");
        return detail(ctx,did);
      }),
    );

    app.post(base + "/:deliberationId/rounds/:roundId/close", (request) =>
      core.tenant(request, scope("write"), async (ctx) => {
        await requireEnabled(ctx);
        const did = id((request.params as any).deliberationId);
        const rid = id((request.params as any).roundId);
        readBody(request, [], true);
        await lockRound(ctx, rid);
        const round = await loadRound(ctx, did, rid);
        if (
          round.created_by !== ctx.member.id &&
          ctx.member.org_role !== "OWNER"
        )
          fail(403, "ACTION_DENIED");
        if (round.state === "DRAFT" || round.cancelled_at) fail(422, "DOMAIN_INVARIANT");
        if (round.state === "OPEN") await finalizeRound(ctx, round, core, (await loadDeliberation(ctx,did)).title);
        else if (!round.result) await persistResult(ctx, round);
        return detail(ctx, did);
      }),
    );

    app.put(base + "/:deliberationId/rounds/:roundId/ballot", (request) =>
      core.tenant(request, scope("write"), async (ctx) => {
        await requireEnabled(ctx);
        const did = id((request.params as any).deliberationId);
        const rid = id((request.params as any).roundId);
        const input = parseBody(request, ["response"]);
        await lockRound(ctx, rid);
        const round = await loadRound(ctx, did, rid);
        if (round.state !== "OPEN" || round.expired) fail(409, "VERSION_CONFLICT");
        const eligible = (
          await ctx.c.query(
            `SELECT 1 FROM deliberation_round_voters
              WHERE organization_id=$1 AND round_id=$2 AND member_id=$3`,
            [ctx.org.id, rid, ctx.member.id],
          )
        ).rowCount;
        if (!eligible) fail(403, "ACTION_DENIED");
        const response = parseResponse(
          round.method,
          round.config,
          round.options,
          input.response,
        );
        const { rows } = await ctx.c.query(
          `INSERT INTO deliberation_ballots(organization_id,round_id,member_id,response)
           VALUES($1,$2,$3,$4::jsonb)
           ON CONFLICT(organization_id,round_id,member_id) DO UPDATE
             SET response=EXCLUDED.response,version=deliberation_ballots.version+1,
                 updated_at=clock_timestamp()
           RETURNING response,version,cast_at,updated_at`,
          [ctx.org.id, rid, ctx.member.id, JSON.stringify(response)],
        );
        return {
          roundId: rid,
          response: rows[0].response,
          version: rows[0].version,
          castAt: iso(rows[0].cast_at),
          updatedAt: iso(rows[0].updated_at),
        };
      }),
    );

    app.delete(base + "/:deliberationId/rounds/:roundId/ballot", (request) =>
      core.tenant(request, scope("write"), async (ctx) => {
        await requireEnabled(ctx);
        const did = id((request.params as any).deliberationId);
        const rid = id((request.params as any).roundId);
        await lockRound(ctx, rid);
        const round = await loadRound(ctx, did, rid);
        if (round.state !== "OPEN" || round.expired) fail(409, "VERSION_CONFLICT");
        const deleted = await ctx.c.query(
          `DELETE FROM deliberation_ballots
            WHERE organization_id=$1 AND round_id=$2 AND member_id=$3`,
          [ctx.org.id, rid, ctx.member.id],
        );
        return { roundId: rid, removed: !!deleted.rowCount };
      }),
    );

    app.put(base + "/:deliberationId/rounds/:roundId/outcome", (request) =>
      core.tenant(request, scope("write"), async (ctx) => {
        await requireEnabled(ctx);
        const did = id((request.params as any).deliberationId);
        const rid = id((request.params as any).roundId);
        const input = readBody(request, ["content", "contentRich", "reviewAt"]);
        let content = "";
        if (input.content !== undefined && input.content !== null) {
          content = text(input.content, 4000);
        }
        let contentRich: unknown = null;
        if (input.contentRich !== undefined && input.contentRich !== null) {
          const rich = richDocument(input.contentRich);
          contentRich = rich.document;
          if (!content) {
            content = rich.plain.trim();
            if (!content || [...content].length > 4000)
              fail(400, "INVALID_REQUEST");
          }
        }
        if (!content) fail(400, "INVALID_REQUEST");
        let reviewAt: string | null = null;
        if (input.reviewAt !== undefined && input.reviewAt !== null) {
          if (
            typeof input.reviewAt !== "string" ||
            !/^\d{4}-\d{2}-\d{2}$/.test(input.reviewAt)
          )
            fail(400, "INVALID_REQUEST");
          const parsed = new Date(input.reviewAt + "T00:00:00.000Z");
          if (
            !Number.isFinite(parsed.getTime()) ||
            parsed.toISOString().slice(0, 10) !== input.reviewAt
          )
            fail(400, "INVALID_REQUEST");
          reviewAt = input.reviewAt;
        }
        const deliberation = await loadDeliberation(ctx, did);
        await lockRound(ctx, rid);
        const round = await loadRound(ctx, did, rid);
        if (
          round.created_by !== ctx.member.id &&
          ctx.member.org_role !== "OWNER"
        )
          fail(403, "ACTION_DENIED");
        if (round.state === "DRAFT" || round.cancelled_at) fail(422, "DOMAIN_INVARIANT");
        if (round.state === "OPEN") {
          if (!round.expired) fail(422, "DOMAIN_INVARIANT");
          await finalizeRound(ctx, round, core, deliberation.title);
        } else if (!round.result) {
          await persistResult(ctx, round);
        }
        const existing = (
          await ctx.c.query(
            "SELECT id FROM deliberation_outcomes WHERE organization_id=$1 AND round_id=$2 FOR UPDATE",
            [ctx.org.id, rid],
          )
        ).rows[0];
        const richJson = contentRich === null ? null : JSON.stringify(contentRich);
        if (existing) {
          await ctx.c.query(
            `UPDATE deliberation_outcomes
                SET content=$3,content_rich=$4::jsonb,review_at=$5::date,
                    version=version+1,updated_at=clock_timestamp()
              WHERE organization_id=$1 AND round_id=$2`,
            [ctx.org.id, rid, content, richJson, reviewAt],
          );
        } else {
          await ctx.c.query(
            `INSERT INTO deliberation_outcomes(organization_id,round_id,id,author_id,content,content_rich,review_at)
             VALUES($1,$2,$3,$4,$5,$6::jsonb,$7::date)`,
            [ctx.org.id, rid, uuid(), ctx.member.id, content, richJson, reviewAt],
          );
          await notifyVoters(
            ctx,
            "DeliberationOutcomePublished",
            did,
            rid,
            deliberation.title,
            content,
          );
        }
        return detail(ctx, did);
      }),
    );
  };
}
