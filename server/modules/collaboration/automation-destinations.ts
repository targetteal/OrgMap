import { webhookHeaderError, type WebhookHeader } from "../../../packages/contracts/base-webhook-headers.js";
import type { FastifyInstance } from "fastify";
import { body, fail, id, text } from "../../src/core.js";
import type { Ctx, ModuleRuntime, TenantOptions } from "../../src/runtime.js";

type Destination = {
  id: string;
  label: string;
  state: "active" | "revoked";
  maskedUrl: string | null;
  managed: boolean;
};

export interface AutomationDestinationsPort {
  list(ctx: Ctx): Promise<Destination[]>;
  create(ctx: Ctx, label: string, url: unknown, headers?: WebhookHeader[]): Promise<{ destination: Destination; signingSecret: string }>;
  test(ctx: Ctx, destinationId: string): Promise<{
    ok: boolean;
    status: number | null;
    durationMs: number;
    error: "destination_blocked" | "timeout" | "network_error" | null;
  }>;
  revoke(ctx: Ctx, destinationId: string): Promise<Destination>;
}

async function available(ctx: Ctx) {
  if (!(await ctx.c.query(
    "SELECT 1 FROM collaboration_settings WHERE organization_id=$1 AND 'pages'=ANY(enabled)",
    [ctx.org.id],
  )).rowCount) fail(403, "MODULE_DISABLED");
}

export function registerAutomationDestinations(
  app: FastifyInstance,
  core: ModuleRuntime,
  base: string,
  tenant: (mode: "read" | "write", owner: boolean) => TenantOptions,
  destinations: AutomationDestinationsPort,
) {
  const path = base + "/automations/destinations";
  function scope(mode: "read" | "write"): TenantOptions {
    const guard = tenant(mode, true);
    return {
      ...guard,
      authorize: async ctx => !ctx.principal && await guard.authorize?.(ctx) === true,
      beforeReplay: available,
    };
  }
  app.get(path, (request, reply) => {
    reply.header("Cache-Control", "no-store");
    return core.tenant(request, scope("read"), async ctx => {
      await available(ctx);
      return { destinations: await destinations.list(ctx) };
    });
  });
  app.post(path, { bodyLimit: 32768 }, async (request, reply) => {
    reply.header("Cache-Control", "no-store");
    const input = body(request, ["action", "label", "url", "destinationId", "headers"]);
    let signingSecret: string | undefined;
    const result = await core.tenant(request, scope("write"), async ctx => {
      await available(ctx);
      if (input.action === "create" && input.destinationId === undefined) {
        if (input.headers !== undefined && webhookHeaderError(input.headers))
          return fail(400, "INVALID_WEBHOOK_HEADERS");
        const created = await destinations.create(ctx, text(input.label, 120), input.url, input.headers as WebhookHeader[] | undefined);
        signingSecret = created.signingSecret;
        await core.changed(ctx, request, created.destination.id, "BaseWebhookDestinationCreated");
        return { destination: created.destination };
      }
      if (input.headers !== undefined || input.label !== undefined || input.url !== undefined) return fail(400, "INVALID_REQUEST");
      if (input.action === "test") return { result: await destinations.test(ctx, id(input.destinationId)) };
      if (input.action === "revoke") {
        const destinationId = id(input.destinationId);
        const destination = await destinations.revoke(ctx, destinationId);
        await ctx.c.query(
          `UPDATE collaboration_automation_rules a SET state='paused'
             WHERE a.organization_id=$1 AND a.state='active' AND
               (a.destination_id=$2 OR (a.group_id IS NOT NULL AND EXISTS (
                 SELECT 1 FROM collaboration_automation_rules sibling
                  WHERE sibling.organization_id=$1 AND sibling.group_id=a.group_id
                    AND sibling.state<>'removed' AND sibling.destination_id=$2)))`,
          [ctx.org.id, destinationId],
        );
        await core.changed(ctx, request, destinationId, "BaseWebhookDestinationRevoked");
        return { destination };
      }
      return fail(400, "INVALID_REQUEST");
    });
    // The durable command receipt excludes the signing secret. Only the
    // response that committed the new destination includes it.
    if (signingSecret) result.data.signingSecret = signingSecret;
    return result;
  });
}
