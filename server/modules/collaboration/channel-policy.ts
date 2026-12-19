import type { FastifyInstance } from "fastify";
import type { Ctx, ModuleRuntime, TenantOptions } from "../../src/runtime.js";
import { body, fail, id } from "../../src/core.js";
import type {
  ChannelPolicyInput,
  ChannelPolicyView,
  ChannelCreation,
} from "../../../packages/contracts/collaboration.js";

type Rules = Omit<ChannelPolicyInput, "revision">;
async function read(ctx: Ctx): Promise<ChannelPolicyInput> {
  const {
    rows: [row],
  } = await ctx.c.query<{
    channel_policy: Rules;
    channel_policy_revision: number;
  }>(
    "SELECT channel_policy,channel_policy_revision FROM collaboration_settings WHERE organization_id=$1 AND 'chat'=ANY(enabled)",
    [ctx.org.id],
  );
  if (!row) return fail(403, "MODULE_DISABLED");
  return { ...row.channel_policy, revision: row.channel_policy_revision };
}
async function rolesEnabled(core: ModuleRuntime, ctx: Ctx) {
  const model = await core.governanceModel()?.state(ctx);
  return (
    model?.packageId === "targetteal.o2" &&
    model.rules.membership === "OCCUPANCY"
  );
}
// The client receives only its own effective scopes. Circle participation and
// representative mandates in the outer circle are not local role grants.
export async function creation(
  core: ModuleRuntime,
  ctx: Ctx,
): Promise<ChannelCreation> {
  if (ctx.member.org_role === "OWNER") return { all: true, circles: [] };
  const policy = await read(ctx);
  if (
    policy.mode === "members" ||
    (policy.mode === "selected" && policy.members.includes(ctx.member.id))
  )
    return { all: true, circles: [] };
  const circles = new Set<string>();
  if (
    policy.mode === "selected" &&
    policy.roles.length &&
    (await rolesEnabled(core, ctx))
  ) {
    const own = await core.governanceModel()?.reasons(ctx, ctx.member.id);
    const grants = new Map(policy.roles.map((r) => [r.roleId, r.circleId]));
    for (const reason of own?.reasons ?? []) {
      if (
        reason.source === "OCCUPANCY" &&
        reason.capability === "MEMBER" &&
        reason.roleId &&
        grants.get(reason.roleId) === reason.circleId
      )
        circles.add(reason.circleId);
    }
  }
  return { all: false, circles: [...circles].sort() };
}
export async function authorizeCreation(
  core: ModuleRuntime,
  ctx: Ctx,
  position: { circleId: string | null; parentId: string | null },
) {
  const access = await creation(core, ctx);
  if (access.all) return;
  if (!position.circleId || !access.circles.includes(position.circleId))
    return fail(403, "ACTION_DENIED");
  if (position.parentId) {
    const parent = await ctx.c.query(
      "SELECT 1 FROM collaboration_rooms WHERE organization_id=$1 AND id=$2 AND circle_id=$3 AND kind='channel' AND NOT archived",
      [ctx.org.id, position.parentId, position.circleId],
    );
    if (!parent.rowCount) return fail(403, "ACTION_DENIED");
  }
}
async function validate(
  core: ModuleRuntime,
  ctx: Ctx,
  input: Record<string, unknown>,
): Promise<ChannelPolicyInput> {
  const { mode, members, roles, revision } = input;
  if (
    (mode !== "members" && mode !== "owners" && mode !== "selected") ||
    !Array.isArray(members) ||
    !Array.isArray(roles) ||
    members.length > 5000 ||
    roles.length > 100 ||
    typeof revision !== "number" ||
    !Number.isSafeInteger(revision) ||
    revision < 0 ||
    revision >= 2147483647
  )
    return fail(400, "INVALID_REQUEST");
  if (mode !== "selected" && (members.length || roles.length))
    return fail(422, "DOMAIN_INVARIANT");
  const people = members.map((k) => id(k).toLowerCase());
  if (people.length) {
    const valid = await ctx.c.query(
      "SELECT id FROM members WHERE organization_id=$1 AND id=ANY($2::uuid[]) AND status='ACTIVE' AND member_type='MEMBER' AND org_role<>'OWNER'",
      [ctx.org.id, people],
    );
    if (valid.rowCount !== people.length) return fail(422, "DOMAIN_INVARIANT");
  }
  const grants: Rules["roles"] = [];
  if (roles.length) {
    const port = core.foundationStructure();
    if (!port?.readStructureEntity || !(await rolesEnabled(core, ctx)))
      return fail(422, "DOMAIN_INVARIANT");
    const seen = new Set<string>();
    for (const item of roles) {
      if (
        !item ||
        typeof item !== "object" ||
        Object.keys(item).some((k) => !["roleId", "circleId"].includes(k))
      )
        return fail(400, "INVALID_REQUEST");
      const roleId = id(item.roleId).toLowerCase(),
        circleId = id(item.circleId).toLowerCase();
      const role = (await port.readStructureEntity(ctx, roleId, "ROLE")) as
        { circleId?: string } | undefined;
      if (seen.has(roleId) || role?.circleId !== circleId)
        return fail(422, "DOMAIN_INVARIANT");
      seen.add(roleId);
      grants.push({ roleId, circleId });
    }
  }
  return { revision, mode, members: people, roles: grants };
}
export function registerChannelPolicy(
  app: FastifyInstance,
  core: ModuleRuntime,
  base: string,
  scope: (mode: "read" | "write", owner: boolean) => TenantOptions,
) {
  const path = base + "/channel-policy";
  app.get(path, (request) =>
    core.tenant(
      request,
      scope("read", true),
      async (ctx): Promise<ChannelPolicyView> => ({
        ...(await read(ctx)),
        rolesEnabled: await rolesEnabled(core, ctx),
      }),
    ),
  );
  app.post(path, (request) =>
    core.tenant(
      request,
      {
        ...scope("write", true),
        beforeReplay: async (ctx) => {
          await read(ctx);
        },
      },
      async (ctx) => {
        const current = await read(ctx);
        const { revision, ...policy } = await validate(
          core,
          ctx,
          body(request, ["mode", "members", "roles", "revision"]),
        );
        if (revision !== current.revision) return fail(409, "VERSION_CONFLICT");
        const result = await ctx.c.query(
          "UPDATE collaboration_settings SET channel_policy=$2::jsonb,channel_policy_revision=channel_policy_revision+1 WHERE organization_id=$1 AND channel_policy_revision=$3 AND 'chat'=ANY(enabled)",
          [ctx.org.id, JSON.stringify(policy), revision],
        );
        if (!result.rowCount) return fail(409, "VERSION_CONFLICT");
        return { revision: revision + 1 };
      },
    ),
  );
}
