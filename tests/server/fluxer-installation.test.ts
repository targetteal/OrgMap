import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { mkdtemp, rm, symlink, writeFile, chmod } from "node:fs/promises";
import { createServer } from "node:http";
import { loadFluxerInstallation } from "../../server/integration/config.js";
import { localFluxerHost } from "../../server/integration/fluxer-local.js";
import { localFluxerOrigin } from "../../web/src/features/collaboration/FluxerOrigin.js";

const shell = "http://core.orgmap.localhost:5317",
  client = "http://localhost:18780";
test("a normal installation requires explicit and exact local origins", async () => {
  assert.equal(await localFluxerHost(shell, {}), undefined);
  assert.equal(localFluxerOrigin(shell, true), null);
  assert.equal(localFluxerOrigin(shell, false, shell, client), null);
  assert.equal(localFluxerOrigin(shell, true, shell, client), client);
  assert.equal(localFluxerOrigin(shell, true, shell + ":80", client), null);
  for (const bad of [
    client + "/",
    client + "/auth",
    client + "?test",
    client + "#hash",
    "http://localhost:18780@bad.invalid",
    "http://localhost.evil:18780",
    shell,
  ])
    assert.equal(localFluxerOrigin(shell, true, shell, bad), null);
  assert.equal(
    localFluxerOrigin("http://qa.orgmap.localhost:5289", true),
    client,
  );
});

test("private operator file rejects cross-organization grants, duplicated identities and unsafe files", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "channels-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "installation.json"),
    org = randomUUID(),
    room = randomUUID();
  const who = {
    accountId: randomUUID(),
    memberId: randomUUID(),
    subject: "1123456789012345678",
    subjectToken: randomUUID(),
  };
  const config = {
    org,
    api: client,
    guild: "2123456789012345678",
    channels: { [room]: "3123456789012345678" },
    recipients: [who],
  };
  const save = (localFluxer: unknown) =>
    writeFile(file, JSON.stringify({ localFluxer }), { mode: 0o600 });
  await save(config);
  const read = () => loadFluxerInstallation(file, org, client);
  const bridge = await read();
  assert(!JSON.stringify(bridge).includes(who.subjectToken));
  assert.equal(bridge.channelAdmission, undefined);
  assert.equal(bridge.canReadLinkedChannel, undefined);
  assert.equal(
    bridge.identity(randomUUID(), who.accountId, who.memberId),
    undefined,
  );
  const identity = bridge.identity(org, who.accountId, who.memberId)!;
  await assert.rejects(
    identity.port.canReadChannel({
      organizationId: org,
      accountId: who.accountId,
      memberId: who.memberId,
      guildId: config.guild,
      roomId: room,
      subject: who.subject,
      channelId: config.guild,
    }),
    /BINDING_MISMATCH/,
  );
  await assert.rejects(
    loadFluxerInstallation(file, randomUUID(), client),
    /INSTALLATION_INVALID/,
  );
  await assert.rejects(
    loadFluxerInstallation(file, org, client + "0"),
    /INSTALLATION_INVALID/,
  );
  await symlink(file, file + ".link");
  await assert.rejects(
    loadFluxerInstallation(file + ".link", org, client),
    /INSTALLATION_INVALID/,
  );
  await chmod(file, 0o644);
  await assert.rejects(read(), /INSTALLATION_INVALID/);
  await chmod(file, 0o600);
  for (const change of [
    { accountId: who.accountId },
    { subjectToken: who.subjectToken },
    { subject: who.subject },
  ]) {
    await save({
      ...config,
      recipients: [
        who,
        {
          accountId: randomUUID(),
          memberId: randomUUID(),
          subject: "4123456789012345678",
          subjectToken: randomUUID(),
          ...change,
        },
      ],
    });
    await assert.rejects(read(), /INSTALLATION_INVALID/);
  }
  const managedCreation = {
    serviceToken: "a".repeat(64),
    receiptReaderMemberId: who.memberId,
    circleCategories: { [randomUUID()]: "6123456789012345678" },
  };
  await save({ ...config, managedCreation });
  const managed = await read();
  assert.equal(typeof managed.channelAdmission, "function");
  assert.equal(typeof managed.canReadLinkedChannel, "function");
  assert.equal(managed.routes, bridge.routes);
  assert(!JSON.stringify(managed).includes(managedCreation.serviceToken));
  await save({ ...config, managedCreation: { ...managedCreation, receiptReaderMemberId: randomUUID() } });
  await assert.rejects(read(), /INSTALLATION_INVALID/);
  await save({ ...config, managedCreation: {
    ...managedCreation,
    circleCategories: { [randomUUID()]: "6123456789012345678", [randomUUID()]: "6123456789012345678" },
  } });
  await assert.rejects(read(), /INSTALLATION_INVALID/);
  await save({ ...config, guild: "99999999999999999999" });
  await assert.rejects(read(), /INSTALLATION_INVALID/);
});

test("operator probes separate subject mismatch from channel denial without disclosing identifiers", async (t) => {
  const org = randomUUID(),
    subject = "2123456789012345678",
    guild = "3123456789012345678",
    channel = "4123456789012345678",
    token = randomUUID();
  let correct = false,
    allowed = false;
  const api = createServer((req, res) => {
    if (req.headers.authorization !== token) return res.writeHead(401).end();
    if (req.url === "/api/v1/users/@me")
      return res.end(JSON.stringify({ id: correct ? subject : channel }));
    if (req.url === "/api/v1/channels/" + channel && allowed)
      return res.end(JSON.stringify({ id: channel, guild_id: guild }));
    res.writeHead(403).end();
  });
  await new Promise<void>((resolve) => api.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    api.closeAllConnections();
    api.close();
  });
  const address = api.address();
  assert(address && typeof address !== "string");
  const url = "http://127.0.0.1:" + address.port;
  const dir = await mkdtemp(join(tmpdir(), "channels-diagnostic-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "bindings.json");
  await writeFile(
    file,
    JSON.stringify({
      localFluxer: {
        org,
        guild,
        api: url,
        channels: { [randomUUID()]: channel },
        recipients: [
          {
            accountId: randomUUID(),
            memberId: randomUUID(),
            subject,
            subjectToken: token,
          },
        ],
      },
    }),
    { mode: 0o600 },
  );
  const bridge = await loadFluxerInstallation(file, org, url);
  for (const state of ["FLUXER_SUBJECT_MISMATCH", "DENIED", "READY"]) {
    const report = await bridge.diagnose();
    assert.deepEqual(report, [
      { index: 1, state, readable: allowed ? 1 : 0, total: 1 },
    ]);
    if (correct) allowed = true;
    correct = true;
  }
});
