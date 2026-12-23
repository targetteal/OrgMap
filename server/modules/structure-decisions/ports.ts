import { fail } from "../../src/core.js";
import type { Ctx, ModuleRuntime } from "../../src/runtime.js";

export type Actor = { id: string; name: string };
export type StructuralRef = {
  id: string;
  name: string;
  kind: "UNIT" | "POSITION" | "CIRCLE" | "ROLE";
  parentId: string | null;
  people: Actor[];
};
type Assigned = Omit<StructuralRef, "people"> & {
  head: boolean;
  member: string | null;
  person: string | null;
};

/** Read-only structural directory. A reference never grants an application permission.
 * Unit means its current head. Circle means the occupants of its direct roles.
 * Active mandates count, and multiple bases for one person are folded inside a reference.
 */
export async function structuralRefs(
  ctx: Ctx,
  core: ModuleRuntime,
): Promise<StructuralRef[]> {
  if (ctx.member.member_type !== "MEMBER" || ctx.member.status !== "ACTIVE")
    fail(403, "ACTION_DENIED");
  const modules = (await core.organizationSettings(ctx)).settings.modules;
  const rows: Assigned[] = [];
  if (modules.organogram === true) {
    const formal = await ctx.c.query<Assigned>(
      `SELECT u.id,u.name,'UNIT' AS kind,u.parent_id AS "parentId",false AS head,NULL::uuid AS member,NULL::text AS person
      FROM organogram_units u WHERE u.organization_id=$1
      UNION ALL
      SELECT p.id,p.label,'POSITION',p.unit_id,p.head,m.id,a.display_name
      FROM organogram_positions p
      LEFT JOIN organogram_occupancies o ON o.organization_id=p.organization_id AND o.position_id=p.id AND o.starts_at<=now() AND (o.ends_at IS NULL OR o.ends_at>now())
      LEFT JOIN members m ON m.organization_id=p.organization_id AND m.id=o.member_id AND m.member_type='MEMBER' AND m.status='ACTIVE'
      LEFT JOIN accounts a ON a.id=m.account_id
      WHERE p.organization_id=$1`,
      [ctx.org.id],
    );
    rows.push(...formal.rows);
  }
  if (modules.structure !== false) {
    const circles = await ctx.c.query<Assigned>(
      `WITH active AS (
     SELECT role_id,member_id FROM occupancies WHERE organization_id=$1 AND starts_at<=now() AND (ends_at IS NULL OR ends_at>now())
     UNION
     SELECT role_id,member_id FROM structure_mandates WHERE organization_id=$1 AND starts_at<=now() AND (ends_at IS NULL OR ends_at>now()) AND (ended_at IS NULL OR ended_at>now())
   )
   SELECT e.id,e.name,e.kind,e.parent_id AS "parentId",false AS head,m.id AS member,a.display_name AS person
   FROM entities e
   LEFT JOIN active o ON o.role_id=e.id
   LEFT JOIN members m ON m.organization_id=e.organization_id AND m.id=o.member_id AND m.member_type='MEMBER' AND m.status='ACTIVE'
   LEFT JOIN accounts a ON a.id=m.account_id
   WHERE e.organization_id=$1 AND e.kind IN ('ROLE','CIRCLE') AND NOT e.archived AND (e.parent_id IS NULL OR EXISTS
     (SELECT 1 FROM entities p WHERE p.organization_id=e.organization_id AND p.id=e.parent_id AND NOT p.archived))`,
      [ctx.org.id],
    );
    rows.push(...circles.rows);
  }
  const refs = new Map<string, StructuralRef>();
  const people = new Map<string, Map<string, Actor>>();
  for (const { id, name, kind, parentId } of rows) {
    if (refs.has(id)) continue;
    refs.set(id, { id, name, kind, parentId, people: [] });
    people.set(id, new Map());
  }
  for (const row of rows) {
    if (!row.member) continue;
    const member = { id: row.member, name: row.person ?? "" };
    people.get(row.id)?.set(member.id, member);
    if (row.parentId && (row.kind === "ROLE" || row.head))
      people.get(row.parentId)?.set(member.id, member);
  }
  for (const ref of refs.values())
    ref.people = [...people.get(ref.id)!.values()].sort((a, b) =>
      a.id.localeCompare(b.id),
    );
  return [...refs.values()].sort(
    (a, b) => a.name.localeCompare(b.name, "pt-BR") || a.id.localeCompare(b.id),
  );
}
