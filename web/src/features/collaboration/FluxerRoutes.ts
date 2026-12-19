function validAnchor(id: string | null | undefined) {
  return (
    id == null ||
    (/^[1-9]\d{15,19}$/.test(id) && BigInt(id) <= 18446744073709551615n)
  );
}

// Only paths already granted by the tenant catalog can become organization links.
export function conversationLink(routes: Record<string, string>, path: string) {
  const match =
    /^(\/channels\/[1-9]\d{15,19}\/[1-9]\d{15,19})(?:\/threads\/([1-9]\d{15,19}))?(?:\/([1-9]\d{15,19}))?$/.exec(
      path,
    );
  if (!match || !validAnchor(match[2]) || !validAnchor(match[3])) return;
  const entries = Object.entries(routes).filter(
    ([, value]) => value === match[1],
  );
  if (entries.length !== 1) return;
  const params = new URLSearchParams();
  if (match[2]) params.set("fluxerThread", match[2]);
  if (match[3]) params.set("fluxerMessage", match[3]);
  return (
    "/channels/" +
    encodeURIComponent(entries[0][0]) +
    (params.size ? "?" + params : "")
  );
}
export function fluxerDestination(base: string | undefined, path: string) {
  if (!base) return;
  const query = new URLSearchParams(path.split("?")[1]);
  const thread = query.get("fluxerThread"),
    message = query.get("fluxerMessage");
  if (
    query.getAll("fluxerThread").length > 1 ||
    query.getAll("fluxerMessage").length > 1 ||
    !validAnchor(thread) ||
    !validAnchor(message)
  )
    return base;
  return (
    base + (thread ? "/threads/" + thread : "") + (message ? "/" + message : "")
  );
}

// Never substitute a different message or a room with the same OrgMap ID
// for an unavailable anchor.
export function fluxerAnchor(path: string, routes?: Record<string, string>) {
  const relative = path.split("#", 1)[0];
  if (!relative.includes("?")) return;
  const query = new URLSearchParams(relative.slice(relative.indexOf("?") + 1));
  if (!query.has("fluxerThread") && !query.has("fluxerMessage")) return;
  const room = /^\/channels\/([^/?]+)\?/.exec(relative)?.[1];
  if (!room || !routes || !Object.hasOwn(routes, room)) return null;
  const base = routes[room];
  const dest = fluxerDestination(base, relative);
  if (!dest || dest === base || !conversationLink(routes, dest)) return null;
  return dest;
}

// Fluxer can show a topic beside its parent without changing the browser path.
// A message anchor belongs to that topic only when the path says so explicitly.
export function visibleConversationLink(
  routes: Record<string, string>,
  path: string,
  threadId?: unknown,
  parentPath?: unknown,
) {
  if (parentPath != null) {
    if (typeof parentPath !== "string" || typeof threadId !== "string") return;
    const parent = /^\/channels\/([1-9]\d{15,19})\/([1-9]\d{15,19})$/.exec(
      parentPath,
    );
    if (!parent || parent[2] === threadId || !validAnchor(threadId)) return;
    const child = "/channels/" + parent[1] + "/" + threadId;
    if (path !== child && !path.startsWith(child + "/")) return;
    if (Object.values(routes).includes(child)) return;
    return conversationLink(
      routes,
      parentPath + "/threads/" + threadId + path.slice(child.length),
    );
  }
  const link = conversationLink(routes, path);
  if (!link || threadId == null) return link;
  if (typeof threadId !== "string" || !validAnchor(threadId)) return;
  const [base, query] = link.split("?");
  if (new URLSearchParams(query).get("fluxerThread") === threadId) return link;
  return base + "?fluxerThread=" + threadId;
}


// The verified viewer can pick up new routes without replacing any grant that
// was already used by the displayed session.
export function retainsFluxerRoutes(
  previous: Record<string, string>,
  next: Record<string, string>,
) {
  return Object.entries(previous).every(([id, path]) => Object.hasOwn(next, id) && next[id] === path);
}
