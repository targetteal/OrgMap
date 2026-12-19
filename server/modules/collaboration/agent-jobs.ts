import type { EmitAutomation } from "./automations.js";
import { roomNotice } from "./room-notifications.js";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { body, fail, id, text, uuid } from "../../src/core.js";
import type { Ctx, ModuleRuntime, TenantOptions } from "../../src/runtime.js";
import type {
  AgentInbox,
  AgentStatus,
} from "../../../packages/contracts/agent-jobs.js";
import {
  validCursor,
  type AgentCursor,
  type AgentJob,
  type AgentResult,
} from "./agent-port.js";
import {
  targets,
  type AgentTarget,
  type AgentDirectory,
  type AgentScope,
} from "./agent-directory.js";
import { registerPersonalBots } from "./personal-bots.js";
import { destination, publishReviewed } from "./agent-apply.js";

type Row = {
  id: string;
  agent_id: string;
  binding_hash: string;
  instruction: string;
  revision: string;
  status: AgentStatus;
  receipt_id: string | null;
  remote_cursor: AgentCursor | null;
  proposal: string | null;
  lease_id: string | null;
  leased: boolean;
  created_at: Date;
  expires_at: Date;
};
type Dependencies = {
  scope: (mode: "read" | "write") => TenantOptions;
  room: (
    ctx: Ctx,
    roomId: string,
  ) => Promise<{ kind: string; personal: boolean }>;
  wake: (req: FastifyRequest) => void;
  directory?: AgentDirectory;
  emitAutomation?: EmitAutomation;
};
function clean(value: unknown) {
  const s = text(value, 6000);
  if (s.length > 6000 || s.includes("\0")) return fail(400, "INVALID_REQUEST");
  return s;
}
function params(req: FastifyRequest) {
  const p = req.params as { roomId: string; jobId?: string };
  return { roomId: id(p.roomId), jobId: p.jobId ? id(p.jobId) : undefined };
}
const select = `SELECT *,lease_until>clock_timestamp() AS leased FROM collaboration_agent_jobs
 WHERE organization_id=$1 AND room_id=$2 AND member_id=$3 AND expires_at>clock_timestamp()`;
