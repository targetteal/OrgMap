// Canonical OrgMap links only. Opening a link always requires a fresh grant.
export function channelReturn(path: string) {
  const match =
    /^\/channels\/[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}(?:\?([^#]+))?$/i.exec(
      path,
    );
  if (!match) return;
  const query = new URLSearchParams(match[1]);
  for (const [key, value] of query) {
    if (query.getAll(key).length !== 1) return;
    if (key !== "fluxerThread" && key !== "fluxerMessage") return;
    if (
      !/^[1-9]\d{15,19}$/.test(value) ||
      BigInt(value) > 18446744073709551615n
    )
      return;
  }
  return path.split("?")[0] + (query.size ? "?" + query : "");
}
