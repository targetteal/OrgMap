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

export function createDeliberationModule(): OrgMapModule {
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

    async function loadDeliberation(ctx: Ctx, did: string) {
      const row = (
        await ctx.c.query(
          "SELECT * FROM deliberations WHERE organization_id=$1 AND id=$2",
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

    async function lockRound(ctx: Ctx, rid: string) {
      await ctx.c.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1::text,0::bigint))",
        ["deliberation:" + rid],
      );
    }

    async function persistResult(ctx: Ctx, round: any) {
      const ballots = (
        await ctx.c.query(
          "SELECT member_id,response FROM deliberation_ballots WHERE organization_id=$1 AND round_id=$2",
          [ctx.org.id, round.id],
        )
      ).rows;
      const result = tally(
        round.method as DeliberationMethod,
        round.config as DeliberationConfig,
        round.options as DeliberationOption[],
        ballots.map((b: any) => ({ memberId: b.member_id, response: b.response })),
      );
      await ctx.c.query(
        `UPDATE deliberation_rounds
            SET result=$3::jsonb,version=version+1,updated_at=clock_timestamp()
          WHERE organization_id=$1 AND id=$2`,
        [ctx.org.id, round.id, JSON.stringify(result)],
      );
    }

    async function finalizeRound(ctx: Ctx, round: any) {
      const closed = (
        await ctx.c.query(
          `UPDATE deliberation_rounds
              SET state='CLOSED',
                  closed_at=CASE WHEN closes_at IS NOT NULL AND closes_at <= clock_timestamp()
                                  THEN closes_at ELSE clock_timestamp() END,
                  updated_at=clock_timestamp()
            WHERE organization_id=$1 AND id=$2 AND state='OPEN'
            RETURNING *`,
          [ctx.org.id, round.id],
        )
      ).rows[0];
      if (closed) await persistResult(ctx, closed);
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
        ref: { type: "deliberation", id: did },
        recipients: voters.map((row: any) => ({
          memberId: row.member_id,
          nominal: true,
        })),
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
      const counts = rids.length
        ? (
            await ctx.c.query(
              `SELECT round_id,count(*)::int AS count FROM deliberation_round_voters
                WHERE organization_id=$1 AND round_id=ANY($2::uuid[]) GROUP BY round_id`,
              [ctx.org.id, rids],
            )
          ).rows
        : [];
      const mineByRound = new Map(mine.map((b: any) => [b.round_id, b]));
      const outcomeByRound = new Map(outcomes.map((o: any) => [o.round_id, o]));
      const countByRound = new Map(counts.map((c: any) => [c.round_id, c.count]));

      const roundViews = [];
      for (const round of rounds) {
        const effectiveClosed =
          round.state === "CLOSED" || (round.state === "OPEN" && round.expired === true);
        let result = round.result ?? null;
        if (effectiveClosed && !result) {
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
        const ballot = mineByRound.get(round.id);
        const outcome = outcomeByRound.get(round.id);
        roundViews.push({
          id: round.id,
          deliberationId: round.deliberation_id,
          ordinal: round.ordinal,
          method: round.method,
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
          effectiveClosed,
          voterCount: countByRound.get(round.id) ?? 0,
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
          createdBy: row.created_by,
          publishedAt: iso(row.published_at),
          archivedAt: iso(row.archived_at),
          createdAt: iso(row.created_at),
          updatedAt: iso(row.updated_at),
          version: row.version,
        },
        rounds: roundViews,
        canManage:
          row.created_by === ctx.member.id || ctx.member.org_role === "OWNER",
      };
    }

    app.get(base + "/plugins", (request) =>
      core.tenant(request, scope("read"), async (ctx) => ({
        enabled: await enabled(ctx),
      })),
    );

    app.post(base + "/settings", (request) =>
      core.tenant(request, scope("write", true), async (ctx) => {
        const input = parseBody(request, ["enabled"]);
        if (typeof input.enabled !== "boolean") fail(400, "INVALID_REQUEST");
        const { rows } = await ctx.c.query(
          `INSERT INTO deliberation_settings(organization_id,enabled) VALUES($1,$2)
           ON CONFLICT (organization_id) DO UPDATE SET enabled=EXCLUDED.enabled
           RETURNING enabled`,
          [ctx.org.id, input.enabled],
        );
        return { enabled: rows[0].enabled };
      }),
    );

    app.get(base, (request) =>
      core.tenant(request, scope("read"), async (ctx) => {
        await requireEnabled(ctx);
        const deliberations = (
          await ctx.c.query(
            "SELECT * FROM deliberations WHERE organization_id=$1 ORDER BY created_at DESC,id DESC",
            [ctx.org.id],
          )
        ).rows;
        const rounds = (
          await ctx.c.query(
            `SELECT id,deliberation_id,ordinal,method,state,opened_at,closes_at,closed_at,created_by,
                    (closes_at IS NOT NULL AND closes_at <= clock_timestamp()) AS expired
               FROM deliberation_rounds WHERE organization_id=$1
              ORDER BY deliberation_id,ordinal`,
            [ctx.org.id],
          )
        ).rows;
        const byDeliberation = new Map<string, any[]>();
        for (const round of rounds) {
          const list = byDeliberation.get(round.deliberation_id) ?? [];
          const effectiveClosed =
            round.state === "CLOSED" || (round.state === "OPEN" && round.expired === true);
          list.push({
            id: round.id,
            ordinal: round.ordinal,
            method: round.method,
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
          deliberations: deliberations.map((d: any) => ({
            id: d.id,
            title: d.title,
            description: d.description,
            createdBy: d.created_by,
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
          "options",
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
        const options = parseOptions(input.options);
        const config = parseConfig(method, input.config, options);
        const did = uuid();
        const rid = uuid();
        await ctx.c.query(
          `INSERT INTO deliberations(organization_id,id,title,description,description_rich,created_by)
           VALUES($1,$2,$3,$4,$5::jsonb,$6)`,
          [
            ctx.org.id,
            did,
            title,
            description,
            descriptionRich === null ? null : JSON.stringify(descriptionRich),
            ctx.member.id,
          ],
        );
        await ctx.c.query(
          `INSERT INTO deliberation_rounds(organization_id,deliberation_id,id,ordinal,method,config,options,created_by)
           VALUES($1,$2,$3,1,$4,$5::jsonb,$6::jsonb,$7)`,
          [
            ctx.org.id,
            did,
            rid,
            method,
            JSON.stringify(config),
            JSON.stringify(options),
            ctx.member.id,
          ],
        );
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
        const row = await loadDeliberation(ctx, did);
        version(request, row.version);
        if (row.created_by !== ctx.member.id) fail(403, "ACTION_DENIED");
        if (row.published_at) fail(422, "DOMAIN_INVARIANT");
        const input = parseBody(request, ["title", "description", "descriptionRich"]);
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
        }
        const updated = await ctx.c.query(
          `UPDATE deliberations
              SET title=$3,description=$4,description_rich=$5::jsonb,
                  updated_at=clock_timestamp(),version=version+1
            WHERE organization_id=$1 AND id=$2 AND version=$6
            RETURNING id`,
          [
            ctx.org.id,
            did,
            title,
            description,
            descriptionRich === null ? null : JSON.stringify(descriptionRich),
            row.version,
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

    app.post(base + "/:deliberationId/rounds/:roundId/open", (request) =>
      core.tenant(request, scope("write"), async (ctx) => {
        await requireEnabled(ctx);
        const did = id((request.params as any).deliberationId);
        const rid = id((request.params as any).roundId);
        const input = readBody(request, ["closesAt"], true);
        let closesAt: string | null = null;
        if (input.closesAt !== undefined && input.closesAt !== null) {
          if (typeof input.closesAt !== "string") fail(400, "INVALID_REQUEST");
          const parsed = new Date(input.closesAt);
          if (!Number.isFinite(parsed.getTime())) fail(400, "INVALID_REQUEST");
          closesAt = parsed.toISOString();
        }
        await lockRound(ctx, rid);
        const round = await loadRound(ctx, did, rid);
        if (round.created_by !== ctx.member.id) fail(403, "ACTION_DENIED");
        if (round.state !== "DRAFT") fail(422, "DOMAIN_INVARIANT");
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
        await ctx.c.query(
          `INSERT INTO deliberation_round_voters(organization_id,round_id,member_id,added_by)
           SELECT $1,$2,m.id,$3 FROM members m
            WHERE m.organization_id=$1 AND m.status='ACTIVE' AND m.member_type='MEMBER'`,
          [ctx.org.id, rid, ctx.member.id],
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
                  updated_at=clock_timestamp(),version=version+1
            WHERE organization_id=$1 AND id=$2`,
          [ctx.org.id, did],
        );
        await notifyVoters(
          ctx,
          "DeliberationOpened",
          did,
          rid,
          deliberation.title,
          deliberation.description || "",
        );
        return detail(ctx, did);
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
        if (round.state === "DRAFT") fail(422, "DOMAIN_INVARIANT");
        if (round.state === "OPEN") await finalizeRound(ctx, round);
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
        if (round.state === "DRAFT") fail(422, "DOMAIN_INVARIANT");
        if (round.state === "OPEN") {
          if (!round.expired) fail(422, "DOMAIN_INVARIANT");
          await finalizeRound(ctx, round);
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
