import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile, rename } from "node:fs/promises";
import { join } from "node:path";
import type { Ctx } from "../../src/runtime.js";

// Dedicated to the single local Lume process. Never use shared client paths or persist raw audio.
export function privateScope(ctx: Ctx) {
  return createHash("sha256")
    .update(JSON.stringify([ctx.org.id, ctx.account.id, ctx.member.id]))
    .digest("hex");
}
export type SavedTurn = {
  question: string;
  answer: string;
  context: string;
  done: true;
  at: string;
  links?: { kind: string; id: string }[];
  record?: { kind: string; id: string };
  [key: string]: unknown;
};
type Chat = {
  id: string;
  updated: string;
  messages: SavedTurn[];
  version: number;
};
type Book = { chats: Chat[] };
export class LumeHistory {
  private locks = new Map<string, Promise<void>>();
  constructor(private directory: string) {}
  private file(scope: string) {
    if (!/^[a-f0-9]{64}$/.test(scope)) throw Error("Invalid scope");
    return join(this.directory, scope + ".json");
  }
  async load(scope: string): Promise<Book> {
    try {
      return JSON.parse(await readFile(this.file(scope), "utf8"));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return { chats: [] };
      throw e;
    }
  }
  async edit(scope: string, apply: (book: Book) => void) {
    const prev = this.locks.get(scope) ?? Promise.resolve();
    const write = prev
      .catch(() => {})
      .then(async () => {
        const book = await this.load(scope);
        apply(book);
        const path = this.file(scope),
          tmp = path + "." + randomUUID();
        await mkdir(this.directory, { recursive: true, mode: 0o700 });
        await writeFile(tmp, JSON.stringify(book), { mode: 0o600, flag: "wx" });
        await rename(tmp, path);
      });
    this.locks.set(scope, write);
    try {
      await write;
    } finally {
      if (this.locks.get(scope) === write) this.locks.delete(scope);
    }
  }
  async append(scope: string, id: string, version: number, turn: SavedTurn) {
    await this.edit(scope, (book) => {
      const chat = book.chats.find((c) => c.id === id) ?? {
        id,
        version: 0,
        messages: [],
        updated: "",
      };
      if (chat.version !== version) throw Error("STALE_CHAT");
      chat.messages.push(turn);
      chat.updated = turn.at;
      chat.version++;
      book.chats = [chat, ...book.chats.filter((c) => c.id !== id)];
    });
  }
}
