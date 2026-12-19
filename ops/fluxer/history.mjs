import fs from "node:fs";
import { createHash } from "node:crypto";

const targetOrigin = "http://localhost:18780";

export function validHistoryAttachments(items) {
  return Array.isArray(items) && new Set(items.map((item) => item?.filename)).size === items.length &&
    items.every((item) => item && typeof item.id === "string" && item.id &&
      typeof item.filename === "string" && item.filename && !/[\/\\\x00-\x1f\x7f]/u.test(item.filename) &&
      typeof item.contentType === "string" && /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i.test(item.contentType) &&
      Number.isSafeInteger(item.size) && item.size >= 0 &&
      typeof item.sha256 === "string" && /^[0-9a-f]{64}$/.test(item.sha256));
}

function checkedBytes(data, item) {
  if (!(data instanceof Uint8Array) || data.byteLength !== item.size ||
    createHash("sha256").update(data).digest("hex") !== item.sha256)
    throw Error("Arquivo divergente: " + item.id);
  return data;
}

async function multipart(record, payload, readSourceAttachment) {
  if (!record.attachments?.length) return payload;
  const attachments = record.attachments.map((file, id) => ({ id, filename: file.filename }));
  const form = new FormData();
  form.set("payload_json", JSON.stringify(record.kind === "topic"
    ? { ...payload, message: { ...payload.message, attachments } }
    : { ...payload, attachments }));
  for (const [number, source] of record.attachments.entries()) {
    const bytes = checkedBytes(await readSourceAttachment({ source, record }), source);
    form.append("files[" + number + "]", new Blob([bytes], { type: source.contentType }), source.filename);
  }
  return form;
}

async function verifyAttachments(record, call, channelId, messageId, readTargetAttachment) {
  if (!record.attachments?.length) return undefined;
  const message = await call("GET", "/channels/" + channelId + "/messages/" + messageId);
  if (message?.id !== messageId || message.channel_id !== channelId ||
    !Array.isArray(message.attachments) || message.attachments.length !== record.attachments.length)
    throw Error("Recibo de arquivos inválido: " + record.id);
  const receipts = [];
  for (const source of record.attachments) {
    const matches = message.attachments.filter((item) => item?.filename === source.filename);
    const target = matches[0];
    if (matches.length !== 1 || !/^[1-9][0-9]*$/.test(target.id) || target.size !== source.size)
      throw Error("Recibo de arquivo inválido: " + source.id);
    checkedBytes(await readTargetAttachment({ channelId, messageId, attachment: target }), source);
    receipts.push({ sourceId: source.id, targetId: target.id, filename: source.filename, sha256: source.sha256 });
  }
  return receipts;
}

