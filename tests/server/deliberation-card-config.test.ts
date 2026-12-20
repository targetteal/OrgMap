import assert from "node:assert/strict";
import { chmod, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { loadIntegrationOptions } from "../../server/integration/config.js";

test("operator card grants stay separate from the host configuration and require a private regular file", async () => {
  const directory = await mkdtemp(join(tmpdir(), "orgmap-pilot-grants-"));
  const host = join(directory, "integration.json");
  const grantFile = join(directory, "deliberation-cards.json");
  const redirected = join(directory, "link.json");
  const previous = process.env.ORGMAP_DELIBERATION_CARDS_FILE;
  const cards = {
    apiOrigin: "https://chat.example.test",
    publicOrigin: "https://orgmap.example.test",
    channels: [{
      organizationId: "00000000-0000-4000-8000-000000000001",
      roomId: "00000000-0000-4000-8000-000000000002",
      guildId: "1000000000000001",
      channelId: "1000000000000002",
      webhookId: "1000000000000003",
      webhookToken: "test-only-card-grant",
    }],
  };
  try {
    await writeFile(host, JSON.stringify({ blobsDirectory: directory }), { mode: 0o600 });
    await writeFile(grantFile, JSON.stringify(cards), { mode: 0o600 });
    process.env.ORGMAP_DELIBERATION_CARDS_FILE = grantFile;
    const combined = await loadIntegrationOptions(host);
    assert.equal(combined.blobsDirectory, directory);
    assert.deepEqual(combined.deliberationCards, cards);

    await writeFile(host, JSON.stringify({ blobsDirectory: directory, deliberationCards: cards }));
    await assert.rejects(loadIntegrationOptions(host), /INTEGRATION_CONFIG_INVALID/);
    await writeFile(host, JSON.stringify({ blobsDirectory: directory }));
    await chmod(grantFile, 0o644);
    await assert.rejects(loadIntegrationOptions(host), /DELIBERATION_CARD_GRANTS_INVALID/);
    await chmod(grantFile, 0o600);
    await symlink(grantFile, redirected);
    process.env.ORGMAP_DELIBERATION_CARDS_FILE = redirected;
    await assert.rejects(loadIntegrationOptions(host), /DELIBERATION_CARD_GRANTS_INVALID/);

    delete process.env.ORGMAP_DELIBERATION_CARDS_FILE;
    assert.equal((await loadIntegrationOptions(host)).deliberationCards, undefined);
  } finally {
    if (previous === undefined) delete process.env.ORGMAP_DELIBERATION_CARDS_FILE;
    else process.env.ORGMAP_DELIBERATION_CARDS_FILE = previous;
    await rm(directory, { recursive: true, force: true });
  }
});
