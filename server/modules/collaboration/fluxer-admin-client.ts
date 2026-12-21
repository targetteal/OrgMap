import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";

export interface FluxerServiceCredentials {
  serviceUserId: string;
  adminApiKey: string;
  sessionToken: string;
  oidcClientId: string;
  oidcClientSecret: string;
}

export interface FluxerAdminClientConfig {
  apiOrigin: string;
  publicOrigin: string;
  credentials?: FluxerServiceCredentials;
  credentialsFile?: string;
  fetchImpl?: typeof fetch;
}

export interface ProvisionedGuild {
  guildId: string;
  defaultChannelId: string;
}

export interface FluxerChannelOverwrite {
  id: string;
  type: 0 | 1;
  allow: string;
  deny: string;
}

export interface FluxerGuildChannel {
  id: string;
  guildId: string;
  name: string;
  type: number;
  parentId: string | null;
  url?: string | null;
  permissionOverwrites?: FluxerChannelOverwrite[];
}

export interface FluxerCreatedWebhook {
  id: string;
  token: string;
  channelId: string;
  guildId: string;
  name: string;
}

export interface FluxerWebhookMessageResult {
  id: string;
  channelId: string;
  webhookId: string;
  authorBot: boolean;
}

export interface FluxerAdminClient {
  readonly publicOrigin: string;
  readonly apiOrigin: string;
  getCredentials(): Promise<FluxerServiceCredentials>;
  getProviderId(): Promise<string>;
  createGuild(name: string): Promise<ProvisionedGuild>;
  deleteGuild(guildId: string): Promise<void>;
  findUserIdBySubject(subject: string): Promise<string | null>;
  ensureSsoUser(input: {
    subject: string;
    username: string;
    displayName?: string;
  }): Promise<string>;
  forceAddMember(guildId: string, fluxerUserId: string): Promise<void>;
  kickMember(guildId: string, fluxerUserId: string): Promise<void>;
  syncMemberAccess?(input: {
    guildId: string;
    fluxerUserId: string;
    displayName: string;
    canManageChannels: boolean;
  }): Promise<void>;
  listGuildChannels(guildId: string): Promise<FluxerGuildChannel[]>;
  createChannel(
    guildId: string,
    input: {
      name: string;
      type: number;
      parentId?: string | null;
      url?: string;
      permissionOverwrites?: FluxerChannelOverwrite[];
    },
  ): Promise<FluxerGuildChannel>;
  updateChannel(
    channelId: string,
    input: {
      name?: string;
      parentId?: string | null;
      permissionOverwrites?: FluxerChannelOverwrite[];
    },
  ): Promise<FluxerGuildChannel>;
  deleteChannel(channelId: string): Promise<void>;
  canPostInChannel(guildId: string, channelId: string, userId: string): Promise<boolean>;
  findServiceChannelWebhook(channelId: string, name: string): Promise<FluxerCreatedWebhook | null>;
  createChannelWebhook(channelId: string, name: string): Promise<FluxerCreatedWebhook>;
  deleteWebhook(webhookId: string): Promise<void>;
  executeWebhook(
    webhookId: string,
    webhookToken: string,
    input: { content: string; username?: string },
  ): Promise<FluxerWebhookMessageResult>;
}

const SNOWFLAKE = /^[1-9][0-9]{15,19}$/;

function assertSnowflake(value: unknown, label: string): string {
  if (typeof value !== "string" || !SNOWFLAKE.test(value)) {
    throw new Error(`FLUXER_INVALID_${label}`);
  }
  return value;
}

function validateOrigin(raw: string, allowHttp: boolean, label: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`FLUXER_INVALID_${label}`);
  }
  if (url.origin !== raw || url.username || url.password) {
    throw new Error(`FLUXER_INVALID_${label}`);
  }
  if (url.protocol !== "https:" && !(allowHttp && url.protocol === "http:")) {
    throw new Error(`FLUXER_INVALID_${label}`);
  }
  return url.origin;
}

