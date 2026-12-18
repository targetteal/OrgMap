import { normalize } from "./searchText";
// Keep the original accents and graphemes when the query is unaccented.
export function matchSnippet(title: string, query: string, full = false) {
  const plain = title
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase("pt-BR");
  const term = normalize(query)
    .split(/\s+/)
    .filter((t) => t && plain.includes(t))
    .sort(
      (a, b) => plain.indexOf(a) - plain.indexOf(b) || b.length - a.length,
    )[0];
  if (!term) return;
  const offset = plain.indexOf(term);
  const parts = title.match(/\P{M}\p{M}*/gu) ?? [];
  let start = 0;
  let end = 0;
  let units = 0;
  for (const part of parts) {
    if (units >= offset + term.length) break;
    if (units < offset) start++;
    end++;
    units += part
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .toLocaleLowerCase("pt-BR").length;
  }
  let from = !full && start > 32 ? start - 21 : 0;
  if (from > 0) {
    const gap = parts.slice(from, start).findIndex((char) => /\s/u.test(char));
    if (gap >= 0 && gap < 13) from += gap + 1;
  }
  return {
    before: (from ? "… " : "") + parts.slice(from, start).join(""),
    match: parts.slice(start, end).join(""),
    after: parts.slice(end).join(""),
  };
}
export function Match({
  title,
  query,
  full,
}: {
  title: string;
  query: string;
  full?: boolean;
}) {
  const pending = new Set(normalize(query).split(/\s+/).filter(Boolean));
  const pieces = [];
  let rest = title;
  // Highlight the first occurrence of each term and trim only before the first one.
  while (pending.size && rest) {
    const fragment = matchSnippet(
      rest,
      [...pending].join(" "),
      full || pieces.length > 0,
    );
    if (!fragment || !fragment.match) break;
    pieces.push(
      fragment.before,
      <mark key={pieces.length}>{fragment.match}</mark>,
    );
    if (!pending.delete(normalize(fragment.match))) {
      rest = fragment.after;
      break;
    }
    rest = fragment.after;
  }
  return (
    <>
      {pieces}
      {rest}
    </>
  );
}
