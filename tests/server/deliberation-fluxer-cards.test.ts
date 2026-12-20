import assert from "node:assert/strict";
import test from "node:test";
import { createFluxerDeliberationCards, type FluxerDeliberationCardsConfig } from "../../server/modules/collaboration/fluxer-deliberation-cards.js";
import type { Ctx } from "../../server/src/runtime.js";
import { channelCardResult } from "../../server/modules/deliberation/channel-card-result.js";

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
    org: { id: organizationId, locale: "pt-BR" },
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

test("result projection ranks aggregate values, retains ties and excludes ballot authors and reasons", () => {
  const result = channelCardResult({
    method: "SCORE",
    totalBallots: 3,
    options: [
      { label: "Menor média", mean: 4, sum: 12 },
      { label: "Primeira", mean: 6.125, sum: 18.375 },
      { label: "Segunda", mean: 6.125, sum: 18.375 },
    ],
    reasons: [{ memberId: "private-member", reason: "private-reason" }],
  }, 6);
  assert.deepEqual(result, {
    ballots: 3, eligible: 6, metric: "average", tied: true,
    options: [{ label: "Primeira", value: 6.125 }, { label: "Segunda", value: 6.125 }, { label: "Menor média", value: 4 }],
  });
  assert.deepEqual(channelCardResult({ method: "CHOOSE", totalBallots: 0, options: [{ label: "A", count: 0 }] }, 6),
    { ballots: 0, eligible: 6, metric: "count", tied: false, options: [] });
});

test("closed card edits only the stored Fluxer message for this deliberation", async () => {
  const messageId = "1000000000000004";
  const destination = config.publicOrigin + "/deliberations/" + card.deliberationId + "?organizationId=" + grant.organizationId;
  const storedMessage = { id: messageId, webhook_id: grant.webhookId, channel_id: grant.channelId };
  let currentLink = config.publicOrigin + "/deliberations/other";
  let edits = 0;
  const transport: typeof fetch = async (input, init) => {
    const url = new URL(input.toString());
    if (!url.pathname.includes("/messages/")) return Response.json({ id: grant.webhookId, guild_id: grant.guildId, channel_id: grant.channelId });
    assert.ok(url.pathname.endsWith("/messages/" + messageId));
    if (init?.method !== "PATCH") return Response.json({ ...storedMessage, embeds: [{ url: currentLink }] });
    edits++;
    const payload = JSON.parse(String(init.body));
    assert.equal(payload.nonce, undefined);
    assert.deepEqual(payload.allowed_mentions, { parse: [] });
    assert.equal(payload.embeds[0].description, "Votação encerrada\nParticipação: 1/2");
    assert.equal(payload.embeds[0].fields[0].value, "Apoiar · **1**\nAjustar · **0**");
    return Response.json({ ...storedMessage, embeds: payload.embeds });
  };
  const target = await createFluxerDeliberationCards(config, undefined, transport)!.resolve(tenant(), grant.roomId);
  assert.ok(target);
  const result = channelCardResult({ method: "POSITION", totalBallots: 1,
    options: [{ label: "Apoiar", count: 1 }, { label: "Ajustar", count: 0 }] }, 2)!;
  const closedCard = { ...card, state: { kind: "closed", result } as const };
  await assert.rejects(target.edit(messageId, closedCard), /FLUXER_CARD_RECEIPT_MISMATCH/);
  assert.equal(edits, 0);
  currentLink = destination;
  await target.edit(messageId, closedCard);
  assert.equal(edits, 1);
});
