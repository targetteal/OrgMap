import type { FastifyInstance } from "fastify";
import { body, fail, id, text } from "../../src/core.js";
import type { Ctx, ModuleRuntime, TenantOptions } from "../../src/runtime.js";
import {
  assistants,
  type AssistantId,
} from "../../../packages/contracts/assistants.js";
import * as Y from "yjs";
import { createHash } from "node:crypto";

type Input = { page?: boolean; instruction: string; lines: string[] };
type Tool = { run: (input: Input) => string };
const compact = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, 400);
// Keep the first contributing message for each displayed item, including
// when the same question is repeated. The preview never stores its excerpts.
function extract(agent: "pauta" | "relator", lines: string[]) {
  const unique = new Map<string, number>();
  lines.forEach((line, index) => {
    const parts =
      agent === "pauta" ? (line.match(/[^.!?\n]+\?/g) ?? []) : [line];
    for (const raw of parts) {
      const text = compact(raw);
      if (text && !unique.has(text)) unique.set(text, index);
    }
  });
  return [...unique].slice(-12).map(([text, index]) => ({ text, index }));
}
function summarize(
  agent: "pauta" | "relator",
  items: ReturnType<typeof extract>,
  page?: boolean,
) {
  if (agent === "pauta")
    return items.length
      ? "Perguntas para a pauta\n" +
          items.map(({ text }, i) => i + 1 + ". " + text).join("\n")
      : "Não encontrei perguntas explícitas neste trecho. Escreva uma pergunta com “?” e me chame de novo.";
  return items.length
    ? (page ? "Tópicos da página\n" : "Registro da conversa\n") +
        items.map(({ text }) => "• " + text).join("\n")
    : "Ainda não há contribuições para registrar.";
}
export const tools: Record<AssistantId, Tool> = {
  pauta: { run: ({ lines }) => summarize("pauta", extract("pauta", lines)) },
  relator: {
    run: ({ lines, page }) =>
      summarize("relator", extract("relator", lines), page),
  },
  arquivo: {
    run: ({ lines, instruction }) => {
      const norm = (s: string) =>
        s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
      const query = norm(instruction).split(/\s+/).filter(Boolean);
      const matches = lines
        .filter((line) =>
          query.every((q) =>
            norm(
              line
                .replace(/^(Página|Quadro) · /, "")
                .replace(/ · orgmap:\/\/(page|board)\/[a-f0-9-]+$/, ""),
            ).includes(q),
          ),
        )
        .slice(0, 10);
      return matches.length
        ? "Encontrei estes conteúdos da organização\n" +
            matches.map((s) => "• " + s).join("\n")
        : "Nenhum título encontrado. Tente uma palavra do nome da página ou do quadro.";
    },
  },
};
function resolve(value: unknown) {
  if (typeof value !== "string" || !Object.hasOwn(assistants, value))
    return fail(400, "INVALID_REQUEST");
  return value as AssistantId;
}
function pageLines(snapshot: Buffer | null) {
  const doc = new Y.Doc();
  try {
    if (snapshot) Y.applyUpdate(doc, snapshot);
    const lines: string[] = [];
    function visit(el: Y.XmlElement | Y.XmlText | Y.XmlHook) {
      if (el instanceof Y.XmlText)
        lines.push(
          el
            .toDelta()
            .map((v: { insert: string }) => v.insert)
            .join(""),
        );
      else if (el instanceof Y.XmlElement) el.toArray().forEach(visit);
    }
    doc.getXmlFragment("default").toArray().forEach(visit);
    return lines.slice(-100);
  } finally {
    doc.destroy();
  }
}
export function registerAssistants(
  app: FastifyInstance,
  core: ModuleRuntime,
  base: string,
  scope: (mode: "write") => TenantOptions,
  room: (ctx: Ctx, roomId: string) => Promise<{ kind: string }>,
) {
  app.post(base + "/rooms/:roomId/assistants", async (req) => {
    const roomId = id((req.params as { roomId: string }).roomId);
    async function requirePage(ctx: Ctx) {
      if ((await room(ctx, roomId)).kind !== "page")
        return fail(422, "DOMAIN_INVARIANT");
    }
    const guard = scope("write");
    guard.beforeReplay = requirePage;
    return core.tenant(req, guard, async (ctx) => {
      await requirePage(ctx);
      const input = body(req, ["assistantId", "instruction"]);
      const agent = resolve(input.assistantId);
      if (agent === "arquivo") return fail(422, "DOMAIN_INVARIANT");
      const instruction = input.instruction ? text(input.instruction, 1000) : "";
      if (instruction.length > 1000 || instruction.includes("\0"))
        return fail(400, "INVALID_REQUEST");
      const { rows } = await ctx.c.query<{ snapshot: Buffer | null }>(
        "SELECT snapshot FROM collaboration_rooms WHERE organization_id=$1 AND id=$2",
        [ctx.org.id, roomId],
      );
      const snapshot = rows[0].snapshot;
      const result = tools[agent].run({
        page: true,
        instruction,
        lines: pageLines(snapshot),
      });
      return {
        kind: "suggestion",
        text: result,
        assistantId: agent,
        assistantLabel: assistants[agent].label,
        revision: createHash("sha256")
          .update(snapshot ?? Buffer.alloc(0))
          .digest("hex"),
      };
    });
  });
}
