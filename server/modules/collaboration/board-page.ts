import { isDeepStrictEqual } from "node:util";
import { voteReport } from "../../../packages/content/board-votes.js";
import {
  CARD_WIDTH,
  CARD_HEIGHT,
} from "../../../packages/contracts/board-bounds.js";
import * as Y from "yjs";
import { fail, id, uuid } from "../../src/core.js";
import type { Ctx } from "../../src/runtime.js";
import { mergeSnapshot } from "./documents.js";

// Create the page and its card in the same tenant transaction. Keep every
// source note intact so offline writers can still merge changes to their text.
export async function createBoardPage(
  ctx: Ctx,
  boardId: string,
  title: string,
  input: Record<string, unknown>,
  mode: "page-from-notes" | "linked-page" | "page-from-votes",
) {
  const { x, y } = input;
  const from = mode === "linked-page" ? id(input.from) : undefined;
  const reporting = mode === "page-from-votes";
  const notes = from || reporting ? [] : input.notes;
  if (
    !Array.isArray(notes) ||
    (!from && !reporting && !notes.length) ||
    notes.length > 12 ||
    typeof x !== "number" ||
    typeof y !== "number" ||
    !Number.isFinite(x) ||
    !Number.isFinite(y)
  )
    return fail(400, "INVALID_REQUEST");
  const result = await ctx.c.query<{
    snapshot: Buffer | null;
    circle_id: string | null;
    personal_owner_id: string | null;
  }>(
    "SELECT snapshot,circle_id,personal_owner_id FROM collaboration_rooms WHERE organization_id=$1 AND id=$2 AND kind='board' AND NOT archived FOR UPDATE",
    [ctx.org.id, boardId],
  );
  const current = result.rows[0];
  if (!current) return fail(404, "RESOURCE_NOT_FOUND");
  const board = new Y.Doc(),
    page = new Y.Doc();
  try {
    if (current.snapshot) Y.applyUpdate(board, current.snapshot);
    const cards = board.getMap<Y.Map<unknown>>("cards");
    const seen = new Set<string>();
    const fragment = page.getXmlFragment("default");
    if (reporting) {
      const inputReport = input.report;
      if (
        !inputReport ||
        typeof inputReport !== "object" ||
        !("area" in inputReport)
      )
        return fail(400, "INVALID_REQUEST");
      const area = inputReport.area === "" ? "" : id(inputReport.area);
      const report = voteReport(board, area);
      if (
        !report.items.length ||
        (area && !report.label) ||
        !isDeepStrictEqual(report, inputReport)
      )
        return fail(409, "VERSION_CONFLICT");
      const paragraph = (text: string) => {
        const block = new Y.XmlElement("paragraph");
        fragment.push([block]);
        block.push([new Y.XmlText(text)]);
      };
      const label = report.label || "Todo o quadro";
      paragraph(
        label +
          " · " +
          (report.total > 12 ? "12 de " : "") +
          report.total +
          (report.total === 1 ? " cartão votado" : " cartões votados"),
      );
      const table = new Y.XmlElement("table");
      fragment.push([table]);
      const row = (number: string, header = false) => {
        const tr = new Y.XmlElement("tableRow");
        const cell = header ? "tableHeader" : "tableCell";
        const votes = new Y.XmlElement<Record<string, string | number[]>>(cell);
        const content = new Y.XmlElement(cell);
        table.push([tr]);
        votes.setAttribute("colwidth", [78]);
        tr.push([votes as Y.XmlElement, content]);
        const block = new Y.XmlElement("paragraph");
        votes.push([block]);
        block.push([new Y.XmlText(number)]);
        return content;
      };
      const caption = new Y.XmlElement("paragraph");
      row("Votos", true).push([caption]);
      caption.push([new Y.XmlText("Cartão")]);
      for (const item of report.items) {
        const content = row(String(item.count));
        if (item.pageId) {
          const link = new Y.XmlElement("roomReference");
          link.setAttribute("roomId", item.pageId);
          content.push([link]);
        } else {
          const block = new Y.XmlElement("paragraph");
          content.push([block]);
          block.push([new Y.XmlText(item.body.trim() || "Nota sem texto")]);
        }
        const ref = new Y.XmlElement("roomReference");
        ref.setAttribute("roomId", boardId);
        ref.setAttribute("cardId", item.id);
        content.push([ref]);
      }
      fragment.push([new Y.XmlElement("paragraph")]);
    }
    if (from) {
      if (!cards.has(from)) return fail(409, "VERSION_CONFLICT");
      const ref = new Y.XmlElement("roomReference");
      ref.setAttribute("roomId", boardId);
      ref.setAttribute("cardId", from);
      fragment.push([ref, new Y.XmlElement("paragraph")]);
    }
    for (const entry of notes) {
      if (
        !entry ||
        typeof entry !== "object" ||
        typeof entry.body !== "string" ||
        !entry.body.trim()
      )
        return fail(400, "INVALID_REQUEST");
      const key = id(entry.id);
      if (seen.has(key)) return fail(400, "INVALID_REQUEST");
      seen.add(key);
      const body = cards.get(key)?.get("body");
      const source = body instanceof Y.Text ? body.toString() : body;
      if (typeof source !== "string" || source !== entry.body)
        return fail(409, "VERSION_CONFLICT");
      const ref = new Y.XmlElement("roomReference");
      ref.setAttribute("roomId", boardId);
      ref.setAttribute("cardId", key);
      fragment.push([ref]);
      const block = new Y.XmlElement("paragraph");
      fragment.push([block]);
      block.push([new Y.XmlText(source)]);
    }
    if (
      cards.size >= 1000 ||
      board.getMap("workshop").get("presenting") === true
    )
      return fail(409, "VERSION_CONFLICT");
    for (const card of cards.values()) {
      if (
        Math.abs(Number(card.get("x")) - x) < CARD_WIDTH &&
        Math.abs(Number(card.get("y")) - y) < CARD_HEIGHT
      )
        return fail(409, "VERSION_CONFLICT");
    }
    const pageId = uuid(),
      cardId = uuid(),
      before = Y.encodeStateVector(board);
    const card = new Y.Map<unknown>();
    card.set("x", x);
    card.set("y", y);
    card.set("pageId", pageId);
    cards.set(cardId, card);
    if (from) board.getMap("edges").set(uuid(), { from, to: cardId });
    const update = Buffer.from(Y.encodeStateAsUpdate(board, before)).toString(
      "base64",
    );
    const boardBytes = mergeSnapshot(
      "board",
      current.snapshot,
      update,
      ctx.member.id,
    );
    const pageBytes = mergeSnapshot(
      "page",
      null,
      Buffer.from(Y.encodeStateAsUpdate(page)).toString("base64"),
      ctx.member.id,
    );
    await ctx.c.query(
      "INSERT INTO collaboration_rooms (organization_id,id,kind,title,personal_owner_id,circle_id,snapshot) VALUES ($1,$2,'page',$3,$4,$5,$6)",
      [
        ctx.org.id,
        pageId,
        title,
        current.personal_owner_id,
        current.circle_id,
        pageBytes,
      ],
    );
    await ctx.c.query(
      "UPDATE collaboration_rooms SET snapshot=$3 WHERE organization_id=$1 AND id=$2",
      [ctx.org.id, boardId, boardBytes],
    );
    return { id: pageId, cardId, update };
  } finally {
    board.destroy();
    page.destroy();
  }
}
