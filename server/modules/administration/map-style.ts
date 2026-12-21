import type { FastifyInstance } from "fastify";
import { normalizeMapStyle, normalizeMapStyleSetting, type MapStyleSetting } from "../../../packages/contracts/map-style.js";
import { body, fail, version } from "../../src/core.js";
import type { Ctx, ModuleRuntime } from "../../src/runtime.js";

/** Circles map style at `settings.display.map`. Any organization admin may
 * change it (settings.manage); older clients that omit it keep the saved one. */
export function mapStyleSetting(input: unknown, previous: unknown): MapStyleSetting | undefined {
  if (input !== undefined) return normalizeMapStyleSetting(input);
  return previous === undefined ? undefined : normalizeMapStyleSetting(previous);
}
/** Gradual release. `ORGMAP_MAP_STYLE_ORGANIZATIONS` lists organization ids
 * (comma separated) or `*` for all; unset keeps the editor off. Saved styles
 * stay stored and are drawn only where the editor is released. */
export function mapStyleReleased(organizationId: string, value = process.env.ORGMAP_MAP_STYLE_ORGANIZATIONS): boolean {
  const entries = (value ?? "").split(",").map(entry => entry.trim()).filter(Boolean);
  return entries.includes("*") || entries.includes(organizationId);
}

/** A member's own map style. Guests always see the organization's style, and
 * an organization that does not allow personal styles still keeps the saved
 * row: the client simply does not draw it. Row access is limited by RLS to the
 * member set in `orgmap.map_style_member_id`. */
const personalPath = "/api/v1/organizations/:organizationId/administration/map-style/personal";
type PersonalRow = { style: unknown; version: number } | undefined;
const member = (ctx: Ctx) => ctx.member.member_type !== "GUEST";
async function personal(ctx: Ctx): Promise<PersonalRow> {
  await ctx.c.query("SELECT set_config('orgmap.map_style_member_id',$1,true)", [ctx.member.id]);
  return (await ctx.c.query("SELECT style,version FROM administration_map_style_personal WHERE organization_id=$1 AND member_id=$2", [ctx.org.id, ctx.member.id])).rows[0];
}
const view = (row: PersonalRow) => ({ style: row ? normalizeMapStyle(row.style) : null, version: row?.version ?? 0 });
export function registerPersonalMapStyle(app: FastifyInstance, core: ModuleRuntime) {
  app.get(personalPath, r => core.tenant(r, { mode: "read", authorize: async ctx => member(ctx) }, async ctx => view(await personal(ctx))));
  // `style: null` returns the member to the organization's style.
  app.put(personalPath, r => core.tenant(r, { mode: "write", authorize: async ctx => member(ctx) }, async ctx => {
    const before = await personal(ctx);
    version(r, before?.version ?? 0);
    const b = body(r, ["style"]);
    if (b.style !== null && (typeof b.style !== "object" || Array.isArray(b.style))) fail(422, "INVALID_MAP_STYLE");
    if (b.style === null) {
      await ctx.c.query("DELETE FROM administration_map_style_personal WHERE organization_id=$1 AND member_id=$2", [ctx.org.id, ctx.member.id]);
      return view(undefined);
    }
    const style = normalizeMapStyle(b.style);
    const row = (await ctx.c.query(
      "INSERT INTO administration_map_style_personal(organization_id,member_id,style) VALUES($1,$2,$3) ON CONFLICT(organization_id,member_id) DO UPDATE SET style=excluded.style,version=administration_map_style_personal.version+1,updated_at=clock_timestamp() RETURNING style,version",
      [ctx.org.id, ctx.member.id, style])).rows[0];
    return view(row);
  }));
}
