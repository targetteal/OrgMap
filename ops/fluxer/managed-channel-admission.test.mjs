import assert from "node:assert/strict";
import http from "node:http";
import { test } from "node:test";
import { channelAdmission, managedChannelOverwrites } from "./managed-channel-admission.mjs";

test("consulta a política atual da comunidade gerida antes de permitir a escrita", async (t) => {
  const token = "a".repeat(64);
  const seen = [];
  let responseCode = 204;
  const server = http.createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    seen.push([request.url, request.headers.authorization, JSON.parse(body)]);
    response.writeHead(responseCode, { location: "/canary" }).end();
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const config = {
    guild: "10",
    endpoint:
      `http://127.0.0.1:${server.address().port}/internal/fluxer/channel-admission`,
    token,
  };
  const admit = channelAdmission(config);
  const draft = {
    guildId: 10n, subject: 11n, channelId: 12n, parentId: 13n,
    name: "Oficinas", type: 0, explicitAudience: true,
    overwrites: [{ id: 14n, type: 1, allow_: 1024n, deny_: null }],
  };
  assert.equal(await admit({ ...draft, guildId: 30n }), true);
  assert.equal(seen.length, 0);
  assert.equal(await admit(draft), true);
  assert.deepEqual(seen[0], [
    "/internal/fluxer/channel-admission", "Bearer " + token,
    {
      guildId: "10", subject: "11", channelId: "12", parentId: "13",
      name: "Oficinas", type: 0, explicitAudience: true,
      overwrites: [{ id: "14", type: 1, allow_: "1024", deny_: null }],
    },
  ]);
  for (responseCode of [403, 200, 307, 503])
    assert.equal(await admit(draft), false);
  assert.equal(seen.length, 5);
  assert.equal(await channelAdmission(config, async () => { throw Error(); })(draft), false);
});

test("instalação com a guarda recusa configuração ausente ou parcial", () => {
  assert.throws(() => channelAdmission({}));
  assert.throws(() => channelAdmission({ guild: "10" }));
  assert.throws(() => channelAdmission({
    guild: "10",
    token: "a".repeat(64),
    endpoint: "http://example.org/internal/fluxer/channel-admission",
  }));
});


test("criação delegada só constrói a audiência nominal de um canal de texto", () => {
  const draft = {
    type: 0, name: "oficina", parent_id: null, nsfw: false,
    permission_overwrites: [
      { id: 10n, type: 0, allow: "0", deny: "1024" },
      { id: 11n, type: 1, allow: "1024", deny: "0" },
    ],
  };
  assert.deepEqual(managedChannelOverwrites(10n, draft), [
    { id: 10n, type: 0, allow_: 0n, deny_: 1024n },
    { id: 11n, type: 1, allow_: 1024n, deny_: 0n },
  ]);
  const [everyone, reader] = draft.permission_overwrites;
  for (const alternate of [
    { type: 15 }, { nsfw_override: false }, { url: "https://example.test" },
    { permission_overwrites: [reader] },
    { permission_overwrites: [everyone, {...reader,allow:"1032"}] },
    { permission_overwrites: [everyone, {...reader,allow:"invalid"}] },
    { permission_overwrites: [everyone, {...reader,type:0}] },
    { permission_overwrites: [everyone, reader, reader] },
  ]) assert.equal(managedChannelOverwrites(10n, {...draft,...alternate}),undefined);
});
