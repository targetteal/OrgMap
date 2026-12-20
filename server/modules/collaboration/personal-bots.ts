import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Ctx, ModuleRuntime, TenantOptions } from "../../src/runtime.js";
import { body, digest, fail, id, text, uuid } from "../../src/core.js";
import type { AgentScope, AgentTarget } from "./agent-directory.js";
import type { AgentJob, AgentResult } from "./agent-port.js";

import { grants, registerChannelBots } from "./channel-bots.js";

type Bot = { id: string; label: string; secret_hash: string };
type Delivery = {
  job: AgentJob;
  grant?: string;
  claimed: boolean;
  current: () => Promise<boolean>;
  finish: (result: AgentResult) => void;
};
const params = (s: AgentScope) => [s.organizationId, s.roomId, s.memberId];
const where = "organization_id=$1 AND room_id=$2 AND member_id=$3";
const list = async (ctx: Ctx, s: AgentScope) =>
  (
    await ctx.c.query<Bot>(
      "SELECT id,label,secret_hash FROM collaboration_bot_installations WHERE " +
        where +
        " ORDER BY created_at,id",
      params(s),
    )
  ).rows;
function key(req: FastifyRequest) {
  const match = /^Bearer ombot_([a-f0-9-]{36})\.([0-9a-f]{64})$/.exec(
    req.headers.authorization ?? "",
  );
  if (!match || req.headers.cookie) return fail(401, "UNAUTHENTICATED");
  return digest(id(match[1]) + ":" + digest(match[2]));
}

