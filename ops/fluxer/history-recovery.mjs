import { createHash } from "node:crypto";

const id = (value) => typeof value === "string" && /^[1-9][0-9]{15,19}$/.test(value);
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");

// Read-only package. The caller supplies the authenticated Fluxer transport.
// Verify the package from disk before a separately authorized removal.
export async function exportHistoryRecovery({ state, guild, call, readTargetAttachment }) {
  if (!id(guild) || state.version !== 1 || state.pending)
    throw Error("A migração precisa de recibos confirmados antes da recuperação");
  const plans = new Map();
  for (const [sourceId, receipt] of Object.entries(state.items)) {
    if (!id(receipt.channelId) || !id(receipt.messageId) ||
      (receipt.kind === "topic" && (receipt.threadId !== receipt.channelId || receipt.messageId !== receipt.threadId || !id(receipt.forumId))))
      throw Error("Recibo incompatível: " + sourceId);
    const plan = plans.get(receipt.channelId) ?? { copies: new Map(), forum: undefined };
    if (plan.copies.has(receipt.messageId)) throw Error("Recibo duplicado: " + sourceId);
    if (receipt.kind === "topic") plan.forum = receipt.forumId;
    plan.copies.set(receipt.messageId, { sourceId, sourceUrl: receipt.sourceUrl });
    plans.set(receipt.channelId, plan);
  }

  const channels = [];
  for (const [channelId, plan] of plans) {
    const path = "/channels/" + channelId;
    const channel = await call("GET", path);
    if (channel?.id !== channelId || channel.guild_id !== guild ||
      (plan.forum && channel.parent_id !== plan.forum))
      throw Error("Destino da recuperação mudou: " + channelId);

    const messages = new Map();
    let before;
    for (;;) {
      const suffix = before ? "&before=" + before : "";
      const page = await call("GET", path + "/messages?limit=50" + suffix);
      if (!Array.isArray(page) || page.length > 50)
        throw Error("Página de recuperação inválida: " + channelId);
      for (const message of page) {
        if (!id(message?.id) || message.channel_id !== channelId || messages.has(message.id) ||
          (before && BigInt(message.id) >= BigInt(before)))
          throw Error("Histórico inconsistente: " + channelId);
        messages.set(message.id, message);
      }
      if (page.length < 50) break;
      before = page.reduce((oldest, message) => BigInt(message.id) < BigInt(oldest) ? message.id : oldest, page[0].id);
    }

    if ([...plan.copies.keys()].some((messageId) => !messages.has(messageId)))
      throw Error("Cópia importada ausente: " + channelId);
    const firstCopy = [...plan.copies.keys()].reduce((first, next) => first < BigInt(next) ? first : BigInt(next), 2n ** 64n);
    const copies = [];
    const preserved = [];
    for (const [messageId, message] of messages) {
      const copy = plan.copies.get(messageId);
      const attachments = [];
      for (const attachment of message.attachments ?? []) {
        if (!id(attachment?.id) || !Number.isSafeInteger(attachment.size) || attachment.size < 0)
          throw Error("Arquivo de recuperação inválido: " + messageId);
        const bytes = await readTargetAttachment({ channelId, messageId, attachment });
        if (!(bytes instanceof Uint8Array) || bytes.byteLength !== attachment.size)
          throw Error("Arquivo de recuperação incompleto: " + attachment.id);
        attachments.push({
          id: attachment.id,
          filename: attachment.filename,
          sha256: digest(bytes),
          content: Buffer.from(bytes).toString("base64"),
        });
      }
      const entry = {
        messageId,
        authorId: message.author?.id,
        text: message.content,
        ...(message.message_reference ? { replyTo: message.message_reference.message_id } : {}),
        attachments,
      };
      if (copy) copies.push({ ...entry, ...copy });
      else preserved.push({
        ...entry,
        relation: BigInt(messageId) < firstCopy ? "before-import" : "new-or-concurrent",
      });
    }
    channels.push({ channelId, parentId: channel.parent_id ?? null, copies, preserved });
  }
  return { version: 1, guild, channels };
}
