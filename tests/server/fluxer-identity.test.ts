import { test } from "node:test";
import assert from "node:assert/strict";
import {
  bindFluxerIdentity,
  authorizeFluxerIdentity,
  revokeFluxerIdentity,
  type FluxerBinding,
  type FluxerBindingStore,
} from "../../server/modules/collaboration/fluxer-identity.js";
import type { Ctx } from "../../server/src/runtime.js";

test("binding is tenant scoped, requires active membership and revokes", async () => {
  const rows = new Map<string, FluxerBinding>();
  const key = (o: string, a: string) => `${o}/${a}`;
  const store: FluxerBindingStore = {
    async bind(b) {
      rows.set(key(b.organizationId, b.accountId), b);
    },
    async find(o, a) {
      return rows.get(key(o, a)) ?? null;
    },
    async revoke(o, a) {
      rows.delete(key(o, a));
    },
  };
  const ctx = {
    org: { id: "org1" },
    account: { id: "account" },
    member: {
      id: "member",
      account_id: "account",
      organization_id: "org1",
      status: "ACTIVE",
    },
    mode: "authorization_write",
  } as Ctx;
  await bindFluxerIdentity(ctx, store, "verified-subject");
  assert.equal(await authorizeFluxerIdentity(ctx, store), "verified-subject");
  await assert.rejects(
    authorizeFluxerIdentity({ ...ctx, org: { id: "org2" } }, store),
  );
  await assert.rejects(
    authorizeFluxerIdentity(
      { ...ctx, member: { ...ctx.member, status: "INACTIVE" } },
      store,
    ),
  );
  await assert.rejects(
    bindFluxerIdentity({ ...ctx, mode: "read" }, store, "subject"),
  );
  await revokeFluxerIdentity(ctx, store);
  await assert.rejects(authorizeFluxerIdentity(ctx, store));
});
