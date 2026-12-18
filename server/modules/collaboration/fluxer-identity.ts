import type { Ctx } from "../../src/runtime.js";

/** An opaque Fluxer subject must be obtained from a verified upstream identity,
 * never from request parameters or an email address. */
export interface FluxerBinding {
  organizationId: string;
  accountId: string;
  memberId: string;
  fluxerSubject: string;
}

/** Implementations must enforce uniqueness and make revoke/check durable and atomic. */
export interface FluxerBindingStore {
  bind(binding: FluxerBinding): Promise<void>;
  find(
    organizationId: string,
    accountId: string,
  ): Promise<FluxerBinding | null>;
  revoke(organizationId: string, accountId: string): Promise<void>;
}

function identity(ctx: Ctx) {
  if (
    ctx.principal ||
    !ctx.org?.id ||
    !ctx.account?.id ||
    !ctx.member?.id ||
    ctx.member.status !== "ACTIVE" ||
    ctx.member.account_id !== ctx.account.id ||
    ctx.member.organization_id !== ctx.org.id
  )
    throw new Error("FLUXER_ACCESS_DENIED");
  return {
    organizationId: ctx.org.id as string,
    accountId: ctx.account.id as string,
    memberId: ctx.member.id as string,
  };
}

/** Call only inside core.tenant with a cookie session, after verifying the upstream subject. */
export async function bindFluxerIdentity(
  ctx: Ctx,
  store: FluxerBindingStore,
  verifiedSubject: string,
) {
  const who = identity(ctx);
  if (
    ctx.mode !== "authorization_write" ||
    typeof verifiedSubject !== "string" ||
    !verifiedSubject.trim() ||
    verifiedSubject.length > 256
  )
    throw new Error("FLUXER_ACCESS_DENIED");
  await store.bind({ ...who, fluxerSubject: verifiedSubject });
}

/** Recheck active membership with core.tenant on every access; never trust cached grants. */
export async function authorizeFluxerIdentity(
  ctx: Ctx,
  store: FluxerBindingStore,
) {
  const who = identity(ctx);
  const binding = await store.find(who.organizationId, who.accountId);
  if (
    !binding ||
    binding.organizationId !== who.organizationId ||
    binding.accountId !== who.accountId ||
    binding.memberId !== who.memberId ||
    !binding.fluxerSubject
  )
    throw new Error("FLUXER_ACCESS_DENIED");
  return binding.fluxerSubject;
}

export async function revokeFluxerIdentity(
  ctx: Ctx,
  store: FluxerBindingStore,
) {
  const who = identity(ctx);
  if (ctx.mode !== "authorization_write")
    throw new Error("FLUXER_ACCESS_DENIED");
  await store.revoke(who.organizationId, who.accountId);
}
