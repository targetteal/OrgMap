import { fluxerLinkId, snowflake } from "../modules/collaboration/fluxer-id.js";
import { fluxerChannelAdmission } from "../modules/collaboration/fluxer-admission.js";
import type { FluxerChannelBinding } from "../modules/collaboration/fluxer-access.js";
import type { FluxerBridge } from "../modules/collaboration/fluxer-bridge.js";

export type LocalFluxerConfig = {
  api: string;
  publicUrl?: string;
  org: string;
  guild: string;
  channels: Record<string, string>;
  managedCreation?: {
    serviceToken: string;
    receiptReaderMemberId: string;
    circleCategories: Record<string, string>;
  };
  recipients: {
    memberId: string;
    accountId: string;
    subject: string;
    subjectToken: string;
  }[];
};

// Adapter for a local installation. The operator file is private,
// and no user credential or subject ID belongs in the public route catalog.
export function localFluxerBridge(
  config: LocalFluxerConfig,
  options: { managedLinks?: true } = {},
): FluxerBridge & {
  diagnose: () => Promise<
    { index: number; state: string; readable: number; total: number }[]
  >;
} {
  const origin = config.publicUrl ? publicFluxerOrigin(config.publicUrl) : undefined;
  const identities = new Map<
    string,
    { accountId: string; subject: string; port: ReturnType<typeof reader> }
  >();
  if (
    !snowflake(config.guild) ||
    !Object.values(config.channels).every(snowflake) ||
    !config.recipients.length ||
    !Object.keys(config.channels).length
  )
    throw Error("FLUXER_LOCAL_CONFIG_INVALID");
  const seen = new Set<string>();
  const accounts = new Set<string>();
  const tokens = new Set<string>();
  for (const recipient of config.recipients) {
    if (
      !snowflake(recipient.subject) ||
      !recipient.subjectToken.trim() ||
      recipient.subjectToken !== recipient.subjectToken.trim() ||
      /[\r\n]/.test(recipient.subjectToken)
    )
      throw Error("FLUXER_LOCAL_CONFIG_INVALID");
    if (
      identities.has(recipient.memberId) ||
      seen.has(recipient.subject) ||
      accounts.has(recipient.accountId) ||
      tokens.has(recipient.subjectToken)
    )
      throw Error("FLUXER_DUPLICATE_IDENTITY");
    seen.add(recipient.subject);
    accounts.add(recipient.accountId);
    tokens.add(recipient.subjectToken);
    const { subject, accountId, subjectToken } = recipient;
    identities.set(recipient.memberId, {
      accountId,
      subject,
      port: reader(
        { api: config.api, subjectToken },
        {
          org: config.org,
          guild: config.guild,
          channels: { ...config.channels },
          subject,
          accountId,
          memberId: recipient.memberId,
        },
      ),
    });
  }
  if (
    new Set(Object.values(config.channels)).size !==
    Object.keys(config.channels).length
  )
    throw Error("FLUXER_AMBIGUOUS_CHANNEL");
  const managed = config.managedCreation;
  let channelAdmission: FluxerBridge["channelAdmission"];
  const canReadLinkedChannel = managed || options.managedLinks
    ? localFluxerLinkedChannelViewer(config)
    : undefined;
  if (managed) {
    const receiptReader = config.recipients.find(({ memberId }) => memberId === managed.receiptReaderMemberId);
    const categories = Object.entries(managed.circleCategories);
    if (
      !receiptReader || !/^[a-f0-9]{64}$/.test(managed.serviceToken) ||
      tokens.has(managed.serviceToken) ||
      categories.some(([circle, category]) => !fluxerLinkId.test(circle) || !snowflake(category)) ||
      new Set(categories.map(([, category]) => category)).size !== categories.length
    ) throw Error("FLUXER_LOCAL_CONFIG_INVALID");
    const recipients = config.recipients.map(({ memberId, accountId, subject }) => ({
      memberId, accountId, subject,
    }));
    const bySubject = new Map(recipients.map((recipient) => [recipient.subject, recipient]));
    channelAdmission = fluxerChannelAdmission({
      organizationId: config.org,
      guildId: config.guild,
      serviceToken: managed.serviceToken,
      resolveActor: (subject) => bySubject.get(subject),
      creation: { recipients, circleCategories: { ...managed.circleCategories } },
      readReservedChannel: localFluxerReceiptReader({
        api: config.api, guildId: config.guild, readerSubject: receiptReader.subject,
        subjectToken: receiptReader.subjectToken,
      }),
      canReadLinkedChannel,
    });
  }
  return {
    ...(origin ? { origin } : {}),
    ...(canReadLinkedChannel ? { canReadLinkedChannel } : {}),
    ...(channelAdmission ? { channelAdmission } : {}),
    routes: JSON.stringify({
      org: config.org,
      guild: config.guild,
      channels: config.channels,
      members: [...identities.keys()],
    }),
    // Operator-only. Never return identifiers, credentials, messages, or raw exceptions.
    async diagnose() {
      const report = [];
      const rooms = Object.entries(config.channels);
      for (const [memberId, entry] of identities) {
        let readable = 0;
        let state = "READY";
        try {
          for (const [roomId, channelId] of rooms) {
            if (
              await entry.port.canReadChannel({
                organizationId: config.org,
                memberId,
                accountId: entry.accountId,
                subject: entry.subject,
                guildId: config.guild,
                roomId,
                channelId,
              })
            )
              readable++;
          }
          if (!readable) state = "DENIED";
          else if (readable !== rooms.length) state = "PARTIAL";
        } catch (error) {
          const code = error instanceof Error ? error.message : "";
          state = [
            "FLUXER_SUBJECT_MISMATCH",
            "FLUXER_SUBJECT_UNVERIFIED",
            "FLUXER_CHANNEL_MISMATCH",
            "FLUXER_CHANNEL_PROBE_FAILED",
            "FLUXER_BINDING_MISMATCH",
          ].includes(code)
            ? code
            : "UNAVAILABLE";
        }
        report.push({
          index: report.length + 1,
          state,
          readable,
          total: rooms.length,
        });
      }
      return report;
    },
    identity(org, account, member) {
      const entry = identities.get(member);
      if (org !== config.org || entry?.accountId !== account || !entry) return;
      return { subject: entry.subject, port: entry.port };
    },
  };
}

