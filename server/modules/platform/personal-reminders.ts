import type { Ctx } from "../../src/runtime.js";
import { uuid } from "../../src/core.js";
import type { ResourceRegistry } from "./ports.js";
import { effectivePreference } from "./notifications.js";
import { normalizeNotificationContext } from "./notification-presentation.js";
import type { ReminderState } from "../../../packages/contracts/date-reminder.js";
import type { NotificationContext } from "../../../packages/contracts/notifications.js";

type Target = { roomId: string; key: string };
type Reminder = {
  minutes: number;
  availableAt: Date;
  source: { value: string };
  context: NotificationContext;
};

export function personalReminders(registry: ResourceRegistry) {
  const params = (ctx: Ctx, t: Target) => [
    ctx.org.id,
    ctx.member.id,
    t.roomId,
    t.key,
  ];
  const where = `organization_id=$1 AND recipient_id=$2 AND resource_type='collaboration-room' AND resource_id=$3
    AND event='KnowledgeDateReminder' AND channel='IN_APP' AND state='PENDING' AND context->>'reminderKey'=$4`;
  return {
    async read(ctx: Ctx, target: Target): Promise<ReminderState> {
      const { rows } = await ctx.c.query(
        `SELECT available_at,context FROM platform_deliveries WHERE ${where} LIMIT 1`,
        params(ctx, target),
      );
      if (!rows[0]) return null;
      const { available_at, context } = rows[0];
      return {
        availableAt: new Date(available_at).toISOString(),
        minutes: context.minutes,
        value: context.reminderSource.value,
      };
    },
    async replace(ctx: Ctx, target: Target, next: Reminder | null) {
      if (
        next &&
        !(
          await effectivePreference(
            ctx,
            ctx.member.id,
            "KnowledgeDateReminder",
            "IN_APP",
            registry,
          )
        ).enabled
      )
        return false;
      // Serialize changes to this recipient's reminder only. Never modify any
      // other notification or enqueue mail, even if email is enabled globally.
      await ctx.c.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1,0))",
        [params(ctx, target).join("/")],
      );
      await ctx.c.query(
        `UPDATE platform_deliveries SET state='SUPPRESSED',lease_token=NULL,lease_until=NULL WHERE ${where}`,
        params(ctx, target),
      );
      if (next) {
        const context = {
          ...normalizeNotificationContext(next.context),
          reminderKey: target.key,
          reminderSource: next.source,
          minutes: next.minutes,
        };
        await ctx.c.query(
          `INSERT INTO platform_deliveries(organization_id,id,event_id,recipient_id,channel,resource_type,resource_id,event,nominal,context,available_at)
          VALUES($1,$2,$3,$4,'IN_APP','collaboration-room',$5,'KnowledgeDateReminder',true,$6,$7)`,
          [
            ctx.org.id,
            uuid(),
            uuid(),
            ctx.member.id,
            target.roomId,
            JSON.stringify(context),
            next.availableAt,
          ],
        );
      }
      return true;
    },
  };
}
