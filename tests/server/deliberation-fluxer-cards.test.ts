import assert from "node:assert/strict";
import test from "node:test";
import { createFluxerDeliberationCards, type FluxerDeliberationCardsConfig } from "../../server/modules/collaboration/fluxer-deliberation-cards.js";
import type { Ctx } from "../../server/src/runtime.js";

const grant = {
  organizationId: "11111111-1111-4111-8111-111111111111",
  roomId: "22222222-2222-4222-8222-222222222222",
  guildId: "1000000000000001",
  channelId: "1000000000000002",
  webhookId: "1000000000000003",
  webhookToken: "webhook-token-for-test",
};
const config: FluxerDeliberationCardsConfig = {
  apiOrigin: "https://fluxer.example",
  publicOrigin: "https://orgmap.example",
  channels: [grant],
};
const card = {
  title: "Proposta de teste",
  deliberationId: "33333333-3333-4333-8333-333333333333",
  roundId: "44444444-4444-4444-8444-444444444444",
};

function tenant({ authorized = true, organizationId = grant.organizationId } = {}) {
  return {
    org: { id: organizationId },
    member: { id: "55555555-5555-4555-8555-555555555555", member_type: "MEMBER", status: "ACTIVE" },
    c: {
      async query(sql: string, params: string[]) {
        if (sql.includes("r.title")) {
          assert.deepEqual(params, [organizationId, grant.roomId]);
          return { rows: [{ name: "Operações" }] };
        }
        if (sql.includes("collaboration_fluxer_channels")) {
          assert.deepEqual(params.slice(0, 4), [organizationId, grant.roomId, grant.guildId, grant.channelId]);
          return { rowCount: authorized ? 1 : 0 };
        }
        return { rows: [] };
      },
    },
  } as unknown as Ctx;
}

test("deliberation cards require a grant and the current tenant's verified channel binding", async () => {
  const neverSend: typeof fetch = async () => { assert.fail("outbound request from a denied channel"); };
  const port = createFluxerDeliberationCards(config, undefined, neverSend)!;
  assert.equal(await port.resolve(tenant(), "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"), null);
  assert.equal(await port.resolve(tenant({ organizationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" }), grant.roomId), null);
  assert.equal(await port.resolve(tenant({ authorized: false }), grant.roomId), null);
});

test("deliberation card uses a stable nonce, validates the current webhook and confirms the actual embed", async () => {
  const requests: {url: URL; init?: RequestInit}[] = [];
  let moved = true;
  const send: typeof fetch = async (input, init) => {
    const url = new URL(input.toString());
    requests.push({url, init});
    if (init?.method === "POST") {
      const { embeds, allowed_mentions, nonce } = JSON.parse(String(init.body));
      assert.equal(nonce, card.roundId.replaceAll("-", ""));
      assert.deepEqual(allowed_mentions, { parse: [] });
      assert.equal(embeds[0].title, card.title);
      assert.equal(embeds[0].url, config.publicOrigin + "/deliberations/" + card.deliberationId + "?organizationId=" + grant.organizationId);
      return Response.json({ id: "1000000000000004", webhook_id: grant.webhookId, channel_id: grant.channelId, embeds });
    }
    return Response.json({ id: grant.webhookId, guild_id: grant.guildId, channel_id: moved ? "1000000000000005" : grant.channelId });
  };

  const target = await createFluxerDeliberationCards(config, undefined, send)!.resolve(tenant(), grant.roomId);
  assert.ok(target);
  await assert.rejects(target.publish(card), /FLUXER_CARD_WEBHOOK_MISMATCH/);
  assert.equal(requests.length, 1);
  moved = false;
  assert.equal(await target.publish(card), "1000000000000004");
  assert.equal(await target.publish(card), "1000000000000004");
  assert.equal(requests.filter(request => request.init?.method === "POST").length, 2);
  assert.ok(requests.every(request => request.init?.redirect === "error"));
});