// Input is an explicit, ordered export. Authors are attributed in text, never impersonated.
export async function importHistory({
  records,
  channels,
  guild,
  call,
  stateFile,
  readSourceAttachment,
  readTargetAttachment,
}) {
  const read = () =>
    fs.existsSync(stateFile) ? fs.readFileSync(stateFile, "utf8") : undefined;
  const initial = read();
  const state =
    initial !== undefined
      ? JSON.parse(initial)
      : { version: 1, items: {}, pending: null };
  const save = () => {
    const tmp = stateFile + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, stateFile);
  };
  if (state.pending)
    throw Error(
      "Resultado de envio incerto; reconciliar pendência antes de continuar: " +
        state.pending.id,
    );
  // Validate the entire source before the first network write. Topic IDs are
  // assigned remotely, so refer to source topics while checking reply order.
  const verifiedForums = new Map();
  async function checkDestination(saved, record, expectedChannel) {
    const invalid = () => {
      throw Error("Destino alterado: " + record.id);
    };
    const base = `${targetOrigin}/channels/${guild}/${saved.channelId}`;
    if (
      saved.sourceChannel !== undefined &&
      saved.sourceChannel !== record.channel
    )
      invalid();
    if (saved.kind === "topic") {
      if (
        saved.targetUrl !== base ||
        saved.channelId !== saved.threadId ||
        !/^[1-9]\d*$/.test(saved.threadId)
      )
        invalid();
      // Version 1 stored only the thread ID. Verify the parent on the server
      // before trusting a legacy thread. Never infer it from the new mapping.
      let forum = saved.forumId ?? verifiedForums.get(saved.threadId);
      if (!forum) {
        const remote = await call("GET", "/channels/" + saved.threadId);
        if (
          remote?.id !== saved.threadId ||
          remote.guild_id !== guild ||
          !remote.parent_id
        )
          invalid();
        forum = remote.parent_id;
        verifiedForums.set(saved.threadId, forum);
      }
      if (
        forum !== channels[record.channel] ||
        (expectedChannel && expectedChannel !== saved.threadId)
      )
        invalid();
    } else if (
      saved.targetUrl !== base + "/" + saved.messageId ||
      expectedChannel !== saved.channelId
    )
      invalid();
  }
  const seen = new Map();
  const pending = [];
  for (const r of records) {
    if (
      !r.id ||
      !r.author ||
      !r.text ||
      !r.sourceUrl ||
      !r.channel ||
      seen.has(r.id) ||
      Object.hasOwn(Object.prototype, r.id)
    )
      throw Error("Registro inválido ou ID duplicado");
    const u = new URL(r.sourceUrl);
    if (!["http:", "https:"].includes(u.protocol) || u.username || u.password)
      throw Error("URL de origem inválida");
    if (!Object.hasOwn(channels, r.channel) || !channels[r.channel])
      throw Error("Canal sem mapeamento: " + r.channel);
    if (r.kind === "topic" && (!r.title?.trim() || r.topic || r.replyTo))
      throw Error("Tópico inválido");
    const lookup = (id) => seen.get(id) ?? state.items[id];
    if (r.topic) {
      const topic = lookup(r.topic);
      if (
        topic?.kind !== "topic" ||
        (topic.channel && topic.channel !== r.channel)
      )
        throw Error("Tópico ausente: " + r.topic);
    }
    if (r.replyTo) {
      const parent = lookup(r.replyTo);
      if (
        !parent ||
        (parent.channel &&
          (parent.channel !== r.channel ||
            (parent.kind === "topic" ? parent.id : parent.topic) !== r.topic))
      )
        throw Error("Resposta sem mensagem anterior no canal: " + r.id);
    }
    const expected = r.topic
      ? state.items[r.topic]?.threadId
      : channels[r.channel];
    if (r.topic && !seen.has(r.topic))
      await checkDestination(state.items[r.topic], r, expected);
    if (r.replyTo && !seen.has(r.replyTo) && r.replyTo !== r.topic)
      await checkDestination(state.items[r.replyTo], r, expected);
    if (r.attachments !== undefined &&
      (!validHistoryAttachments(r.attachments) || (r.attachments.length &&
        (typeof readSourceAttachment !== "function" || typeof readTargetAttachment !== "function"))))
      throw Error("Arquivos de origem pendentes: " + r.id);
    const hash = createHash("sha256").update(JSON.stringify(r)).digest("hex");
    const old = state.items[r.id];
    if (old) {
      if (old.hash !== hash) throw Error("Origem alterada: " + r.id);
      if ((r.kind === "topic") !== (old.kind === "topic"))
        throw Error("Destino alterado: " + r.id);
      await checkDestination(
        old,
        r,
        old.kind === "topic" ? undefined : expected,
      );
    } else pending.push({ r, hash });
    seen.set(r.id, r);
  }
  if (!pending.length) return state;
  // Checking a legacy topic above yields to the event loop. Another importer may
  // have completed since the snapshot, even if no writer currently holds the lock.
  const lock = stateFile + ".lock";
  try {
    fs.mkdirSync(lock, { mode: 0o700 });
  } catch (error) {
    if (error.code === "EEXIST")
      throw Error("Mapa de importação em uso. Verifique o processo anterior.");
    throw error;
  }
  try {
    if (read() !== initial)
      throw Error(
        "Mapa de importação alterado durante a verificação. Releia o estado.",
      );
    for (const { r, hash } of pending) {
      let destination = channels[r.channel];
      if (r.topic) {
        const topic = state.items[r.topic];
        if (!topic || topic.kind !== "topic")
          throw Error("Tópico ausente: " + r.topic);
        destination = topic.threadId;
      }
      if (!destination) throw Error("Canal sem mapeamento: " + r.channel);
      let reference;
      if (r.replyTo) {
        const parent = state.items[r.replyTo];
        if (!parent || parent.channelId !== destination)
          throw Error("Resposta sem mensagem anterior no canal: " + r.id);
        reference = { message_id: parent.messageId, channel_id: destination };
      }
      const content = `${r.text}\n-# Histórico OrgMap · ${r.author} · [Ver original](${r.sourceUrl})`;
      const nonce = createHash("sha256")
        .update(r.id)
        .digest("hex")
        .slice(0, 32);
      const payload = await multipart(r, r.kind === "topic"
        ? { name: r.title || "Histórico", message: { content, allowed_mentions: { parse: [] } } }
        : {
            content,
            nonce,
            allowed_mentions: { parse: [], replied_user: false },
            ...(reference ? { message_reference: reference } : {}),
          }, readSourceAttachment);
      state.pending = {
        id: r.id,
        hash,
        destination,
        kind: r.kind || "message",
      };
      save();
      let result;
      if (r.kind === "topic") {
        result = await call("POST", `/channels/${destination}/threads`, payload);
        if (
          !result?.id ||
          (result.parent_id !== undefined && result.parent_id !== destination)
        )
          throw Error("Recibo de tópico inválido");
        state.items[r.id] = {
          kind: "topic",
          sourceChannel: r.channel,
          forumId: destination,
          hash,
          threadId: result.id,
          messageId: result.id,
          channelId: result.id,
          sourceUrl: r.sourceUrl,
          targetUrl: `${targetOrigin}/channels/${guild}/${result.id}`,
        };
      } else {
        result = await call("POST", `/channels/${destination}/messages`, payload);
        if (
          !result?.id ||
          (result.channel_id !== undefined && result.channel_id !== destination)
        )
          throw Error("Recibo de mensagem inválido");
        if (reference) {
          // A partial POST response may omit the parent. Read only the
          // acknowledged ID and leave pending intact if it cannot be verified.
          let received = result.message_reference;
          if (received === undefined) {
            if (typeof result.id !== "string" || !/^[1-9]\d*$/.test(result.id))
              throw Error("Recibo de mensagem inválido");
            const remote = await call(
              "GET",
              `/channels/${destination}/messages/${result.id}`,
            );
            if (remote?.id !== result.id || remote.channel_id !== destination)
              throw Error("Recibo de mensagem inválido");
            received = remote.message_reference;
          }
          if (
            received?.message_id !== reference.message_id ||
            (received.channel_id !== undefined && received.channel_id !== destination) ||
            (received.guild_id !== undefined && received.guild_id !== guild)
          )
            throw Error("Recibo de mensagem inválido");
        }
        state.items[r.id] = {
          kind: "message",
          sourceChannel: r.channel,
          hash,
          channelId: destination,
          messageId: result.id,
          sourceUrl: r.sourceUrl,
          targetUrl: `${targetOrigin}/channels/${guild}/${destination}/${result.id}`,
        };
      }
      const receipt = state.items[r.id];
      const attachments = await verifyAttachments(r, call, receipt.channelId, receipt.messageId, readTargetAttachment);
      if (attachments) receipt.attachments = attachments;
      if (r.authorId) receipt.sourceAuthorId = r.authorId;
      if (r.replyTo) {
        receipt.sourceParentId = r.replyTo;
        receipt.targetParentMessageId = reference.message_id;
      }
      state.pending = null;
      save();
    }
    return state;
  } finally {
    fs.rmdirSync(lock);
  }
}
