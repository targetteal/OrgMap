// Keep the account's native channel permission on every attachment URL renewal.
export async function attachmentRefreshBody(request, origin, canRead) {
  const limit = 128_000;
  if (request.method !== "POST" || typeof request.headers.authorization !== "string")
    return;
  let length = 0;
  const parts = [];
  for await (const part of request) {
    length += part.length;
    if (length > limit) return;
    parts.push(part);
  }
  const body = Buffer.concat(parts, length);
  let data;
  try { data = JSON.parse(body.toString("utf8")); } catch { return; }
  const urls = data?.attachment_urls;
  if (!Array.isArray(urls) || urls.length === 0 || urls.length > 50) return;
  const channels = new Set();
  for (const value of urls) {
    if (typeof value !== "string" || value.length > 2048) return;
    let parsed;
    try { parsed = new URL(value); } catch { return; }
    const path = /^\/media\/attachments\/([1-9][0-9]{15,19})\/[1-9][0-9]{15,19}\/[^/]+$/.exec(parsed.pathname);
    if (parsed.origin !== origin || parsed.username || parsed.password || parsed.hash || !path) return;
    channels.add(path[1]);
  }
  try {
    for (const channel of channels)
      if (await canRead(channel, request.headers.authorization) !== true) return;
  } catch { return; }
  return body;
}
