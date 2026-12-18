import type {
  FluxerAccessPort,
  FluxerChannelBinding,
} from "../../server/modules/collaboration/fluxer-access.js";

/** Local synthetic QA only. Credentials are injected, never logged. */
export function localFluxerAccess(config: {
  api: string;
  subjectToken: string;
  guildAdminToken: string;
  sessionAdminKey?: string;
}): FluxerAccessPort &
  import("../../server/modules/collaboration/fluxer-events.js").FluxerMessagePort {
  const origin = new URL(config.api);
  if (
    origin.protocol !== "http:" ||
    !["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname) ||
    origin.username ||
    origin.password ||
    origin.pathname !== "/" ||
    origin.search ||
    origin.hash ||
    !config.subjectToken ||
    !config.guildAdminToken
  )
    throw new Error("FLUXER_LOCAL_CONFIG_INVALID");
  async function call(
    path: string,
    token: string,
    method = "GET",
    admin = false,
    body?: string,
  ) {
    return fetch(new URL("/api/v1" + path, origin), {
      method,
      body,
      headers: {
        ...(body ? { "content-type": "application/json" } : {}),
        "X-Fluxer-Features": "channel_threads",
        authorization: admin ? `Admin ${token}` : token,
      },
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
  }
  async function verify(b: FluxerChannelBinding) {
    const r = await call("/users/@me", config.subjectToken);
    if (!r.ok) throw new Error("FLUXER_SUBJECT_UNVERIFIED");
    const user = (await r.json()) as { id?: string };
    if (user.id !== b.subject) throw new Error("FLUXER_SUBJECT_MISMATCH");
  }
  async function confirmChannel(b: FluxerChannelBinding, r: Response) {
    if (!r.ok) throw new Error("FLUXER_CHANNEL_PROBE_FAILED");
    const channel = (await r.json()) as {
      id?: string;
      guild_id?: string;
      permission_overwrites?: unknown;
    };
    if (channel.id !== b.channelId || channel.guild_id !== b.guildId)
      throw new Error("FLUXER_CHANNEL_MISMATCH");
    return channel;
  }
  return {
    async isGuildMember(b) {
      await verify(b);
      const r = await call(
        `/guilds/${b.guildId}/members/${b.subject}`,
        config.guildAdminToken,
      );
      const member = (await r.json()) as {
        code?: string;
        user?: { id?: string };
      };
      if (r.status === 404 && member.code === "UNKNOWN_MEMBER") return false;
      if (!r.ok || member.user?.id !== b.subject)
        throw new Error("FLUXER_MEMBERSHIP_UNVERIFIED");
      return true;
    },
    async canReadChannel(b) {
      await verify(b);
      const r = await call(`/channels/${b.channelId}`, config.subjectToken);
      if (
        r.status === 403 ||
        (r.status === 404 && (await r.json()).code === "UNKNOWN_CHANNEL")
      ) {
        // A hidden channel and an invalid binding can both return 404.
        await confirmChannel(
          b,
          await call(`/channels/${b.channelId}`, config.guildAdminToken),
        );
        return false;
      }
      await confirmChannel(b, r);
      return true;
    },
    async readMessages(b, after) {
      const params = new URLSearchParams({ limit: "50" });
      if (after) params.set("after", after);
      const response = await call(
        "/channels/" + b.channelId + "/messages?" + params,
        config.subjectToken,
      );
      if (!response.ok) throw Error("FLUXER_MESSAGE_READ_FAILED");
      const messages = (await response.json()) as {
        id: string;
        channel_id: string;
        author: { id: string };
        mentions?: { id: string }[];
      }[];
      return messages.map((m) => ({
        id: m.id,
        channelId: m.channel_id,
        author: m.author.id,
        mentions: (m.mentions ?? []).map((user) => user.id),
      }));
    },
    async denyChannelView(b, stillDenied) {
      await verify(b);
      const path = `/channels/${b.channelId}`;
      const read = async () => {
        const channel = await confirmChannel(
          b,
          await call(path, config.guildAdminToken),
        );
        return channelViewDenial(channel.permission_overwrites, b.subject);
      };
      const target = await read();
      const decision = await stillDenied();
      if (decision === false) return "obsolete";
      if (decision !== true) throw Error("FLUXER_INVALID_DENIAL_DECISION");
      if (target.changed) {
        const response = await call(
          path + "/permissions/" + b.subject,
          config.guildAdminToken,
          "PUT",
          false,
          JSON.stringify(target.body),
        );
        if (response.status !== 204) throw Error("FLUXER_OVERWRITE_FAILED");
        const verified = await read();
        if (
          verified.changed ||
          target.body.allow !== verified.body.allow ||
          target.body.deny !== verified.body.deny
        )
          throw Error("FLUXER_OVERWRITE_CONFLICT");
      }
      return "denied";
    },
    async removeFromGuild(b) {
      await verify(b);
      const r = await call(
        `/guilds/${b.guildId}/members/${b.subject}`,
        config.guildAdminToken,
        "DELETE",
      );
      if (!r.ok) throw new Error("FLUXER_GUILD_REMOVAL_FAILED");
    },
    ...(config.sessionAdminKey
      ? {
          async terminateSessions(b: FluxerChannelBinding) {
            await verify(b);
            const r = await call(
              `/admin/users/${b.subject}/sessions`,
              config.sessionAdminKey!,
              "DELETE",
              true,
            );
            if (!r.ok) throw new Error("FLUXER_SESSION_TERMINATION_FAILED");
          },
        }
      : {}),
  };
}

// Fluxer ChannelConstants.Permissions.VIEW_CHANNEL. Keep unrelated bits intact.
const viewChannel = 1n << 10n;
export function channelViewDenial(overwrites: unknown, subject: string) {
  if (
    !Array.isArray(overwrites) ||
    overwrites.some((o) => !o || typeof o.id !== "string")
  )
    throw Error("FLUXER_OVERWRITES_INVALID");
  const matches = overwrites.filter((o) => o.id === subject);
  const row = matches[0] ?? { type: 1, allow: "0", deny: "0" };
  const validBits = (v: unknown) =>
    typeof v === "string" && /^(0|[1-9]\d{0,38})$/.test(v);
  if (
    matches.length > 1 ||
    row.type !== 1 ||
    !validBits(row.allow) ||
    !validBits(row.deny)
  )
    throw Error("FLUXER_OVERWRITES_INVALID");
  const allow = (BigInt(row.allow) & ~viewChannel).toString();
  const deny = (BigInt(row.deny) | viewChannel).toString();
  return {
    changed: allow !== row.allow || deny !== row.deny,
    body: { type: 1, allow, deny },
  };
}
