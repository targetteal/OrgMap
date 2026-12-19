import { test } from "node:test";
import assert from "node:assert/strict";
import { deliver } from "./agent-delivery.mjs";
const member = { id: "o", memberId: "m", memberType: "MEMBER" },
  receipt = {
    id: "111111111111111111",
    channel_id: "222222222222222222",
    webhook_id: "333333333333333333",
    author: { bot: true },
  };
function fixture({
  membership = member,
  hint = receipt,
  token = "dummy_token",
  preflight,
  policy = {},
} = {}) {
  const posts = [];
  const secret = {
    id: receipt.webhook_id,
    channelId: receipt.channel_id,
    guildId: "444444444444444444",
    token,
  };
  const fetcher = async (url, init) => {
    if (url.endsWith("/me"))
      return Response.json({
        data: { account: { id: "a" }, organizations: [membership] },
      });
    if (init.method !== "POST")
      return Response.json(
        preflight ?? {
          id: secret.id,
          channel_id: secret.channelId,
          guild_id: secret.guildId,
        },
      );
    posts.push(init);
    return Response.json(hint);
  };
  const send = () =>
    deliver({
      cookie: "orgmap_session=synthetic",
      organizationId: "o",
      channelId: receipt.channel_id,
      content: "@everyone",
      policy: {
        accountId: "a",
        memberId: "m",
        organizationId: "o",
        channelId: secret.channelId,
        guildId: secret.guildId,
        enabled: true,
        ...policy,
      },
      secret,
      fetcher,
    });
  return { send, posts };
}
test("01 vínculo suspenso não publica", async () => {
  const { send, posts } = fixture({
    membership: { ...member, status: "SUSPENDED" },
  });
  await assert.rejects(send, /não autorizados/);
  assert.equal(posts.length, 0);
});
test("02 autorização vencida não publica", async () => {
  const { send, posts } = fixture({
    policy: { expiresAt: "2000-01-01T00:00:00Z" },
  });
  await assert.rejects(send, /não autorizados/);
  assert.equal(posts.length, 0);
});
test("03 verificar vínculo remoto do webhook antes de postar", async () => {
  const { send, posts } = fixture({
    preflight: {
      id: receipt.webhook_id,
      channel_id: "555555555555555555",
      guild_id: "444444444444444444",
    },
  });
  await assert.rejects(send, /Webhook incompatível/);
  assert.equal(posts.length, 0);
});
test("04 rejeitar comprovante sem autoria automática", async () => {
  const { send } = fixture({ hint: { ...receipt, author: { bot: false } } });
  await assert.rejects(send, /não confirmado/);
});
test("05 o código de erro externo nunca expõe o token", async () => {
  let count = 0;
  const token = "dummy_token";
  const f = fixture({ token });
  assert.equal(f.posts.length, 0);
  const secret = {
    id: receipt.webhook_id,
    channelId: receipt.channel_id,
    guildId: "444444444444444444",
    token,
  };
  const send = () =>
    deliver({
      cookie: "orgmap_session=synthetic",
      organizationId: "o",
      channelId: secret.channelId,
      content: "oi",
      secret,
      policy: {
        accountId: "a",
        memberId: "m",
        organizationId: "o",
        channelId: secret.channelId,
        guildId: secret.guildId,
        enabled: true,
      },
      fetcher: async (url, opts) => {
        if (url.endsWith("/me"))
          return Response.json({
            data: { account: { id: "a" }, organizations: [member] },
          });
        if (opts.method !== "POST")
          return Response.json({
            id: secret.id,
            guild_id: secret.guildId,
            channel_id: secret.channelId,
          });
        count++;
        return Response.json({ code: token }, { status: 403 });
      },
    });
  await assert.rejects(
    send,
    (e) => e.message.includes("403") && !e.message.includes(token),
  );
  assert.equal(count, 1);
});
test("06 requisições têm prazo, redirecionamento bloqueado e nenhuma menção", async () => {
  const { send, posts } = fixture();
  await send();
  assert.equal(posts.length, 1);
  assert.equal(posts[0].redirect, "error");
  assert.deepEqual(JSON.parse(posts[0].body).allowed_mentions, { parse: [] });
  assert.ok(posts[0].signal instanceof AbortSignal);
});