function isLoopbackHost(hostname: string) {
  return ["localhost", "127.0.0.1", "[::1]"].includes(hostname);
}

/**
 * Validated production origin for the embedded Fluxer client. HTTPS is accepted
 * anywhere; plain HTTP only on loopback (local dev/QA).
 */
export function publicFluxerOrigin(raw: string) {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("FLUXER_LOCAL_CONFIG_INVALID");
  }
  if (
    (url.protocol !== "https:" &&
      !(url.protocol === "http:" && isLoopbackHost(url.hostname))) ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash ||
    ![url.origin, url.origin + "/"].includes(raw)
  )
    throw new Error("FLUXER_LOCAL_CONFIG_INVALID");
  return url.origin;
}

function localApiReader(config: { api: string; subjectToken: string }) {
  const origin = new URL(config.api);
  const loopback = isLoopbackHost(origin.hostname);
  // Internal Docker/Coolify service hostnames (single label, e.g. "fluxer")
  // require an explicit operator opt-in; every other non-loopback URL stays rejected.
  const internalAllowed =
    process.env.ORGMAP_FLUXER_ALLOW_INTERNAL_API === "1" &&
    /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(origin.hostname);
  if (
    (!["http:", "https:"].includes(origin.protocol) ||
      (origin.protocol === "http:" && !loopback && !internalAllowed) ||
      ![origin.origin, origin.origin + "/"].includes(config.api) ||
      origin.username ||
      origin.password ||
      origin.pathname !== "/" ||
      origin.search ||
      origin.hash ||
      !config.subjectToken)
  )
    throw new Error("FLUXER_LOCAL_CONFIG_INVALID");
  async function call(path: string) {
    return fetch(new URL("/api/v1" + path, origin), {
      method: "GET",
      headers: {
        "X-Fluxer-Features": "channel_threads",
        authorization: config.subjectToken,
      },
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
  }
  return call;
}

// Use an installation-owned reader with access to the approved overwrites.
// The creator can be outside the audience and cannot supply read credentials.
export function localFluxerReceiptReader(config: {
  api: string;
  guildId: string;
  readerSubject: string;
  subjectToken: string;
}) {
  if (!snowflake(config.guildId) || !snowflake(config.readerSubject))
    throw new Error("FLUXER_LOCAL_CONFIG_INVALID");
  const call = localApiReader(config);
  return async (guildId: string, channelId: string): Promise<unknown> => {
    if (guildId !== config.guildId || !snowflake(channelId))
      throw new Error("FLUXER_BINDING_MISMATCH");
    const session = await call("/users/@me");
    if (!session.ok || (await session.json()).id !== config.readerSubject)
      throw new Error("FLUXER_SUBJECT_UNVERIFIED");
    const response = await call("/channels/" + channelId);
    if (response.status === 404 && (await response.json()).code === "UNKNOWN_CHANNEL")
      return undefined;
    if (!response.ok) throw new Error("FLUXER_CHANNEL_PROBE_FAILED");
    return response.json();
  };
}

/** Native authorization for a verified link as the current OrgMap member. */
export function localFluxerLinkedChannelViewer(config: LocalFluxerConfig) {
  const readers = new Map(config.recipients.map((recipient) => [
    recipient.memberId, {
      ...recipient,
      read: localFluxerReceiptReader({
        api: config.api, guildId: config.guild,
        readerSubject: recipient.subject, subjectToken: recipient.subjectToken,
      }),
    },
  ]));
  return async (
    viewer: { organizationId: string; memberId: string; accountId: string },
    channelId: string,
  ) => {
    const reader = readers.get(viewer.memberId);
    if (!reader || viewer.organizationId !== config.org || viewer.accountId !== reader.accountId)
      return false;
    const result = await reader.read(config.guild, channelId) as { id?: string; guild_id?: string } | undefined;
    return result?.id === channelId && result.guild_id === config.guild;
  };
}

function reader(
  config: { api: string; subjectToken: string },
  scope: Pick<LocalFluxerConfig, "org" | "guild" | "channels"> &
    Pick<FluxerChannelBinding, "subject" | "accountId" | "memberId">,
) {
  const call = localApiReader(config);
  function assertBinding(b: FluxerChannelBinding) {
    if (
      b.organizationId !== scope.org ||
      b.guildId !== scope.guild ||
      b.subject !== scope.subject ||
      b.accountId !== scope.accountId ||
      b.memberId !== scope.memberId ||
      !Object.hasOwn(scope.channels, b.roomId) ||
      scope.channels[b.roomId] !== b.channelId
    )
      throw Error("FLUXER_BINDING_MISMATCH");
  }
  async function verify(b: FluxerChannelBinding) {
    assertBinding(b);
    const r = await call("/users/@me");
    if (!r.ok) throw new Error("FLUXER_SUBJECT_UNVERIFIED");
    const user = (await r.json()) as { id?: string };
    if (user.id !== b.subject) throw new Error("FLUXER_SUBJECT_MISMATCH");
  }
  async function probe(b: FluxerChannelBinding) {
    const r = await call(`/channels/${b.channelId}`);
    if (r.status === 403) return false;
    // A channel hidden by a member overwrite is masked as UNKNOWN_CHANNEL.
    // Omit that route for this reader. This is not proof of guild removal.
    if (r.status === 404) {
      const error = await r.json().catch(() => null);
      if (error?.code === "UNKNOWN_CHANNEL") return false;
    }
    if (!r.ok) throw new Error("FLUXER_CHANNEL_PROBE_FAILED");
    const channel = (await r.json()) as { id?: string; guild_id?: string };
    if (channel.id !== b.channelId || channel.guild_id !== b.guildId)
      throw new Error("FLUXER_CHANNEL_MISMATCH");
    return true;
  }
  return {
    async canReadChannel(b: FluxerChannelBinding) {
      await verify(b);
      return probe(b);
    },
    // One token, one viewer and one catalog read. Never cache a permission
    // across requests. Limit concurrent probes against the local service.
    async canReadChannels(bindings: readonly FluxerChannelBinding[]) {
      if (!bindings.length) return [];
      bindings.forEach(assertBinding);
      await verify(bindings[0]);
      const results: boolean[] = [];
      for (let i = 0; i < bindings.length; i += 4) {
        results.push(...await Promise.all(bindings.slice(i, i + 4).map(probe)));
      }
      return results;
    },
    async readSourceMessage(b: FluxerChannelBinding, messageId: string) {
      if (!snowflake(messageId)) return;
      await verify(b);
      const response = await call("/channels/" + b.channelId + "/messages/" + messageId);
      if (response.status === 403 || response.status === 404) return;
      if (!response.ok) throw Error("FLUXER_SOURCE_UNAVAILABLE");
      const item = (await response.json()) as { id?: string; channel_id?: string; content?: unknown };
      if (item.id !== messageId || item.channel_id !== b.channelId || typeof item.content !== "string")
        return;
      return { id: messageId, channelId: b.channelId, text: item.content };
    },
    async readMessages(b: FluxerChannelBinding, after?: string) {
      await verify(b);
      const params = new URLSearchParams({ limit: "50" });
      if (after) params.set("after", after);
      const response = await call(
        "/channels/" + b.channelId + "/messages?" + params,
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
  };
}
