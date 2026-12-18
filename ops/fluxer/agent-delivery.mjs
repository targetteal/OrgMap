import fs from "node:fs";

// Local QA adapter: policy is an explicit grant, scoped to one account and channel.
export async function deliver({
  cookie,
  organizationId,
  channelId,
  content,
  policy,
  secret,
  fetcher = fetch,
}) {
  if (!/^orgmap_session=[A-Za-z0-9_.~%-]+$/.test(cookie))
    throw Error("Sessão inválida");
  const me = await fetcher("http://127.0.0.1:18789/api/v1/me", {
    headers: { cookie },
    redirect: "error",
    signal: AbortSignal.timeout(5000),
  });
  if (!me.ok) throw Error("Sessão OrgMap recusada");
  const data = (await me.json()).data,
    membership = data?.organizations?.find(
      (x) => x.id === organizationId && x.memberId,
    );
  if (
    !membership ||
    membership.memberType !== "MEMBER" ||
    (membership.status !== undefined && membership.status !== "ACTIVE") ||
    data.account?.id !== policy.accountId ||
    organizationId !== policy.organizationId ||
    channelId !== policy.channelId ||
    membership.memberId !== policy.memberId ||
    policy.enabled !== true ||
    (policy.expiresAt !== undefined &&
      !(
        typeof policy.expiresAt === "string" &&
        Date.parse(policy.expiresAt) > Date.now()
      ))
  )
    throw Error("Canal ou conta não autorizados");
  if (
    secret.channelId !== channelId ||
    secret.guildId !== policy.guildId ||
    !/^\d+$/.test(secret.id) ||
    !/^[A-Za-z0-9_-]+$/.test(secret.token)
  )
    throw Error("Webhook incompatível");
  if (typeof content !== "string" || !content.trim() || content.length > 1000)
    throw Error("Conteúdo inválido");
  const url = `http://localhost:18780/api/v1/webhooks/${secret.id}/${secret.token}`;
  const request = async (endpoint, options) => {
    try {
      return await fetcher(endpoint, {
        ...options,
        signal: AbortSignal.timeout(5000),
      });
    } catch {
      throw Error(
        options.method === "POST"
          ? "Recebimento não confirmado"
          : "Webhook indisponível",
      );
    }
  };
  const check = await request(url, { method: "GET", redirect: "error" });
  const actual = check.ok ? await check.json().catch(() => null) : null;
  if (
    actual?.id !== secret.id ||
    actual.channel_id !== channelId ||
    actual.guild_id !== policy.guildId
  )
    throw Error("Webhook incompatível");
  const response = await request(url + "?wait=true", {
    method: "POST",
    redirect: "error",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ content, allowed_mentions: { parse: [] } }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok)
    throw Error(
      result.code === "CAPTCHA_REQUIRED"
        ? "CAPTCHA_REQUIRED"
        : `Entrega recusada: HTTP ${response.status}`,
    );
  if (
    typeof result.id !== "string" ||
    !/^[1-9][0-9]{15,19}$/.test(result.id) ||
    result.author?.bot !== true ||
    result.channel_id !== channelId ||
    result.webhook_id !== secret.id
  )
    throw Error("Recebimento não confirmado");
  return {
    id: result.id,
    channelId: result.channel_id,
    webhookId: result.webhook_id,
    authorBot: result.author?.bot === true,
  };
}

export const readPrivate = (path) => JSON.parse(fs.readFileSync(path, "utf8"));
