import type { WebhookHeader } from "../../../packages/contracts/base-webhook-headers.js";
import { randomBytes } from "node:crypto";
import type { Ctx } from "../../src/runtime.js";
import { fail, uuid } from "../../src/core.js";
import type { DeliveryConfigurations } from "./delivery.js";
import type { ScopeSchedulingPort } from "../platform/scheduling.js";
import { openBaseWebhook, sealBaseWebhook } from "./base-webhook-secrets.js";
import { parseBaseWebhookUrl, sendBaseWebhook } from "./base-webhook-transport.js";

type Destination = {
  id: string; label: string; state: string; base_webhook_masked_url: string | null;
};
const fields = "id,label,state,base_webhook_masked_url";
function summary(row: Destination) {
  return {
    id: row.id, label: row.label,
    state: row.state === "REVOKED" ? "revoked" as const : "active" as const,
    maskedUrl: row.base_webhook_masked_url, managed: row.base_webhook_masked_url !== null,
  };
}

// A calendar or SSO connection must never implicitly receive knowledge events.
export function baseDeliveries(
  configuration: DeliveryConfigurations,
  scheduling: ScopeSchedulingPort,
  transport = sendBaseWebhook,
) {
  function authorize(ctx: Ctx) {
    if (ctx.member.org_role !== "OWNER" || ctx.member.member_type !== "MEMBER" || ctx.principal)
      fail(403, "ACTION_DENIED");
  }
  function enabled(org: string, id: string) {
    const destination = configuration[org + ":" + id];
    if (!destination?.baseAutomations || !destination.secret) return false;
    try {
      const url = new URL(destination.endpoint);
      return (
        !url.username &&
        !url.password &&
        !url.hash &&
        (url.protocol === "https:" ||
          !!(
            destination.allowLocalHttp &&
            url.protocol === "http:" &&
            ["localhost", "127.0.0.1"].includes(url.hostname)
          ))
      );
    } catch {
      return false;
    }
  }
  async function rows(ctx: Ctx) {
    const result = await ctx.c.query<Destination>(
      `SELECT ${fields} FROM interop_connections WHERE organization_id=$1 AND provider='LOCAL' ORDER BY label,id`,
      [ctx.org.id],
    );
    return result.rows.filter(row => row.base_webhook_masked_url !== null ||
      (row.state !== "REVOKED" && enabled(ctx.org.id, row.id)));
  }
  return {
    async list(ctx: Ctx) {
      authorize(ctx);
      return (await rows(ctx)).map(summary);
    },
    async create(ctx: Ctx, label: string, urlInput: unknown, custom: WebhookHeader[] = []) {
      authorize(ctx);
      const url = parseBaseWebhookUrl(urlInput);
      if (!url) return fail(400, "INVALID_PROVIDER_URL");
      const id = uuid();
      const secret = randomBytes(32).toString("base64url");
      const headers = Object.fromEntries(custom.map(({ name, value }) => [name, value]));
      const credentials = await sealBaseWebhook(ctx.org.id, id, { endpoint: url.href, secret, headers }, true)
        .catch(() => fail(503, "BASE_WEBHOOK_KEY_UNAVAILABLE"));
      const result = await ctx.c.query<Destination>(
        `INSERT INTO interop_connections
           (organization_id,id,provider,label,state,base_webhook_masked_url,base_webhook_credentials)
         VALUES($1,$2,'LOCAL',$3,'CONFIGURED',$4,$5) RETURNING ${fields}`,
        [ctx.org.id, id, label, url.origin + "/…", credentials],
      );
      return { destination: summary(result.rows[0]), signingSecret: secret };
    },
    async test(ctx: Ctx, destinationId: string) {
      authorize(ctx);
      const { rows: [row] } = await ctx.c.query<{ base_webhook_credentials: string }>(
        `SELECT base_webhook_credentials FROM interop_connections WHERE organization_id=$1 AND id=$2
           AND provider='LOCAL' AND state='CONFIGURED' AND base_webhook_credentials IS NOT NULL`,
        [ctx.org.id, destinationId],
      );
      if (!row) return fail(404, "RESOURCE_NOT_FOUND");
      const credentials = await openBaseWebhook(ctx.org.id, destinationId, row.base_webhook_credentials)
        .catch(() => fail(503, "BASE_WEBHOOK_CREDENTIALS_UNAVAILABLE"));
      const eventId = "base.webhook.test:" + uuid();
      const payload = Buffer.from(JSON.stringify({ event: "webhook.test", test: true, occurredAt: new Date().toISOString() }));
      const { ok, status, durationMs, error } = await transport(credentials.endpoint, credentials.secret, eventId, payload, credentials.headers);
      return { ok, status, durationMs, error };
    },
    async revoke(ctx: Ctx, destinationId: string) {
      authorize(ctx);
      const { rows: [row] } = await ctx.c.query<Destination>(
        `UPDATE interop_connections SET state='REVOKED',base_webhook_credentials=NULL,version=version+(state<>'REVOKED')::int
           WHERE organization_id=$1 AND id=$2 AND provider='LOCAL' AND base_webhook_masked_url IS NOT NULL
           RETURNING ${fields}`,
        [ctx.org.id, destinationId],
      );
      if (!row) return fail(404, "RESOURCE_NOT_FOUND");
      await ctx.c.query(
        `UPDATE interop_deliveries SET state='REVOKED',lease_token=NULL,lease_until=NULL,last_error='DESTINATION_REVOKED',version=version+1
           WHERE organization_id=$1 AND connection_id=$2 AND state IN ('PENDING','FAILED','SENDING')`,
        [ctx.org.id, destinationId],
      );
      return summary(row);
    },
    async statuses(ctx: Ctx, ids: string[]): Promise<Record<string, string>> {
      if (ctx.member.org_role !== "OWNER" || !ids.length) return {};
      const result = await ctx.c.query<{ id: string; state: string }>(
        "SELECT id,state FROM interop_deliveries WHERE organization_id=$1 AND id=ANY($2::uuid[]) AND event_id LIKE 'base.automation:%'",
        [ctx.org.id, ids],
      );
      return Object.fromEntries(
        result.rows.map((r) => [r.id, r.state.toLowerCase()]),
      );
    },
    async destinations(ctx: Ctx) {
      if (ctx.member.org_role !== "OWNER") return [];
      return (await rows(ctx)).filter(row => row.state !== "REVOKED").map(({ id, label }) => ({ id, label }));
    },
    async enqueue(
      ctx: Ctx,
      input: {
        ownerId: string;
        connectionId: string;
        eventId: string;
        payload: Record<string, unknown>;
      },
    ) {
      const { ownerId, connectionId, eventId, payload } = input;
      if (!eventId.startsWith("base.automation:")) return null;
      const result = await ctx.c.query(
        `INSERT INTO interop_deliveries(organization_id,id,connection_id,event_id,payload,owner_member_id)
         SELECT organization_id,$2,id,$4,$5,$6 FROM interop_connections
         WHERE organization_id=$1 AND id=$3 AND provider='LOCAL' AND state<>'REVOKED'
           AND (base_webhook_credentials IS NOT NULL OR (base_webhook_masked_url IS NULL AND $7))
         ON CONFLICT(organization_id,connection_id,event_id) DO UPDATE SET event_id=excluded.event_id
         RETURNING id`,
        [ctx.org.id, uuid(), connectionId, eventId, payload, ownerId, enabled(ctx.org.id, connectionId)],
      );
      if (!result.rows.length) return null;
      await scheduling.schedule(ctx, { memberId: ownerId });
      return result.rows[0].id as string;
    },
  };
}
