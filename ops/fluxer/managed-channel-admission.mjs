// SPDX-License-Identifier: AGPL-3.0-or-later

const snowflake = /^[1-9][0-9]{0,19}$/;

const visible = "1024";
const managedFields = new Set(["type", "name", "parent_id", "permission_overwrites", "nsfw"]);

export function managedChannelOverwrites(guildId, draft) {
  if (
    draft.type !== 0 || (draft.nsfw !== undefined && draft.nsfw !== false) ||
    Object.entries(draft).some(([field, value]) => value != null && !managedFields.has(field)) ||
    !Array.isArray(draft.permission_overwrites) ||
    draft.permission_overwrites.length < 2 || draft.permission_overwrites.length > 100
  ) return;
  const entries = [];
  const ids = new Set();
  let excludesEveryone = false;
  for (const entry of draft.permission_overwrites) {
    if (!entry || typeof entry !== "object") return;
    const { id, type } = entry;
    const target = String(id);
    if (!snowflake.test(target) || ids.has(target)) return;
    ids.add(target);
    const allow = String(entry.allow ?? "0");
    const deny = String(entry.deny ?? "0");
    if (target === String(guildId)) {
      if (type !== 0 || allow !== "0" || deny !== visible) return;
      excludesEveryone = true;
    } else if (type !== 1 || allow !== visible || deny !== "0") {
      return;
    }
    entries.push({ id, type, allow_: BigInt(allow), deny_: BigInt(deny) });
  }
  return excludesEveryone ? entries : undefined;
}

export function channelAdmission({ guild, endpoint, token }, fetcher = fetch) {
  if (!snowflake.test(guild ?? "") || !/^[a-f0-9]{64}$/i.test(token ?? ""))
    throw Error("ORGMAP_FLUXER_CHANNEL_POLICY_CONFIG");
  const url = typeof endpoint === "string" && URL.parse(endpoint);
  if (!url) throw Error("ORGMAP_FLUXER_CHANNEL_POLICY_CONFIG");
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (
    (url.protocol !== "https:" && !(url.protocol === "http:" && local)) ||
    url.username || url.password || url.search || url.hash ||
    url.pathname !== "/internal/fluxer/channel-admission"
  )
    throw Error("ORGMAP_FLUXER_CHANNEL_POLICY_CONFIG");

  const manages = (guildId) => String(guildId) === guild;
  async function admit(draft) {
    if (!manages(draft.guildId)) return true;
    try {
      const response = await fetcher(url, {
        method: "POST",
        headers: {
          authorization: "Bearer " + token,
          "content-type": "application/json",
        },
        body: JSON.stringify(draft, (_key, value) =>
          typeof value === "bigint" ? String(value) : value,
        ),
        redirect: "error",
        signal: AbortSignal.timeout(1500),
      });
      await response.body?.cancel();
      return response.status === 204;
    } catch {
      return false;
    }
  }
  return Object.assign(admit, { manages });
}
