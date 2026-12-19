import { validHistoryAttachments } from "./history.mjs";
import { createHash } from "node:crypto";

export const recordHash = (r) =>
  createHash("sha256").update(JSON.stringify(r)).digest("hex");

// Keep the exact record shape used by existing import receipts.
export async function exportRooms(options) {
  const preview = await previewRooms(options);
  const first = preview.pending[0];
  if (first) throw Error(first.reason + ": " + first.id);
  return preview.records;
}

// The report retains source identities without changing the import digest.
export async function previewRooms({
  base,
  org,
  rooms,
  cookie,
  origin,
  authors = {},
  destinations = {},
  fetcher = fetch,
}) {
  const b = new URL(base),
    o = new URL(origin);
  if (
    !["localhost", "127.0.0.1"].includes(b.hostname) ||
    (!["localhost", "127.0.0.1"].includes(o.hostname) &&
      !o.hostname.endsWith(".localhost"))
  )
    throw Error("Somente origem local de QA");
  const records = [];
  const identified = [];
  const items = [];
  const pending = [];
  const seen = new Set();
  for (const room of rooms) {
    const response = await fetcher(
      `${base}/api/v1${org}/collaboration/rooms/${encodeURIComponent(room.id)}`,
      {
        headers: { cookie },
        redirect: "error",
        signal: AbortSignal.timeout(15000),
      },
    );
    if (!response.ok) throw Error(`Falha ao ler sala: ${response.status}`);
    const data = await response.json();
    if (!Array.isArray(data.data?.messages))
      throw Error("Resposta de sala inválida");
    if (data.data.older?.offset) throw Error("Histórico parcial");
    const messages = data.data.messages;
    const byId = new Map(messages.map((x) => [x.id, x]));
    const eligibleParents = new Set();
    for (const m of messages) {
      if (m.removed) continue;
      const topic = room.forum && !m.parentId;
      const title = topic
        ? /^\*\*([^*\r\n]{1,140})\*\*(?:\n|$)/.exec(m.text)?.[1]
        : undefined;
      const author =
        m.assistantLabel ||
        (Object.hasOwn(authors, m.authorId) ? authors[m.authorId] : null) ||
        `Membro ${m.authorId}`;
      const attachments = validHistoryAttachments(m.attachments)
        ? m.attachments.map(({id, filename, contentType, size, sha256}) => ({id, filename, contentType, size, sha256}))
        : undefined;
      const item = {
        id: m.id ?? null,
        channel: room.id,
        authorId: m.authorId ?? null,
        assistantId: m.assistantId ?? null,
        author,
        parentId: m.parentId ?? null,
        quoteId: m.quoteId ?? null,
        sourceUrl: m.id ? `${origin}/channels/${room.id}/${m.id}` : null,
        ...(Object.hasOwn(destinations, room.id) ? { destinationChannel: destinations[room.id] } : {}),
        ...(attachments?.length ? { attachments } : {}),
      };
      items.push(item);

      let reason;
      if (!m.id || typeof m.text !== "string" || !m.text)
        reason = "Mensagem incompleta";
      else if (typeof m.authorId !== "string" || !m.authorId.trim())
        reason = "Autoria sem identidade verificável";
      else if (m.attachments !== undefined && !attachments)
        reason = "Arquivo sem metadados verificáveis";
      else if (seen.has(m.id) || Object.hasOwn(Object.prototype, m.id))
        reason = "ID duplicado ou inválido";
      else if (m.parentId && !eligibleParents.has(m.parentId))
        reason = "Pai ausente ou pendente";
      else if (room.forum && m.parentId && byId.get(m.parentId)?.parentId)
        reason = "Pai do fórum não é um tópico";
      else if (m.quoteId && (!byId.has(m.quoteId) || byId.get(m.quoteId).removed))
        reason = "Citação ausente";
      else if (topic && !title)
        reason = "Tópico sem título válido";
      if (m.id) seen.add(m.id);
      if (reason) {
        pending.push({ ...item, reason });
        continue;
      }
      eligibleParents.add(m.id);
      const quoteUrl = m.quoteId
        ? `${origin}/channels/${room.id}/${m.quoteId}`
        : undefined;
      const text =
        m.text + (quoteUrl ? `\n\nCitação original: ${quoteUrl}` : "");
      const record = {
        id: m.id,
        channel: room.id,
        author,
        text,
        sourceUrl: item.sourceUrl,
        ...(attachments?.length ? { attachments } : {}),
        ...(topic ? { kind: "topic", title } : {}),
        ...(room.forum && m.parentId ? { topic: m.parentId } : {}),
        ...(m.parentId ? { replyTo: m.parentId } : {}),
        ...(m.quoteId ? { quoteId: m.quoteId } : {}),
      };
      records.push(record);
      identified.push({ ...record, authorId: m.authorId });
    }
  }
  return {
    items,
    pending,
    records: pending.length ? null : records,
    identifiedRecords: pending.length ? null : identified,
  };
}

// Only adopt an existing copy when its links, channel and source text are verified.
export function adoptExisting({
  state,
  record,
  sourceUrl,
  targetUrl,
  message,
  expectedGuildId,
  expectedChannelId,
  expectedPublisherId,
  expectedOrigin,
}) {
  const u = new URL(targetUrl);
  const source = new URL(sourceUrl);
  const accepted = [
    `${record.text}\n-# Histórico OrgMap · ${record.author} · [Ver original](${sourceUrl})`,
    `${record.text}\n-# Histórico do OrgMap · [Ver original](${sourceUrl})`,
    `${record.text} ${sourceUrl}`,
  ];
  if (
    !["http:", "https:"].includes(u.protocol) ||
    !["localhost", "127.0.0.1"].includes(u.hostname) ||
    u.origin !== expectedOrigin ||
    ![expectedGuildId, expectedChannelId, message.id, expectedPublisherId].every(
      (id) => typeof id === "string" && /^[a-zA-Z0-9_-]+$/.test(id),
    ) ||
    targetUrl !== `${u.origin}/channels/${expectedGuildId}/${expectedChannelId}/${message.id}` ||
    !["http:", "https:"].includes(source.protocol) ||
    (!["localhost", "127.0.0.1"].includes(source.hostname) &&
      !source.hostname.endsWith(".localhost")) ||
    sourceUrl !== `${source.origin}/channels/${record.channel}/${record.id}` ||
    sourceUrl !== record.sourceUrl ||
    record.kind === "topic" || record.topic || record.replyTo ||
    (record.attachments !== undefined && (!validHistoryAttachments(record.attachments) || record.attachments.length)) ||
    (message.attachments !== undefined && (!Array.isArray(message.attachments) || message.attachments.length)) ||
    !accepted.includes(message.content) ||
    message.webhook_id != null ||
    message.author?.id !== expectedPublisherId ||
    message.channel_id !== expectedChannelId
  )
    throw Error("Cópia existente não confere");
  if (state.items[record.id]) throw Error("Registro já mapeado");
  state.items[record.id] = {
    kind: "message",
    hash: recordHash(record),
    channelId: expectedChannelId,
    messageId: message.id,
    sourceUrl,
    targetUrl,
  };
}