export function sanitizeFluxerUsername(displayName: string, memberId: string): string {
  const ascii = displayName
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 18);
  const suffix = createHash("sha256")
    .update(memberId)
    .digest("hex")
    .slice(0, 8);
  const base = ascii.length >= 2 ? ascii : "orgmap";
  return `${base}_${suffix}`.slice(0, 32);
}

export function slugifyFluxerChannelName(raw: string, fallback = "canal"): string {
  const slug = raw
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-{2,}/g, "-")
    .slice(0, 96);
  if (/^[a-z0-9][a-z0-9_-]{0,99}$/.test(slug)) return slug;
  return fallback;
}

export function createFluxerAdminClient(config: FluxerAdminClientConfig): FluxerAdminClient {
  const apiOrigin = validateOrigin(config.apiOrigin, true, "API_ORIGIN");
  const publicOrigin = validateOrigin(config.publicOrigin, true, "PUBLIC_ORIGIN");
  const doFetch = config.fetchImpl ?? fetch;
  let cachedCreds: FluxerServiceCredentials | undefined = config.credentials;
  let cachedProviderId: string | undefined;
  let cachedAccountIdentity: "username" | "email" | undefined;

  async function getCredentials(): Promise<FluxerServiceCredentials> {
    if (cachedCreds) return cachedCreds;
    if (!config.credentialsFile) {
      throw new Error("FLUXER_CREDENTIALS_MISSING");
    }
    const raw = JSON.parse(await readFile(config.credentialsFile, "utf8")) as Partial<FluxerServiceCredentials>;
    if (
      !raw ||
      typeof raw.serviceUserId !== "string" ||
      !SNOWFLAKE.test(raw.serviceUserId) ||
      typeof raw.adminApiKey !== "string" ||
      raw.adminApiKey.length < 16 ||
      typeof raw.sessionToken !== "string" ||
      raw.sessionToken.length < 16 ||
      typeof raw.oidcClientId !== "string" ||
      raw.oidcClientId.length < 3 ||
      typeof raw.oidcClientSecret !== "string" ||
      raw.oidcClientSecret.length < 32
    ) {
      throw new Error("FLUXER_CREDENTIALS_INVALID");
    }
    cachedCreds = raw as FluxerServiceCredentials;
    return cachedCreds;
  }

  async function request(
    path: string,
    init: {
      method?: string;
      auth: "none" | "admin" | "session";
      body?: unknown;
      timeoutMs?: number;
    },
  ): Promise<Response> {
    const headers: Record<string, string> = {};
    if (init.body !== undefined) {
      headers["content-type"] = "application/json";
    }
    if (init.auth === "admin") {
      const creds = await getCredentials();
      headers["authorization"] = `Admin ${creds.adminApiKey}`;
    } else if (init.auth === "session") {
      const creds = await getCredentials();
      headers["authorization"] = creds.sessionToken;
    }
    return doFetch(apiOrigin + path, {
      method: init.method ?? "GET",
      headers,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      redirect: "error",
      signal: AbortSignal.timeout(init.timeoutMs ?? 10000),
    });
  }

  async function loadWellKnown(): Promise<{ providerId: string; accountIdentity: "username" | "email" }> {
    if (cachedProviderId && cachedAccountIdentity) {
      return { providerId: cachedProviderId, accountIdentity: cachedAccountIdentity };
    }
    const res = await request("/.well-known/fluxer", { auth: "none" });
    if (!res.ok) {
      throw new Error(`FLUXER_WELL_KNOWN_FAILED:${res.status}`);
    }
    const doc = (await res.json()) as {
      sso?: { provider_trait?: unknown };
      features?: { account_identity?: unknown };
    };
    const trait = doc?.sso?.provider_trait;
    if (typeof trait !== "string" || !trait.startsWith("sso_provider:")) {
      throw new Error("FLUXER_SSO_PROVIDER_ID_UNAVAILABLE");
    }
    const id = trait.slice("sso_provider:".length).trim();
    if (!id) throw new Error("FLUXER_SSO_PROVIDER_ID_UNAVAILABLE");
    cachedProviderId = id;
    cachedAccountIdentity = doc?.features?.account_identity === "email" ? "email" : "username";
    return { providerId: cachedProviderId, accountIdentity: cachedAccountIdentity };
  }

  async function getProviderId(): Promise<string> {
    return (await loadWellKnown()).providerId;
  }

  async function createGuild(name: string): Promise<ProvisionedGuild> {
    const guildName = name.trim().slice(0, 100) || "OrgMap";
    const createRes = await request("/api/v1/guilds", {
      method: "POST",
      auth: "session",
      body: { name: guildName },
    });
    if (!createRes.ok) {
      const detail = await createRes.text().catch(() => "");
      throw new Error(`FLUXER_CREATE_GUILD_FAILED:${createRes.status}:${detail.slice(0, 200)}`);
    }
    const guild = (await createRes.json()) as { id?: unknown };
    const guildId = assertSnowflake(guild.id, "GUILD_ID");

    const channelsRes = await request(`/api/v1/guilds/${guildId}/channels`, {
      auth: "session",
    });
    let defaultChannelId: string | undefined;
    if (channelsRes.ok) {
      const channels = (await channelsRes.json()) as Array<{ id?: unknown; type?: unknown }>;
      if (Array.isArray(channels)) {
        const textChannel = channels.find(
          (ch) => (ch.type === 0 || ch.type === undefined) && typeof ch.id === "string" && SNOWFLAKE.test(ch.id),
        );
        if (textChannel && typeof textChannel.id === "string") {
          defaultChannelId = textChannel.id;
        }
      }
    }
    if (!defaultChannelId) {
      const makeChannel = await request(`/api/v1/guilds/${guildId}/channels`, {
        method: "POST",
        auth: "session",
        body: { name: "geral", type: 0 },
      });
      if (!makeChannel.ok) {
        const detail = await makeChannel.text().catch(() => "");
        throw new Error(`FLUXER_CREATE_CHANNEL_FAILED:${makeChannel.status}:${detail.slice(0, 200)}`);
      }
      const created = (await makeChannel.json()) as { id?: unknown };
      defaultChannelId = assertSnowflake(created.id, "CHANNEL_ID");
    } else {
      await Promise.all([
        request(`/api/v1/channels/${defaultChannelId}`, {
          method: "PATCH",
          auth: "session",
          body: { name: "geral" },
        }).catch(() => {}),
        request(`/api/v1/guilds/${guildId}/members/@me`, {
          method: "PATCH",
          auth: "session",
          body: { nick: "OrgMap" },
        }).catch(() => {}),
      ]);
      return { guildId, defaultChannelId };
    }
    await request(`/api/v1/guilds/${guildId}/members/@me`, {
      method: "PATCH",
      auth: "session",
      body: { nick: "OrgMap" },
    }).catch(() => {});
    return { guildId, defaultChannelId };
  }

  async function deleteGuild(guildId: string): Promise<void> {
    assertSnowflake(guildId, "GUILD_ID");
    const res = await request(`/api/v1/guilds/${guildId}`, {
      method: "DELETE",
      auth: "session",
    });
    if (res.status === 204 || res.status === 200 || res.status === 404) return;
    const detail = await res.text().catch(() => "");
    throw new Error(`FLUXER_DELETE_GUILD_FAILED:${res.status}:${detail.slice(0, 200)}`);
  }

  async function findUserIdBySubject(subject: string): Promise<string | null> {
    const providerId = await getProviderId();
    const qs = new URLSearchParams({ provider_id: providerId, subject });
    const res = await request(`/api/v1/admin/sso-identities?${qs.toString()}`, {
      auth: "admin",
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new Error(`FLUXER_LOOKUP_SSO_FAILED:${res.status}:${detail.slice(0, 200)}`);
    }
    const body = (await res.json()) as { sso_identity?: { user_id?: unknown } | null };
    const userId = body?.sso_identity?.user_id;
    return typeof userId === "string" && SNOWFLAKE.test(userId) ? userId : null;
  }

  async function ensureSsoUser(input: {
    subject: string;
    username: string;
    displayName?: string;
  }): Promise<string> {
    const existing = await findUserIdBySubject(input.subject);
    if (existing) return existing;

    const { accountIdentity } = await loadWellKnown();
    // POST /api/v1/admin/users requires the wildcard ACL held by the service account session.
    const createRes = await request("/api/v1/admin/users", {
      method: "POST",
      auth: "session",
      body: {
        username: input.username,
        admin: false,
        ...(accountIdentity === "email" ? { email: `${input.username}@orgmap.internal` } : {}),
      },
    });
    if (!createRes.ok) {
      // Re-check in case of concurrent provisioning race
      const raced = await findUserIdBySubject(input.subject).catch(() => null);
      if (raced) return raced;
      const detail = await createRes.text().catch(() => "");
      throw new Error(`FLUXER_CREATE_USER_FAILED:${createRes.status}:${detail.slice(0, 200)}`);
    }
    const created = (await createRes.json()) as { user?: { id?: unknown } };
    const userId = assertSnowflake(created?.user?.id, "USER_ID");

    const bindRes = await request(`/api/v1/admin/users/${userId}/sso-identities`, {
      method: "PUT",
      auth: "admin",
      body: { subject: input.subject },
    });
    if (!bindRes.ok) {
      const detail = await bindRes.text().catch(() => "");
      throw new Error(`FLUXER_BIND_SSO_FAILED:${bindRes.status}:${detail.slice(0, 200)}`);
    }
    if (accountIdentity === "email") {
      await request(`/api/v1/admin/users/${userId}/email-verification`, {
        method: "PUT",
        auth: "admin",
        body: {},
      }).catch(() => {});
    }
    return userId;
  }

  async function forceAddMember(guildId: string, fluxerUserId: string): Promise<void> {
    assertSnowflake(guildId, "GUILD_ID");
    assertSnowflake(fluxerUserId, "USER_ID");
    const res = await request(`/api/v1/admin/guilds/${guildId}/members/${fluxerUserId}`, {
      method: "PUT",
      auth: "admin",
    });
    if (res.ok || res.status === 409) return;
    const detail = await res.text().catch(() => "");
    throw new Error(`FLUXER_ADD_MEMBER_FAILED:${res.status}:${detail.slice(0, 200)}`);
  }

  async function kickMember(guildId: string, fluxerUserId: string): Promise<void> {
    assertSnowflake(guildId, "GUILD_ID");
    assertSnowflake(fluxerUserId, "USER_ID");
    const res = await request(`/api/v1/admin/guilds/${guildId}/members/${fluxerUserId}`, {
      method: "DELETE",
      auth: "admin",
    });
    if (res.status === 204 || res.status === 200 || res.status === 404) return;
    const detail = await res.text().catch(() => "");
    throw new Error(`FLUXER_KICK_MEMBER_FAILED:${res.status}:${detail.slice(0, 200)}`);
  }

  const managerRoleByGuild = new Map<string, string>();
  const memberAccessCache = new Map<
    string,
    { displayName: string; canManageChannels: boolean; syncedAt: number }
  >();
  const MEMBER_SYNC_TTL_MS = 10 * 60 * 1000;
  const MANAGER_ROLE_NAME = "Gestão OrgMap";
  // MANAGE_CHANNELS (1<<4) | MANAGE_MESSAGES (1<<13) | MANAGE_ROLES (1<<28) | MANAGE_THREADS (1<<34)
  const MANAGER_PERMISSIONS = String((1n << 4n) | (1n << 13n) | (1n << 28n) | (1n << 34n));

  async function ensureManagerRole(guildId: string): Promise<string | null> {
    const cached = managerRoleByGuild.get(guildId);
    if (cached) return cached;
    const listRes = await request(`/api/v1/guilds/${guildId}/roles`, { auth: "session" }).catch(() => null);
    if (listRes?.ok) {
      const roles = (await listRes.json().catch(() => [])) as Array<{ id?: unknown; name?: unknown }>;
      const found = Array.isArray(roles)
        ? roles.find((r) => r.name === MANAGER_ROLE_NAME && typeof r.id === "string" && SNOWFLAKE.test(r.id))
        : undefined;
      if (found && typeof found.id === "string") {
        managerRoleByGuild.set(guildId, found.id);
        return found.id;
      }
    }
    const createRes = await request(`/api/v1/guilds/${guildId}/roles`, {
      method: "POST",
      auth: "session",
      body: { name: MANAGER_ROLE_NAME, permissions: MANAGER_PERMISSIONS, hoist: false, mentionable: false },
    }).catch(() => null);
    if (!createRes?.ok) return null;
    const created = (await createRes.json().catch(() => ({}))) as { id?: unknown };
    if (typeof created.id === "string" && SNOWFLAKE.test(created.id)) {
      managerRoleByGuild.set(guildId, created.id);
      return created.id;
    }
    return null;
  }

  async function syncMemberAccess(input: {
    guildId: string;
    fluxerUserId: string;
    displayName: string;
    canManageChannels: boolean;
  }): Promise<void> {
    assertSnowflake(input.guildId, "GUILD_ID");
    assertSnowflake(input.fluxerUserId, "USER_ID");
    const nick = input.displayName.trim().slice(0, 32);
    const cacheKey = `${input.guildId}:${input.fluxerUserId}`;
    const prev = memberAccessCache.get(cacheKey);
    const now = Date.now();
    if (
      prev &&
      prev.displayName === nick &&
      prev.canManageChannels === input.canManageChannels &&
      now - prev.syncedAt < MEMBER_SYNC_TTL_MS
    ) {
      return;
    }
    const roleId = await ensureManagerRole(input.guildId);
    await Promise.all([
      nick
        ? request(`/api/v1/guilds/${input.guildId}/members/${input.fluxerUserId}`, {
            method: "PATCH",
            auth: "session",
            body: { nick },
          }).catch(() => {})
        : Promise.resolve(),
      roleId
        ? request(`/api/v1/guilds/${input.guildId}/members/${input.fluxerUserId}/roles/${roleId}`, {
            method: input.canManageChannels ? "PUT" : "DELETE",
            auth: "session",
          }).catch(() => {})
        : Promise.resolve(),
    ]);
    memberAccessCache.set(cacheKey, {
      displayName: nick,
      canManageChannels: input.canManageChannels,
      syncedAt: now,
    });
  }

  function parseGuildChannel(raw: unknown, fallbackGuildId?: string): FluxerGuildChannel {
    const ch = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const id = assertSnowflake(ch.id, "CHANNEL_ID");
    const guildId = typeof ch.guild_id === "string" && SNOWFLAKE.test(ch.guild_id)
      ? ch.guild_id
      : assertSnowflake(fallbackGuildId, "GUILD_ID");
    const name = typeof ch.name === "string" ? ch.name : "";
    const type = typeof ch.type === "number" ? ch.type : 0;
    const parentId = typeof ch.parent_id === "string" && SNOWFLAKE.test(ch.parent_id) ? ch.parent_id : null;
    const url = typeof ch.url === "string" ? ch.url : null;
    const rawOverwrites = Array.isArray(ch.permission_overwrites) ? ch.permission_overwrites : undefined;
    const permissionOverwrites = rawOverwrites?.map((entry) => {
      const o = (entry && typeof entry === "object" ? entry : {}) as Record<string, unknown>;
      return {
        id: String(o.id ?? ""),
        type: (o.type === 1 ? 1 : 0) as 0 | 1,
        allow: String(o.allow ?? "0"),
        deny: String(o.deny ?? "0"),
      };
    });
    return {
      id,
      guildId,
      name,
      type,
      parentId,
      ...(url !== null ? { url } : {}),
      ...(permissionOverwrites ? { permissionOverwrites } : {}),
    };
  }

  async function listGuildChannels(guildId: string): Promise<FluxerGuildChannel[]> {
    assertSnowflake(guildId, "GUILD_ID");
    const res = await request(`/api/v1/guilds/${guildId}/channels`, { auth: "session" });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new Error(`FLUXER_LIST_CHANNELS_FAILED:${res.status}:${detail.slice(0, 200)}`);
    }
    const items = (await res.json()) as unknown;
    if (!Array.isArray(items)) return [];
    return items
      .filter((item) => item && typeof item === "object" && typeof (item as { id?: unknown }).id === "string" && SNOWFLAKE.test(String((item as { id?: unknown }).id)))
      .map((item) => parseGuildChannel(item, guildId));
  }

  async function createChannel(
    guildId: string,
    input: {
      name: string;
      type: number;
      parentId?: string | null;
      url?: string;
      permissionOverwrites?: FluxerChannelOverwrite[];
    },
  ): Promise<FluxerGuildChannel> {
    assertSnowflake(guildId, "GUILD_ID");
    if (input.parentId) assertSnowflake(input.parentId, "PARENT_ID");
    if (input.permissionOverwrites) {
      for (const ow of input.permissionOverwrites) {
        assertSnowflake(ow.id, "OVERWRITE_ID");
      }
    }
    const payload: Record<string, unknown> = {
      name: input.name.trim().slice(0, 100),
      type: input.type,
    };
    if (input.parentId !== undefined) payload.parent_id = input.parentId;
    if (input.url !== undefined) payload.url = input.url;
    if (input.permissionOverwrites !== undefined) {
      payload.permission_overwrites = input.permissionOverwrites.map(({ id, type, allow, deny }) => ({
        id,
        type,
        allow,
        deny,
      }));
    }
    const res = await request(`/api/v1/guilds/${guildId}/channels`, {
      method: "POST",
      auth: "session",
      body: payload,
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new Error(`FLUXER_CREATE_CHANNEL_FAILED:${res.status}:${detail.slice(0, 200)}`);
    }
    return parseGuildChannel(await res.json(), guildId);
  }

  async function updateChannel(
    channelId: string,
    input: {
      name?: string;
      parentId?: string | null;
      permissionOverwrites?: FluxerChannelOverwrite[];
    },
  ): Promise<FluxerGuildChannel> {
    assertSnowflake(channelId, "CHANNEL_ID");
    if (input.parentId) assertSnowflake(input.parentId, "PARENT_ID");
    if (input.permissionOverwrites) {
      for (const ow of input.permissionOverwrites) {
        assertSnowflake(ow.id, "OVERWRITE_ID");
      }
    }
    const payload: Record<string, unknown> = {};
    if (input.name !== undefined) payload.name = input.name.trim().slice(0, 100);
    if (input.parentId !== undefined) payload.parent_id = input.parentId;
    if (input.permissionOverwrites !== undefined) {
      payload.permission_overwrites = input.permissionOverwrites.map(({ id, type, allow, deny }) => ({
        id,
        type,
        allow,
        deny,
      }));
    }
    const res = await request(`/api/v1/channels/${channelId}`, {
      method: "PATCH",
      auth: "session",
      body: payload,
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new Error(`FLUXER_UPDATE_CHANNEL_FAILED:${res.status}:${detail.slice(0, 200)}`);
    }
    return parseGuildChannel(await res.json());
  }

  async function deleteChannel(channelId: string): Promise<void> {
    assertSnowflake(channelId, "CHANNEL_ID");
    const res = await request(`/api/v1/channels/${channelId}`, {
      method: "DELETE",
      auth: "session",
    });
    if (res.status === 200 || res.status === 204 || res.status === 404) return;
    const detail = await res.text().catch(() => "");
    throw new Error(`FLUXER_DELETE_CHANNEL_FAILED:${res.status}:${detail.slice(0, 200)}`);
  }

  async function canPostInChannel(guildId: string, channelId: string, userId: string): Promise<boolean> {
    assertSnowflake(guildId, "GUILD_ID");
    assertSnowflake(channelId, "CHANNEL_ID");
    assertSnowflake(userId, "USER_ID");
    const guildPath = `/api/v1/guilds/${guildId}`;
    const [guild, member, roles, channel] = await Promise.all([
      guildPath, guildPath + "/members/" + userId, guildPath + "/roles", "/api/v1/channels/" + channelId,
    ].map(path => request(path, { auth: "session", timeoutMs: 3500 })));
    if ([guild, member, roles, channel].some(response => !response.ok)) return false;
    const [community, membership, allRoles, nativeChannel] = await Promise.all([
      guild.json(), member.json(), roles.json(), channel.json(),
    ]);
    if (community.id !== guildId || membership.user?.id !== userId ||
        nativeChannel.id !== channelId || nativeChannel.guild_id !== guildId ||
        (nativeChannel.type !== 0 && nativeChannel.type !== 5) ||
        !Array.isArray(nativeChannel.permission_overwrites) ||
        (membership.communication_disabled_until != null &&
         !(Date.parse(membership.communication_disabled_until) <= Date.now()))) return false;
    if (community.owner_id === userId) return true;
    if (!Array.isArray(membership.roles) || !Array.isArray(allRoles)) return false;
    const bits = (value: unknown) => {
      if (typeof value !== "string" || !/^\d{1,25}$/.test(value)) throw Error("FLUXER_INVALID_PERMISSIONS");
      return BigInt(value);
    };
    const roleIds = new Set<string>(membership.roles);
    const everyone = allRoles.find(role => role.id === guildId);
    if (!everyone) return false;
    let permissions = bits(everyone.permissions);
    for (const role of allRoles) {
      if (roleIds.has(role.id)) permissions |= bits(role.permissions);
    }
    if (permissions & (1n << 3n)) return true; // Administrator
    const overwrites = nativeChannel.permission_overwrites as FluxerChannelOverwrite[];
    const apply = (matching: FluxerChannelOverwrite[]) => {
      let allowed = 0n, denied = 0n;
      for (const { allow, deny } of matching) {
        allowed |= bits(allow);
        denied |= bits(deny);
      }
      permissions = (permissions & ~denied) | allowed;
    };
    apply(overwrites.filter(o => o.type === 0 && o.id === guildId));
    apply(overwrites.filter(o => o.type === 0 && o.id !== guildId && roleIds.has(o.id)));
    apply(overwrites.filter(o => o.type === 1 && o.id === userId));
    const post = (1n << 10n) | (1n << 11n); // View Channel and Send Messages
    return (permissions & post) === post;
  }

  async function findServiceChannelWebhook(channelId: string, name: string): Promise<FluxerCreatedWebhook | null> {
    assertSnowflake(channelId, "CHANNEL_ID");
    const response = await request(`/api/v1/channels/${channelId}/webhooks`, { auth: "session" });
    if (!response.ok) throw Error(`FLUXER_LIST_WEBHOOKS_FAILED:${response.status}`);
    const data = await response.json();
    if (!Array.isArray(data)) throw Error("FLUXER_INVALID_WEBHOOK_LIST");
    const { serviceUserId } = await getCredentials();
    const existing = data.find(hook => hook.type === 1 && hook.name === name && hook.user?.id === serviceUserId);
    return existing ? readChannelWebhook(existing, name) : null;
  }

  function readChannelWebhook(data: Record<string, unknown>, name: string): FluxerCreatedWebhook {
    const token = data.token;
    if (typeof token !== "string" || !/^[A-Za-z0-9_.-]{16,256}$/.test(token)) {
      throw Error("FLUXER_INVALID_WEBHOOK_TOKEN");
    }
    return {
      id: assertSnowflake(data.id, "WEBHOOK_ID"),
      token,
      channelId: assertSnowflake(data.channel_id, "CHANNEL_ID"),
      guildId: assertSnowflake(data.guild_id, "GUILD_ID"),
      name: typeof data.name === "string" && data.name.trim() ? data.name : name,
    };
  }

  async function createChannelWebhook(channelId: string, name: string): Promise<FluxerCreatedWebhook> {
    assertSnowflake(channelId, "CHANNEL_ID");
    const label = name.trim().slice(0, 80) || "OrgMap Bot";
    const res = await request(`/api/v1/channels/${channelId}/webhooks`, {
      method: "POST",
      auth: "session",
      body: { name: label },
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new Error(`FLUXER_CREATE_WEBHOOK_FAILED:${res.status}:${detail.slice(0, 200)}`);
    }
    return readChannelWebhook(await res.json(), label);
  }

  async function deleteWebhook(webhookId: string): Promise<void> {
    assertSnowflake(webhookId, "WEBHOOK_ID");
    const res = await request(`/api/v1/webhooks/${webhookId}`, {
      method: "DELETE",
      auth: "session",
    });
    if (res.status === 200 || res.status === 204 || res.status === 404) return;
    const detail = await res.text().catch(() => "");
    throw new Error(`FLUXER_DELETE_WEBHOOK_FAILED:${res.status}:${detail.slice(0, 200)}`);
  }

  async function executeWebhook(
    webhookId: string,
    webhookToken: string,
    input: { content: string; username?: string },
  ): Promise<FluxerWebhookMessageResult> {
    assertSnowflake(webhookId, "WEBHOOK_ID");
    if (!/^[A-Za-z0-9_.-]{16,256}$/.test(webhookToken)) {
      throw new Error("FLUXER_INVALID_WEBHOOK_TOKEN");
    }
    const content = input.content.trim();
    if (!content || content.length > 2000) {
      throw new Error("FLUXER_INVALID_WEBHOOK_CONTENT");
    }
    const username = input.username?.trim().slice(0, 80);
    const res = await request(`/api/v1/webhooks/${webhookId}/${webhookToken}?wait=true`, {
      method: "POST",
      auth: "none",
      body: {
        content,
        ...(username ? { username } : {}),
        allowed_mentions: { parse: [] },
      },
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new Error(`FLUXER_EXECUTE_WEBHOOK_FAILED:${res.status}:${detail.slice(0, 200)}`);
    }
    const result = (await res.json()) as {
      id?: unknown;
      channel_id?: unknown;
      webhook_id?: unknown;
      author?: { bot?: unknown };
    };
    const id = assertSnowflake(result.id, "MESSAGE_ID");
    const channelId = assertSnowflake(result.channel_id, "CHANNEL_ID");
    if (result.webhook_id !== webhookId) {
      throw new Error("FLUXER_WEBHOOK_RECEIPT_MISMATCH");
    }
    return {
      id,
      channelId,
      webhookId,
      authorBot: result.author?.bot === true,
    };
  }

  return {
    publicOrigin,
    apiOrigin,
    getCredentials,
    getProviderId,
    createGuild,
    deleteGuild,
    findUserIdBySubject,
    ensureSsoUser,
    forceAddMember,
    kickMember,
    syncMemberAccess,
    listGuildChannels,
    createChannel,
    updateChannel,
    deleteChannel,
    canPostInChannel,
    findServiceChannelWebhook,
    createChannelWebhook,
    deleteWebhook,
    executeWebhook,
  };
}