const args = (s: AgentScope) => [s.organizationId, s.roomId, s.memberId];
async function find(ctx: Ctx, s: AgentScope, jobId: string, lock = true) {
  const { rows } = await ctx.c.query<Row>(
    select + " AND id=$4" + (lock ? " FOR UPDATE" : ""),
    [...args(s), jobId],
  );
  return rows[0] ?? fail(404, "RESOURCE_NOT_FOUND");
}
function accepted(
  result: AgentResult,
  job: AgentJob,
  prior: string | null,
): AgentResult {
  if (
    result.kind === "pending" &&
    !validCursor(result.cursor, job.commandId, result.receiptId)
  )
    return { kind: "uncertain" };
  if (result.kind === "proposal" || result.kind === "pending") {
    if (prior && prior !== result.receiptId) return { kind: "uncertain" };
    if (
      !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(result.receiptId)
    )
      return { kind: "uncertain" };
  }
  if (
    result.kind === "proposal" &&
    (result.commandId !== job.commandId ||
      result.revision !== job.revision ||
      !result.text.trim() ||
      result.text.includes("\0") ||
      result.text.length > 6000)
  )
    return { kind: "uncertain" };
  return result;
}
export function registerAgentJobs(
  app: FastifyInstance,
  core: ModuleRuntime,
  base: string,
  { scope, room, wake, directory, emitAutomation }: Dependencies,
) {
  const path = base + "/rooms/:roomId/agent-jobs";
  async function access(ctx: Ctx, req: FastifyRequest): Promise<AgentScope> {
    const { roomId } = params(req);
    const { kind, personal } = await room(ctx, roomId);
    if (personal || (kind !== "channel" && kind !== "page"))
      return fail(422, "DOMAIN_INVARIANT");
    return {
      organizationId: ctx.org.id,
      memberId: ctx.member.id,
      roomId,
      source: kind,
    };
  }
  async function pageAccess(ctx: Ctx, req: FastifyRequest) {
    const current = await access(ctx, req);
    if (current.source !== "page") return fail(422, "DOMAIN_INVARIANT");
    return current;
  }
  const personal = registerPersonalBots(app, core, path, scope, access);
  async function availableTargets(ctx: Ctx, s: AgentScope) {
    const all = targets(s, directory);
    const installed = await personal(ctx, s);
    return [...all, ...installed].filter(
      (entry, _, entries) =>
        entries.filter((t) => t.profile.id === entry.profile.id).length === 1,
    );
  }
  async function currentTarget(ctx: Ctx, s: AgentScope, row: Row) {
    return (await availableTargets(ctx, s)).find(
      (t) =>
        t.profile.id === row.agent_id && t.bindingHash === row.binding_hash,
    );
  }
  app.get(path + "/agents", (req) =>
    core.tenant(req, scope("read"), async (ctx) => {
      const s = await access(ctx, req);
      return (await availableTargets(ctx, s)).map((target) => target.profile);
    }),
  );
  app.get(path, (req) =>
    core.tenant(req, scope("read"), async (ctx): Promise<AgentInbox> => {
      const s = await access(ctx, req);
      const available = await availableTargets(ctx, s);
      const agents = available.map((target) => target.profile);
      if (s.source !== "page") return { agents, jobs: [] };
      const { rows } = await ctx.c.query<Row>(
        select + " ORDER BY created_at DESC,id DESC LIMIT 30",
        args(s),
      );
      const revision = rows.length
        ? (await destination(ctx, s)).revision
        : null;
      return {
        agents,
        jobs: rows.flatMap((r) => {
          if (
            !available.some(
              (t) =>
                t.profile.id === r.agent_id && t.bindingHash === r.binding_hash,
            )
          )
            return [];
          const status: AgentStatus =
            r.status === "applied" || r.status === "cancelled"
              ? r.status
              : r.revision !== revision
                ? "expired"
                : (r.status === "running" && !r.leased) ||
                    (r.status === "pending" && !r.remote_cursor)
                  ? "uncertain"
                  : r.status;
          return [
            {
              id: r.id,
              agentId: r.agent_id,
              status,
              instruction: r.instruction,
              createdAt: r.created_at.toISOString(),
              expiresAt: r.expires_at.toISOString(),
              ...(status === "proposal" && r.proposal
                ? { proposal: r.proposal }
                : {}),
            },
          ];
        }),
      };
    }),
  );
  const guard = (req: FastifyRequest): TenantOptions => ({
    ...scope("write"),
    beforeReplay: async (ctx, prior) => {
      const s = await pageAccess(ctx, req);
      const row = await find(ctx, s, id(prior.id), false);
      if (!(await currentTarget(ctx, s, row)))
        return fail(403, "ACTION_DENIED");
    },
  });
  app.post(path, async (req, reply) => {
    const result = await core.tenant(req, guard(req), async (ctx) => {
      const s = await pageAccess(ctx, req);
      const input = body(req, ["agentId", "instruction"]);
      const target = (await availableTargets(ctx, s)).find(
        (t) => t.profile.id === input.agentId,
      );
      if (!target) return fail(403, "ACTION_DENIED");
      const instruction = clean(input.instruction);
      const { revision } = await destination(ctx, s, true);
      const jobId = uuid();
      await ctx.c.query(
        `INSERT INTO collaboration_agent_jobs
     (organization_id,room_id,member_id,id,agent_id,binding_hash,source,instruction,revision,status,expires_at)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'queued',clock_timestamp()+interval '24 hours')`,
        [
          ...args(s),
          jobId,
          target.profile.id,
          target.bindingHash,
          s.source,
          instruction,
          revision,
        ],
      );
      return { id: jobId };
    });
    return reply.code(201).send(result);
  });
  // Lease and completion are separate transactions. No remote work while holding
  // the tenant lock, and no instruction or lease ever enters command_results.
  app.post(path + "/:jobId/advance", async (req) => {
    const { onlyPending } = body(req, ["onlyPending"]);
    if (onlyPending !== undefined && onlyPending !== true)
      return fail(400, "INVALID_REQUEST");
    const jobId = params(req).jobId!;
    const transition = {
      ...scope("write"),
      moduleManagedCreateIdempotency: true as const,
    };
    const lease = uuid();
    let admitted: AgentTarget | undefined;
    const claim = await core.tenant(req, transition, async (ctx) => {
      const s = await pageAccess(ctx, req),
        row = await find(ctx, s, jobId);
      const target = await currentTarget(ctx, s, row);
      if (!target) return fail(403, "ACTION_DENIED");
      if (
        (onlyPending && (row.status !== "pending" || !row.remote_cursor)) ||
        row.leased ||
        !["queued", "pending", "running", "uncertain"].includes(row.status)
      )
        return null;
      if (
        row.remote_cursor &&
        !validCursor(row.remote_cursor, jobId, row.receipt_id)
      )
        return fail(409, "VERSION_CONFLICT");
      if ((await destination(ctx, s, true)).revision !== row.revision)
        return fail(409, "VERSION_CONFLICT");
      await ctx.c.query(
        `UPDATE collaboration_agent_jobs SET status='running',lease_id=$3,
       lease_until=clock_timestamp()+interval '45 seconds',updated_at=clock_timestamp() WHERE organization_id=$1 AND id=$2`,
        [s.organizationId, jobId, lease],
      );
      admitted = target;
      const job: AgentJob = {
        ...s,
        agentId: row.agent_id,
        commandId: jobId,
        instruction: row.instruction,
        revision: row.revision,
      };
      return {
        job,
        receipt: row.receipt_id,
        hash: row.binding_hash,
        cursor: row.remote_cursor,
      };
    });
    if (!claim.data) return { ...claim, data: { id: jobId } };
    const { job, receipt, hash, cursor } = claim.data as {
      cursor: AgentCursor | null;
      job: AgentJob;
      receipt: string | null;
      hash: string;
    };
    const valid = async (ctx: Ctx, lock: boolean) => {
      const s = await pageAccess(ctx, req),
        row = await find(ctx, s, jobId, lock);
      if (
        row.status !== "running" ||
        row.lease_id !== lease ||
        !row.leased ||
        row.binding_hash !== hash ||
        !(await currentTarget(ctx, s, row))
      )
        return false;
      return (await destination(ctx, s, lock)).revision === job.revision;
    };
    const isCurrent = async () =>
      Boolean(
        (await core.tenant(req, transition, (ctx) => valid(ctx, false))).data,
      );
    const target = admitted as AgentTarget | undefined;
    if (!target) return fail(403, "ACTION_DENIED");
    let answer: AgentResult = { kind: "uncertain" };
    const signal = AbortSignal.timeout(30000);
    try {
      if (await isCurrent()) {
        const result = await target
          .port(isCurrent)
          .run(Object.freeze(job), signal, cursor ?? undefined);
        if (!signal.aborted) answer = accepted(result, job, receipt);
      }
    } catch {
      /* A transport failure may have occurred after admission. */
    }
    return core.tenant(req, transition, async (ctx) => {
      if (!(await valid(ctx, true))) return fail(409, "VERSION_CONFLICT");
      const result = await ctx.c.query(
        `UPDATE collaboration_agent_jobs SET status=$4,receipt_id=COALESCE($5,receipt_id),
       proposal=$6,remote_cursor=CASE WHEN $4='uncertain' THEN remote_cursor ELSE $7::jsonb END,lease_id=NULL,lease_until=NULL,updated_at=clock_timestamp()
       WHERE organization_id=$1 AND id=$2 AND lease_id=$3 AND lease_until>clock_timestamp() AND expires_at>clock_timestamp()`,
        [
          job.organizationId,
          jobId,
          lease,
          answer.kind,
          "receiptId" in answer ? answer.receiptId : null,
          answer.kind === "proposal" ? answer.text : null,
          answer.kind === "pending" ? answer.cursor : null,
        ],
      );
      if (!result.rowCount) return fail(409, "VERSION_CONFLICT");
      return { id: jobId };
    });
  });
  app.post(path + "/:jobId/cancel", (req) =>
    core.tenant(req, guard(req), async (ctx) => {
      body(req, []);
      const s = await pageAccess(ctx, req),
        jobId = params(req).jobId!;
      const current = await find(ctx, s, jobId);
      if (current.status === "applied") return fail(409, "VERSION_CONFLICT");
      await ctx.c.query(
        "UPDATE collaboration_agent_jobs SET status='cancelled',remote_cursor=NULL,proposal=NULL,lease_id=NULL,lease_until=NULL,updated_at=clock_timestamp() WHERE organization_id=$1 AND id=$2",
        [s.organizationId, jobId],
      );
      return { id: jobId };
    }),
  );
  app.post(path + "/:jobId/apply", async (req) => {
    const response = await core.tenant(req, guard(req), async (ctx) => {
      const { reviewedText } = body(req, ["reviewedText"]);
      const s = await pageAccess(ctx, req),
        jobId = params(req).jobId!,
        row = await find(ctx, s, jobId);
      const target = await currentTarget(ctx, s, row);
      if (!target) return fail(403, "ACTION_DENIED");
      if (row.status !== "proposal" || !row.proposal || !row.receipt_id)
        return fail(409, "VERSION_CONFLICT");
      const approved =
        reviewedText === undefined ? row.proposal : clean(reviewedText);
      const change = await publishReviewed(ctx, s, target.profile, row.revision, approved);
      await emitAutomation?.(ctx, s.roomId, change);
      await core.publishNotification(ctx, roomNotice(s.roomId, s.source, s.memberId));
      const result = await ctx.c.query(
        "UPDATE collaboration_agent_jobs SET status='applied',proposal=NULL,updated_at=clock_timestamp() WHERE organization_id=$1 AND id=$2 AND expires_at>clock_timestamp()",
        [s.organizationId, jobId],
      );
      if (!result.rowCount) return fail(409, "VERSION_CONFLICT");
      return { id: jobId };
    });
    wake(req);
    return response;
  });
}
