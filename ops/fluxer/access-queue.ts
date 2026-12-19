import { createHash, randomBytes } from "node:crypto";
import {
  mkdir,
  open,
  readFile,
  readdir,
  rename,
  unlink,
} from "node:fs/promises";
import { join, resolve } from "node:path";
import {
  reconcileFluxerAccess,
  revokeFluxerChannel,
  type FluxerAccessPort,
  type FluxerChannelBinding,
} from "../../server/modules/collaboration/fluxer-access.js";

type Job = {
  version: 1 | 2;
  eventId: string;
  binding: FluxerChannelBinding;
  state: "pending" | "suspend-notices" | "done" | "obsolete";
  attempts: number;
  nextAttemptAt: number;
};
const names = [
  "organizationId",
  "roomId",
  "guildId",
  "channelId",
  "memberId",
  "accountId",
  "subject",
] as const;
function clean(input: FluxerChannelBinding): FluxerChannelBinding {
  const out: Record<string, string> = {};
  for (const key of names) {
    const value = input[key];
    if (typeof value !== "string" || !/^[A-Za-z0-9-]{1,80}$/.test(value))
      throw Error("INVALID_BINDING");
    out[key] = value;
  }
  return out as FluxerChannelBinding;
}
function jobName(id: string) {
  if (!/^[A-Za-z0-9._:-]{1,160}$/.test(id)) throw Error("INVALID_EVENT_ID");
  return createHash("sha256").update(id).digest("hex") + ".json";
}

/** A single-process QA queue. Only the caller starts the worker and owns the directory. */
export class FluxerAccessQueue {
  private serial: Promise<void> = Promise.resolve();
  private dir: string;
  constructor(
    dir: string,
    private readonly scope: "guild" | "channel" = "guild",
  ) {
    if (scope !== "guild" && scope !== "channel") throw Error("INVALID_SCOPE");
    this.dir = resolve(dir);
  }
  // v1 was guild-only. A legacy worker must reject a channel record.
  private get version() {
    return this.scope === "channel" ? (2 as const) : (1 as const);
  }
  private locked<T>(fn: () => Promise<T>): Promise<T> {
    const result = this.serial.then(fn);
    this.serial = result.then(
      () => {},
      () => {},
    );
    return result;
  }
  private async init() {
    await mkdir(this.dir, { recursive: true, mode: 0o700 });
  }
  private async save(path: string, job: Job) {
    const tmp = join(this.dir, `.tmp-${randomBytes(16).toString("hex")}`);
    const file = await open(tmp, "wx", 0o600);
    try {
      await file.writeFile(JSON.stringify(job));
      await file.sync();
    } finally {
      await file.close();
    }
    try {
      await rename(tmp, path);
      const directory = await open(this.dir, "r");
      try {
        await directory.sync();
      } finally {
        await directory.close();
      }
    } catch (e) {
      await unlink(tmp).catch(() => {});
      throw e;
    }
  }
  async enqueue(eventId: string, input: FluxerChannelBinding) {
    return this.locked(async () => {
      const path = join(this.dir, jobName(eventId)),
        binding = clean(input);
      await this.init();
      let existing: Job | undefined;
      try {
        existing = JSON.parse(await readFile(path, "utf8")) as Job;
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
      }
      if (existing) {
        if (
          existing.version !== this.version ||
          existing.eventId !== eventId ||
          JSON.stringify(existing.binding) !== JSON.stringify(binding)
        )
          throw Error("EVENT_CONFLICT");
        return existing.state;
      }
      await this.save(path, {
        version: this.version,
        eventId,
        binding,
        state: "pending",
        attempts: 0,
        nextAttemptAt: 0,
      });
      return "pending" as const;
    });
  }
  /** Re-read authoritative membership for every attempt; errors remain pending.
   * Port methods must be bound to the matching subject and remain usable on retries. */
  async runDue(options: {
    isStillDenied: (b: FluxerChannelBinding) => Promise<boolean>;
    portFor: (b: FluxerChannelBinding) => Promise<FluxerAccessPort>;
    suspendNotices?: (b: FluxerChannelBinding) => Promise<void>;
    now?: number;
    retryMs?: number;
  }) {
    return this.locked(async () => {
      await this.init();
      const now = options.now ?? Date.now();
      const retryMs = options.retryMs ?? 5000;
      if (!Number.isFinite(now) || !Number.isFinite(retryMs) || retryMs < 0)
        throw Error("INVALID_RETRY");
      const result = { done: 0, obsolete: 0, failed: 0 };
      for (const name of (await readdir(this.dir))
        .filter((n) => /^[a-f0-9]{64}\.json$/.test(n))
        .sort()) {
        const path = join(this.dir, name);
        const job = JSON.parse(await readFile(path, "utf8")) as Job;
        if (
          job.version !== this.version ||
          jobName(job.eventId) !== name ||
          (!["pending", "done", "obsolete"].includes(job.state) &&
            !(this.scope === "channel" && job.state === "suspend-notices")) ||
          !Number.isInteger(job.attempts) ||
          job.attempts < 0 ||
          !Number.isFinite(job.nextAttemptAt)
        )
          throw Error("INVALID_QUEUE_RECORD");
        job.binding = clean(job.binding);
        if (
          (job.state !== "pending" && job.state !== "suspend-notices") ||
          job.nextAttemptAt > now
        )
          continue;
        try {
          const stillDenied = async () => {
            const denied = await options.isStillDenied(job.binding);
            if (typeof denied !== "boolean")
              throw Error("INVALID_DENIAL_DECISION");
            return denied;
          };
          // Never repeat the remote denial once only the local reset is pending.
          if (job.state === "pending" && !(await stillDenied())) {
            job.state = "obsolete";
            result.obsolete++;
          } else if (job.state === "pending") {
            const port = await options.portFor(job.binding);
            if (this.scope === "channel") {
              const state = await revokeFluxerChannel(
                job.binding,
                port,
                stillDenied,
              );
              if (state === "obsolete") {
                job.state = state;
                result.obsolete++;
              } else {
                job.state = "suspend-notices";
                await this.save(path, job);
              }
            } else {
              // The previous attempt may have removed the member before crashing.
              const accessible = await port.canReadChannel(job.binding);
              const member = await port.isGuildMember(job.binding);
              if (
                typeof accessible !== "boolean" ||
                typeof member !== "boolean" ||
                (accessible && !member)
              )
                throw Error("INVALID_ACCESS_DECISION");
              // Resolving credentials and probing Fluxer can span a new grant.
              if (!(await stillDenied())) {
                job.state = "obsolete";
                result.obsolete++;
              } else {
                await reconcileFluxerAccess(job.binding, false, {
                  canReadChannel: (b) => port.canReadChannel(b),
                  isGuildMember: (b) => port.isGuildMember(b),
                  removeFromGuild: async (b) => {
                    if (member) await port.removeFromGuild(b);
                  },
                });
                job.state = "done";
                result.done++;
              }
            }
          }
          if (job.state === "suspend-notices") {
            if (!options.suspendNotices)
              throw Error("MISSING_NOTICE_SUSPENSION");
            await options.suspendNotices(job.binding);
            job.state = "done";
            result.done++;
          }
        } catch {
          job.attempts++;
          job.nextAttemptAt = now + retryMs;
          result.failed++;
        }
        await this.save(path, job);
      }
      return result;
    });
  }
}
