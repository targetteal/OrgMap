import type { FastifyInstance, FastifyRequest } from "fastify";
import { body, fail, id } from "../../src/core.js";
import type { Ctx, ModuleRuntime, TenantOptions } from "../../src/runtime.js";
import type { AgentScope } from "./agent-directory.js";

type Grant = {
  bot_id: string;
  member_id: string;
  grant_id: string;
  label: string;
  routing_tag: string;
};
export async function grants(ctx: Ctx, s: AgentScope) {
  if (s.source !== "channel") return [];
  return (
    await ctx.c.query<Grant>(
      "SELECT bot_id,member_id,grant_id,label,routing_tag FROM collaboration_channel_bots WHERE organization_id=$1 AND room_id=$2 ORDER BY lower(label),bot_id",
      [s.organizationId, s.roomId],
    )
  ).rows;
}

export function registerChannelBots(
  app: FastifyInstance,
  core: ModuleRuntime,
  path: string,
  scope: (mode: "read" | "write") => TenantOptions,
  access: (ctx: Ctx, req: FastifyRequest) => Promise<AgentScope>,
  withdraw: (key: string, grant: string) => void,
) {
  const channel = async (ctx: Ctx, req: FastifyRequest) => {
    const s = await access(ctx, req);
    if (s.source !== "channel") return fail(422, "DOMAIN_INVARIANT");
    return s;
  };
  app.post(path + "/bots/:botId/share", async (req) => {
    const bot = id((req.params as { botId: string }).botId);
    body(req, []);
    return core.tenant(
      req,
      {
        ...scope("write"),
        beforeReplay: async (ctx, prior) => {
          const s = await channel(ctx, req);
          if (
            !(await grants(ctx, s)).some(
              (g) =>
                g.member_id === s.memberId &&
                g.bot_id === bot &&
                g.grant_id === prior.id,
            )
          )
            return fail(404, "RESOURCE_NOT_FOUND");
        },
      },
      async (ctx) => {
        const s = await channel(ctx, req);
        const params = [s.organizationId, s.roomId, s.memberId, bot];
        const result = await ctx.c.query<{ grant_id: string }>(
          `INSERT INTO collaboration_channel_bots
          (organization_id,room_id,member_id,bot_id,label,routing_tag)
          SELECT organization_id,room_id,member_id,id,label,
            encode(sha256(convert_to(id::text||':'||secret_hash,'UTF8')),'hex')
          FROM collaboration_bot_installations
          WHERE organization_id=$1 AND room_id=$2 AND member_id=$3 AND id=$4 AND source='channel'
          RETURNING grant_id`,
          params,
        );
        if (!result.rowCount) return fail(404, "RESOURCE_NOT_FOUND");
        return { id: result.rows[0].grant_id };
      },
    );
  });
  app.post(path + "/bots/:botId/unshare", async (req) => {
    const bot = id((req.params as { botId: string }).botId);
    const grant = id(body(req, ["grantId"]).grantId);
    let pending: string | undefined;
    const result = await core.tenant(
      req,
      {
        ...scope("write"),
        beforeReplay: async (ctx) => {
          await channel(ctx, req);
        },
      },
      async (ctx) => {
        const s = await channel(ctx, req);
        const removed = await ctx.c.query<{ routing_tag: string }>(
          `DELETE FROM collaboration_channel_bots WHERE organization_id=$1 AND room_id=$2 AND bot_id=$3 AND grant_id=$4 AND (member_id=$5 OR $6) RETURNING routing_tag`,
          [
            s.organizationId,
            s.roomId,
            bot,
            grant,
            s.memberId,
            ctx.member.org_role === "OWNER",
          ],
        );
        if (!removed.rowCount) return fail(404, "RESOURCE_NOT_FOUND");
        pending = removed.rows[0].routing_tag;
        return { id: grant };
      },
    );
    if (pending) withdraw(pending, grant);
    return result;
  });
}
