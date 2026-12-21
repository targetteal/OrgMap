import assert from "node:assert/strict";
import test from "node:test";
import { createFluxerDeliberationCards } from "../../server/modules/collaboration/fluxer-deliberation-cards.js";
import { createFluxerAdminClient, type FluxerAdminClient } from "../../server/modules/collaboration/fluxer-admin-client.js";
import type { Ctx, ModuleRuntime } from "../../server/src/runtime.js";
import { channelCardResult } from "../../server/modules/deliberation/channel-card-result.js";

const grant = {
  organizationId: "11111111-1111-4111-8111-111111111111",
  roomId: "22222222-2222-4222-8222-222222222222",
  guildId: "1000000000000001",
  channelId: "1000000000000002",
  webhookId: "1000000000000003",
  webhookToken: "webhook-token-for-test",
};
const apiOrigin = "https://fluxer.example";
const publicOrigin = "https://orgmap.example";
const card = {
  title: "Proposta de teste",
  deliberationId: "33333333-3333-4333-8333-333333333333",
  roundId: "44444444-4444-4444-8444-444444444444",
};

const author = "55555555-5555-4555-8555-555555555555";
const fluxerAuthor = "1000000000000006";

function fixture(transport: typeof fetch, canPost = true, existing = true) {
  let webhook = existing ? { id: grant.webhookId, token: grant.webhookToken } : undefined;
  let creations = 0;
  const tenant = (organizationId = grant.organizationId) => ({
    org: { id: organizationId, locale: "pt-BR" },
    member: { id: author, member_type: "MEMBER", status: "ACTIVE" },
    c: {
      async query(sql: string, params: string[]) {
        if (sql.includes("r.title")) {
          const allowed = organizationId === grant.organizationId && params[1] === grant.roomId;
          assert.equal(params[2], author);
          return { rows: allowed ? [{ name: "Operações", guildId: grant.guildId, channelId: grant.channelId, userId: fluxerAuthor }] : [] };
        }
        if (sql.includes("SELECT fluxer_webhook_id")) return { rows: webhook ? [webhook] : [] };
        if (sql.includes("INSERT INTO collaboration_fluxer_webhooks")) webhook = { id: params[4], token: params[5] };
        return { rows: [] };
      },
    },
  } as unknown as Ctx);
  const core: Pick<ModuleRuntime, "withWorkerContext"> = {
    withWorkerContext: (org, _member, fn) => fn(tenant(org)),
  };
  const client = {
    apiOrigin,
    async canPostInChannel(guildId: string, channelId: string, userId: string) {
      assert.deepEqual([guildId,channelId,userId], [grant.guildId,grant.channelId,fluxerAuthor]);
      return canPost;
    },
    async findServiceChannelWebhook() { return null; },
    async createChannelWebhook(channelId: string) {
      creations++;
      assert.equal(channelId, grant.channelId);
      return { ...grant, id: grant.webhookId, token: grant.webhookToken, name: "OrgMap Bot" };
    },
  } as unknown as FluxerAdminClient;
  return { tenant, port: createFluxerDeliberationCards(core, client, publicOrigin, transport), creations: () => creations };
}

test("deliberation cards require the tenant's writable channel binding", async () => {
  const neverSend: typeof fetch = async () => { assert.fail("outbound delivery from a denied channel"); };
  const { port, tenant } = fixture(neverSend);
  assert.equal(await port.resolve(tenant(), "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"), null);
  assert.equal(await port.resolve(tenant("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"), grant.roomId), null);
  assert.equal(await fixture(neverSend, false).port.resolve(tenant(), grant.roomId), null);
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
      assert.equal(embeds[0].url, publicOrigin + "/deliberations/" + card.deliberationId + "?organizationId=" + grant.organizationId);
      return Response.json({ id: "1000000000000004", webhook_id: grant.webhookId, channel_id: grant.channelId, embeds });
    }
    return Response.json({ id: grant.webhookId, guild_id: grant.guildId, channel_id: moved ? "1000000000000005" : grant.channelId });
  };

  const { port, tenant, creations } = fixture(send, true, false);
  const target = await port.resolve(tenant(), grant.roomId);
  assert.equal(creations(), 0);
  assert.ok(target);
  await assert.rejects(target.publish(card), /FLUXER_CARD_WEBHOOK_MISMATCH/);
  assert.equal(requests.length, 1);
  moved = false;
  assert.equal(await target.publish(card), "1000000000000004");
  assert.equal(await target.publish(card), "1000000000000004");
  assert.equal(requests.filter(request => request.init?.method === "POST").length, 2);
  assert.equal(creations(), 1);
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
  const destination = publicOrigin + "/deliberations/" + card.deliberationId + "?organizationId=" + grant.organizationId;
  const storedMessage = { id: messageId, webhook_id: grant.webhookId, channel_id: grant.channelId };
  let currentLink = publicOrigin + "/deliberations/other";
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
  const { port, tenant } = fixture(transport);
  const target = await port.resolve(tenant(), grant.roomId);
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


test("live channel permission uses role grants, member overrides and timeouts", async () => {
  const guild = grant.guildId;
  const channel = grant.channelId;
  const role = "1000000000000007";
  const paths: Record<string, unknown> = {
    ["/api/v1/guilds/" + guild]: { id:guild, owner_id:"1000000000000008" },
    ["/api/v1/guilds/" + guild + "/roles"]: [{ id:guild,permissions:"3072" },{ id:role,permissions:"0" }],
  };
  const member = { user:{ id:fluxerAuthor }, roles:[role], communication_disabled_until:null as string | null };
  const native = { id:channel,guild_id:guild,type:0,permission_overwrites:[] as {id:string;type:number;allow:string;deny:string}[] };
  paths["/api/v1/guilds/" + guild + "/members/" + fluxerAuthor] = member;
  paths["/api/v1/channels/" + channel] = native;
  const client = createFluxerAdminClient({ apiOrigin,publicOrigin,credentials:{
    serviceUserId:grant.webhookId,adminApiKey:"fixture-key",sessionToken:"fixture-session",
    oidcClientId:"test",oidcClientSecret:"test",
  }, fetchImpl: async input => Response.json(paths[new URL(input.toString()).pathname]) });
  const check = () => client.canPostInChannel(guild,channel,fluxerAuthor);
  assert.equal(await check(),true);
  native.permission_overwrites.push({ id:role,type:0,allow:"0",deny:"2048" });
  assert.equal(await check(),false);
  native.permission_overwrites.push({ id:fluxerAuthor,type:1,allow:"2048",deny:"0" });
  assert.equal(await check(),true);
  member.communication_disabled_until = new Date(Date.now()+60000).toISOString();
  assert.equal(await check(),false);
  member.communication_disabled_until = null;
  native.type = 2;
  assert.equal(await check(),false);
});
