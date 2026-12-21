import type { DeliberationUnitPort } from "../deliberation/ports.js";
import type { ModuleRuntime } from "../../src/runtime.js";
import { StructureService } from "./service.js";

export function createDeliberationUnitPort(core: ModuleRuntime): DeliberationUnitPort {
  return async (ctx, id, includeChildren) => {
    const structure = new StructureService(ctx, core);
    const units = new Set(await structure.circleScope({ circleId: id, includeSubcircles: includeChildren }));
    const target = await structure.entity(id, "CIRCLE");
    const { rows } = await ctx.c.query<{ id: string }>(
      "SELECT id FROM members WHERE organization_id=$1 AND status='ACTIVE' AND member_type='MEMBER'",
      [ctx.org.id],
    );
    const members: string[] = [];
    for (const member of rows) {
      const { reasons } = await structure.reasons(member.id);
      if (reasons.some(reason => reason.capability === "MEMBER" && units.has(reason.circleId)))
        members.push(member.id);
    }
    return { name: target.name, members };
  };
}