// A live request stays on the API process that admitted it. The bot never
// receives a tenant session or access to the database. Disconnects expire.
export function registerPersonalBots(
  app: FastifyInstance,
  core: ModuleRuntime,
  path: string,
  scope: (mode: "read" | "write") => TenantOptions,
  access: (ctx: Ctx, req: FastifyRequest) => Promise<AgentScope>,
) {
  const mailbox = new Map<string, Set<Delivery>>();
  let count = 0;
  function withdraw(k: string, grant?: string) {
    for (const item of mailbox.get(k) ?? [])
      if (!grant || item.grant === grant) item.finish({ kind: "denied" });
  }
  registerChannelBots(app, core, path, scope, access, withdraw);
  const endpoint = "/api/v1/bots/requests";
  app.get(endpoint, { exposeHeadRoute: false }, async (req, reply) => {
    const k = key(req),
      item = Array.from(mailbox.get(k) ?? []).find((d) => !d.claimed);
    if (!item || item.claimed) return reply.code(204).send();
    item.claimed = true;
    if (!(await item.current()) || !mailbox.get(k)?.has(item)) {
      item.finish({ kind: "denied" });
      return reply.code(204).send();
    }
    return { commandId: item.job.commandId, instruction: item.job.instruction };
  });
  app.post(endpoint, { bodyLimit: 40000 }, async (req, reply) => {
    const k = key(req);
    const input = body(req, ["commandId", "text"]);
    const item = Array.from(mailbox.get(k) ?? []).find(
      (d) => d.job.commandId === input.commandId,
    );
    if (!item?.claimed) return fail(404, "RESOURCE_NOT_FOUND");
    const value = text(input.text, 6000);
    if (!value.trim() || value.includes("\0") || value.length > 6000)
      return fail(400, "INVALID_REQUEST");
    if (!(await item.current()) || !mailbox.get(k)?.has(item))
      return fail(409, "VERSION_CONFLICT");
    const { commandId, revision } = item.job;
    item.finish({
      kind: "proposal",
      commandId,
      receiptId: commandId,
      revision,
      text: value,
    });
    return reply.code(204).send();
  });
  app.post(path + "/bots", async (req, reply) => {
    const result = await core.tenant(
      req,
      {
        ...scope("write"),
        beforeReplay: async (ctx, prior) => {
          const s = await access(ctx, req);
          if (!(await list(ctx, s)).some((b) => b.id === prior.id))
            return fail(404, "RESOURCE_NOT_FOUND");
        },
      },
      async (ctx) => {
        const s = await access(ctx, req);
        const input = body(req, ["label", "secretHash"]);
        const label = text(input.label, 64).trim();
        if (
          !label ||
          /[\p{Cc}\p{Cf}]/u.test(label) ||
          typeof input.secretHash !== "string" ||
          !/^[a-f0-9]{64}$/.test(input.secretHash)
        )
          return fail(400, "INVALID_REQUEST");
        if ((await list(ctx, s)).length >= 12)
          return fail(409, "STATE_CONFLICT");
        const botId = uuid();
        await ctx.c.query(
          "INSERT INTO collaboration_bot_installations (organization_id,room_id,member_id,id,source,label,secret_hash) VALUES ($1,$2,$3,$4,$5,$6,$7)",
          [...params(s), botId, s.source, label, input.secretHash],
        );
        return { id: botId };
      },
    );
    return reply.code(201).send(result);
  });
  app.post(path + "/bots/:botId/revoke", async (req) => {
    const input = req.params as { roomId: string; botId: string };
    const roomId = id(input.roomId), botId = id(input.botId);
    body(req, []);
    let pending: string | undefined;
    // An owner removed from a private channel can still invalidate their own
    // credential. The installation RLS and member key protect the delete.
    // No room lookup or metadata is needed for this operation.
    const result = await core.tenant(
      req,
      scope("write"),
      async (ctx) => {
        const removed = await ctx.c.query<Bot>(
          "DELETE FROM collaboration_bot_installations WHERE " +
            where +
            " AND id=$4 RETURNING secret_hash",
          [ctx.org.id, roomId, ctx.member.id, botId],
        );
        if (!removed.rowCount) return fail(404, "RESOURCE_NOT_FOUND");
        pending = digest(botId + ":" + removed.rows[0].secret_hash);
        return { id: botId };
      },
    );
    if (pending) withdraw(pending);
    return result;
  });
  return async (ctx: Ctx, s: AgentScope): Promise<AgentTarget[]> => {
    const shared = await grants(ctx, s);
    const personal = (await list(ctx, s)).map((b) => ({
      id: b.id,
      label: b.label,
      k: digest(b.id + ":" + b.secret_hash),
      own: true,
      share: shared.find((g) => g.bot_id === b.id),
    }));
    const others = shared
      .filter((g) => g.member_id !== s.memberId)
      .map((g) => ({
        id: g.bot_id,
        label: g.label,
        k: g.routing_tag,
        own: false,
        share: g,
      }));
    return [...personal, ...others].map((bot) => {
      const { k, share, own } = bot;
      const grant = own ? undefined : share?.grant_id;
      return {
        profile: {
          id: "bot_" + bot.id,
          provider: "external",
          label: bot.label,
          ...(own ? { installationId: bot.id } : {}),
          ...(share
            ? {
                channelGrant: {
                  id: share.grant_id,
                  sharedBy: share.member_id,
                  canWithdraw: own || ctx.member.org_role === "OWNER",
                },
              }
            : {}),
          description: share
            ? "Bot compartilhado neste canal. O responsável pela conexão pode processar o texto do pedido."
            : "Bot pessoal conectado apenas a este espaço.",
        },
        bindingHash: digest(
          JSON.stringify([
            ...params(s),
            s.source,
            k,
            bot.label,
            ...(grant ? [grant] : []),
          ]),
        ),
        port: (current) => ({
          async run(job, signal) {
            const queue = mailbox.get(k) ?? new Set<Delivery>();
            if (
              signal.aborted ||
              queue.size >= 12 ||
              count >= 500 ||
              Array.from(queue).some((d) => d.job.memberId === job.memberId)
            )
              return { kind: "blocked" };
            return new Promise<AgentResult>((resolve) => {
              const abort = () =>
                finish({ kind: item.claimed ? "uncertain" : "failed" });
              const finish = (result: AgentResult) => {
                if (!mailbox.get(k)?.has(item)) return;
                queue.delete(item);
                count--;
                if (!queue.size) mailbox.delete(k);
                signal.removeEventListener("abort", abort);
                resolve(result);
              };
              const item: Delivery = {
                job,
                grant,
                current,
                claimed: false,
                finish,
              };
              queue.add(item);
              count++;
              mailbox.set(k, queue);
              signal.addEventListener("abort", abort, { once: true });
            });
          },
        }),
      };
    });
  };
}
