import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FluxerAccessQueue } from "../../ops/fluxer/access-queue.js";
const binding = {
  organizationId: "org",
  roomId: "room",
  memberId: "member",
  accountId: "account",
  subject: "12345678901234569",
  guildId: "12345678901234567",
  channelId: "12345678901234568",
};
test("persistent retry after removal, duplicate event and no secrets", async () => {
  const dir = await mkdtemp(join(tmpdir(), "fluxer-queue-"));
  try {
    const first = new FluxerAccessQueue(dir);
    assert.equal(
      await first.enqueue("event-1", {
        ...binding,
        token: "never-persist-this",
      } as typeof binding),
      "pending",
    );
    assert.equal(await first.enqueue("event-1", binding), "pending");
    await assert.rejects(
      first.enqueue("event-1", { ...binding, memberId: "other" }),
      /EVENT_CONFLICT/,
    );
    let accessible = true,
      removals = 0,
      calls = 0;
    const port = {
      isGuildMember: async () => accessible,
      canReadChannel: async () => {
        calls++;
        if (calls === 2) throw Error("offline secret");
        return accessible;
      },
      removeFromGuild: async () => {
        removals++;
        accessible = false;
      },
    };
    const opts = {
      isStillDenied: async () => true,
      portFor: async () => port,
      now: 1000,
      retryMs: 50,
    };
    assert.deepEqual(await first.runDue(opts), {
      done: 0,
      obsolete: 0,
      failed: 1,
    });
    assert.equal(removals, 1);
    const files = await readdir(dir);
    assert.equal(files.length, 1);
    const stored = await readFile(join(dir, files[0]), "utf8");
    assert.doesNotMatch(stored, /never-persist-this|offline secret/);
    const restarted = new FluxerAccessQueue(dir);
    assert.deepEqual(await restarted.runDue({ ...opts, now: 1049 }), {
      done: 0,
      obsolete: 0,
      failed: 0,
    });
    assert.deepEqual(await restarted.runDue({ ...opts, now: 1050 }), {
      done: 1,
      obsolete: 0,
      failed: 0,
    });
    assert.equal(removals, 1);
    assert.equal(await restarted.enqueue("event-1", binding), "done");
    assert.deepEqual(await restarted.runDue({ ...opts, now: 1100 }), {
      done: 0,
      obsolete: 0,
      failed: 0,
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
test("membership restored makes old revocation obsolete; uncertain membership retries", async () => {
  const dir = await mkdtemp(join(tmpdir(), "fluxer-queue-"));
  try {
    const queue = new FluxerAccessQueue(dir);
    await queue.enqueue("e", binding);
    let touched = false;
    const portFor = async () => ({
      isGuildMember: async () => true,
      canReadChannel: async () => {
        touched = true;
        return true;
      },
      removeFromGuild: async () => {
        touched = true;
      },
    });
    assert.deepEqual(
      await queue.runDue({
        isStillDenied: async () => {
          throw Error();
        },
        portFor,
        now: 0,
        retryMs: 10,
      }),
      { done: 0, obsolete: 0, failed: 1 },
    );
    assert.deepEqual(
      await queue.runDue({
        isStillDenied: async () => false,
        portFor,
        now: 10,
      }),
      { done: 0, obsolete: 1, failed: 0 },
    );
    assert.equal(touched, false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
test("indeterminate policy or remote access remains pending without removal", async () => {
  const dir = await mkdtemp(join(tmpdir(), "fluxer-queue-"));
  try {
    const queue = new FluxerAccessQueue(dir);
    await queue.enqueue("uncertain", binding);
    let removals = 0;
    for (const [policy, remote] of [
      [undefined, true],
      ["false", true],
      [true, "false"],
      [true, null],
    ]) {
      const result = await queue.runDue({
        now: 1000,
        retryMs: 0,
        isStillDenied: async () => policy as boolean,
        portFor: async () => ({
          isGuildMember: async () => true,
          canReadChannel: async () => remote as boolean,
          removeFromGuild: async () => {
            removals++;
          },
        }),
      });
      assert.deepEqual(result, { done: 0, failed: 1, obsolete: 0 });
      assert.equal(removals, 0);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
test("a membership restored during the remote probe prevents guild removal", async () => {
  const dir = await mkdtemp(join(tmpdir(), "fluxer-queue-"));
  try {
    const queue = new FluxerAccessQueue(dir);
    await queue.enqueue("restored", binding);
    let denied = true,
      removals = 0;
    const result = await queue.runDue({
      isStillDenied: async () => denied,
      portFor: async () => ({
        isGuildMember: async () => true,
        canReadChannel: async () => {
          denied = false;
          return true;
        },
        removeFromGuild: async () => {
          removals++;
        },
      }),
    });
    assert.equal(removals, 0);
    assert.deepEqual(result, { done: 0, failed: 0, obsolete: 1 });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
test("a contradictory second probe keeps the revocation pending", async () => {
  const dir = await mkdtemp(join(tmpdir(), "fluxer-queue-"));
  try {
    const queue = new FluxerAccessQueue(dir);
    await queue.enqueue("recheck", binding);
    let probes = 0,
      removals = 0;
    const result = await queue.runDue({
      isStillDenied: async () => true,
      portFor: async () => ({
        isGuildMember: async () => false,
        canReadChannel: async () => ++probes > 1,
        removeFromGuild: async () => {
          removals++;
        },
      }),
    });
    assert.equal(removals, 0);
    assert.deepEqual(result, { done: 0, failed: 1, obsolete: 0 });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
test("a hidden channel does not establish guild removal, even after retries", async () => {
  const dir = await mkdtemp(join(tmpdir(), "fluxer-queue-"));
  try {
    const queue = new FluxerAccessQueue(dir);
    await queue.enqueue("guild-denied", binding);
    let member = true,
      removals = 0;
    const options = {
      isStillDenied: async () => true,
      retryMs: 0,
      portFor: async () => ({
        canReadChannel: async () => false,
        isGuildMember: async () => member,
        removeFromGuild: async () => {
          removals++;
        },
      }),
    };
    assert.deepEqual(await queue.runDue(options), {
      done: 0,
      failed: 1,
      obsolete: 0,
    });
    assert.equal(removals, 1);
    member = false;
    assert.deepEqual(await queue.runDue(options), {
      done: 1,
      failed: 0,
      obsolete: 0,
    });
    assert.equal(removals, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("a channel denial persists across restart and cannot be consumed by the guild queue", async () => {
  const dir = await mkdtemp(join(tmpdir(), "fluxer-channel-"));
  try {
    const channel = new FluxerAccessQueue(dir, "channel"),
      guild = new FluxerAccessQueue(dir);
    await channel.enqueue("limit", binding);
    let member = true,
      access = true,
      kicks = 0,
      changes = 0;
    const options = {
      suspendNotices: async () => {},
      retryMs: 0,
      isStillDenied: async () => true,
      portFor: async () => ({
        canReadChannel: async () => access,
        isGuildMember: async () => member,
        removeFromGuild: async () => {
          kicks++;
        },
        denyChannelView: async () => {
          changes++;
          return "denied" as const;
        },
      }),
    };
    await assert.rejects(guild.enqueue("limit", binding), /EVENT_CONFLICT/);
    await assert.rejects(guild.runDue(options), /INVALID_QUEUE_RECORD/);
    assert.equal(changes, 0);
    const resumed = new FluxerAccessQueue(dir, "channel");
    assert.equal((await resumed.runDue(options)).failed, 1);
    access = false;
    member = false;
    assert.equal((await resumed.runDue(options)).failed, 1);
    member = true;
    assert.equal((await resumed.runDue(options)).done, 1);
    assert.equal(changes, 2);
    assert.equal(kicks, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("retry only notification suspension after a crash, without revoking restored access", async () => {
  const dir = await mkdtemp(join(tmpdir(), "fluxer-resume-"));
  try {
    const make = () => new FluxerAccessQueue(dir, "channel");
    const first = make();
    await first.enqueue("restrict", binding);
    let revoked = 0,
      resets = 0;
    const opts = {
      now: 0,
      retryMs: 0,
      isStillDenied: async () => true,
      portFor: async () => ({
        canReadChannel: async () => false,
        isGuildMember: async () => true,
        denyChannelView: async () => {
          revoked++;
          return "denied" as const;
        },
        removeFromGuild: async () => assert.fail("must not kick"),
      }),
    };
    assert.equal((await first.runDue(opts)).failed, 1);
    const recovered = make();
    assert.equal(
      await recovered.enqueue("restrict", binding),
      "suspend-notices",
    );
    const retry = {
      ...opts,
      isStillDenied: async () => false,
      suspendNotices: async (b: typeof binding) => {
        assert.deepEqual(b, binding);
        if (++resets === 1) throw Error("offline");
      },
    };
    assert.equal((await recovered.runDue(retry)).failed, 1);
    assert.equal((await make().runDue(retry)).done, 1);
    assert.equal((await make().runDue(retry)).done, 0);
    assert.equal(revoked, 1);
    assert.equal(resets, 2);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
