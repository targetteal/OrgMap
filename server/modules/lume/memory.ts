import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { digest, fail } from "../../src/core.js";

const id = z.string().uuid();
const version = { circleId: id, revision: z.string().regex(/^[a-f0-9]{64}$/) };
const text = z.string().trim().min(1).max(600);
const kind = z.enum(["question", "observation"]);
export const memoryChange = z.discriminatedUnion("action", [
  z.object({ ...version, action: z.literal("remember"), text }).strict(),
  z.object({ ...version, action: z.literal("edit"), id, text }).strict(),
  z.object({ ...version, action: z.literal("forget"), id }).strict(),
  // Only the exact reviewed copy crosses the boundary. No source or thread identifier.
  z.object({ ...version, action: z.literal("share"), text, kind }).strict(),
  z.object({ ...version, action: z.literal("withdraw"), id }).strict(),
]);
export type MemoryChange = z.infer<typeof memoryChange>;
type Facts = {
  org: string;
  circleId: string;
  scope: string;
  memberId: string;
  name: string;
  participant: boolean;
  sharedMode: boolean;
};
const note = z.object({ id, text, at: z.string().datetime() }).strict();
const contribution = note
  .extend({ authorId: z.string().min(1), author: z.string(), kind })
  .strict();
type Note = z.infer<typeof note>;
type Contribution = z.infer<typeof contribution>;
export type MemoryView = {
  circleId: string;
  revision: string;
  personal: Note[];
  collective: (Omit<Contribution, "authorId"> & { mine: boolean })[];
  canShare: boolean;
};

type Ledger<T> = { version: string | null; entries: T[] };
function empty<T>(): Ledger<T> {
  return { version: null, entries: [] };
}
async function load<T>(path: string, schema: z.ZodType<T>): Promise<Ledger<T>> {
  try {
    const raw = await readFile(path, "utf8");
    const data = z
      .object({ version: id, entries: z.array(schema) })
      .strict()
      .safeParse(JSON.parse(raw));
    if (!data.success) throw Error("Invalid Lume memory");
    return data.data;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return empty<T>();
    // Never surface JSON fragments from parse failures in logs.
    throw Error("Could not read Lume memory");
  }
}
async function save<T>(path: string, ledger: Ledger<T>) {
  // Keep a fresh version even when deleting the last entry (ABA).
  ledger.version = randomUUID();
  const tmp = path + "." + ledger.version;
  try {
    await writeFile(tmp, JSON.stringify(ledger), { mode: 0o600, flag: "wx" });
    await rename(tmp, path);
  } finally {
    await rm(tmp, { force: true });
  }
}

// Single-process local preview. Serialize the read/check/write across store
// instances for a circle. Private versions never invalidate another member's view.
const locks = new Map<string, Promise<void>>();
export class MemoryStore {
  constructor(private dir: string) {}
  async resolve(f: Facts, change?: MemoryChange): Promise<MemoryView> {
    const circle = [f.org, f.circleId];
    const path = (...key: string[]) =>
      join(
        this.dir,
        digest(JSON.stringify(["memory", ...circle, ...key])) + ".json",
      );
    const collectivePath = path("collective");
    const personalPath = path("personal", f.scope, f.memberId);
    const run = async () => {
      const canShare = f.participant && !f.sharedMode;
      if (change !== undefined) {
        const parsed = memoryChange.safeParse(change);
        if (!parsed.success) return fail(400, "INVALID_REQUEST");
        change = parsed.data;
        if (
          f.sharedMode ||
          (!canShare &&
            (change.action === "share" || change.action === "withdraw"))
        )
          return fail(403, "ACTION_DENIED");
      }
      const personal = f.sharedMode
        ? empty<Note>()
        : await load(personalPath, note);
      const collective = f.participant
        ? await load(collectivePath, contribution)
        : empty<Contribution>();
      const view = (): MemoryView => ({
        circleId: f.circleId,
        canShare,
        revision: digest(
          JSON.stringify([
            ...circle,
            f.scope,
            f.memberId,
            f.participant,
            f.sharedMode,
            personal.version,
            collective.version,
          ]),
        ),
        personal: personal.entries,
        collective: collective.entries.map(({ authorId, ...entry }) => ({
          ...entry,
          mine: authorId === f.memberId,
        })),
      });
      if (!change) return view();
      if (change.circleId !== f.circleId || change.revision !== view().revision)
        return fail(409, "STATE_CONFLICT");
      const at = new Date().toISOString();
      switch (change.action) {
        case "remember":
          personal.entries.unshift({ id: randomUUID(), text: change.text, at });
          break;
        case "edit":
        case "forget": {
          const target = change.id;
          const index = personal.entries.findIndex((x) => x.id === target);
          if (index < 0) return fail(404, "RESOURCE_NOT_FOUND");
          personal.entries.splice(index, 1);
          if (change.action === "edit")
            personal.entries.unshift({ id: target, text: change.text, at });
          break;
        }
        case "share":
          collective.entries.unshift({
            id: randomUUID(),
            text: change.text,
            at,
            authorId: f.memberId,
            author: f.name,
            kind: change.kind,
          });
          break;
        case "withdraw": {
          const target = change.id;
          const index = collective.entries.findIndex(
            (x) => x.id === target && x.authorId === f.memberId,
          );
          if (index < 0) return fail(403, "ACTION_DENIED");
          collective.entries.splice(index, 1);
          break;
        }
      }
      await mkdir(this.dir, { recursive: true, mode: 0o700 });
      if (change.action === "share" || change.action === "withdraw")
        await save(collectivePath, collective);
      else await save(personalPath, personal);
      return view();
    };
    const result = (locks.get(collectivePath) ?? Promise.resolve()).then(run);
    const tail = result.then(
      () => {},
      () => {},
    );
    locks.set(collectivePath, tail);
    try {
      return await result;
    } finally {
      if (locks.get(collectivePath) === tail) locks.delete(collectivePath);
    }
  }
}
