import type { PoolClient } from "pg";

/** Read after acquiring the organization lock. Use the database clock for both gates. */
export async function readClosureAuthority(c: PoolClient, organizationId: string, actorId: string) {
  const { rows: [row] } = await c.query(`
    SELECT
      (SELECT count(*)::int FROM members WHERE organization_id = o.id
        AND org_role = 'OWNER' AND status = 'ACTIVE' AND member_type = 'MEMBER') AS owner_count,
      CASE WHEN sole_owner_closure_after > clock_timestamp() THEN sole_owner_closure_after END AS cooldown_until,
      CASE WHEN closure_requested_at + interval '48 hours' > clock_timestamp()
        THEN closure_request_id END AS pending_id,
      closure_requested_by = $2 AS requested_by_me,
      closure_requested_at + interval '48 hours' AS expires_at
    FROM organizations o WHERE id = $1
  `, [organizationId, actorId]);
  return {
    ownerCount: row.owner_count as number,
    cooldownUntil: row.owner_count === 1 ? row.cooldown_until as Date | null : null,
    pending: row.pending_id ? {
      id: row.pending_id as string, requestedByMe: row.requested_by_me as boolean, expiresAt: row.expires_at as Date,
    } : null,
  };
}
