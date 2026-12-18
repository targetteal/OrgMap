export { mentionDisplay } from "./ChatMentions";
import {
  mentionDisplay,
  mentionToken,
  resolveChatMention,
  type ChatMentionItem,
} from "./ChatMentions";
export type MentionSpan = { start: number; end: number; token: string };
export type MentionText = { text: string; spans: MentionSpan[] };
export function readMentionText(
  raw: string,
  items: ChatMentionItem[],
): MentionText {
  let text = "";
  let cursor = 0;
  const spans: MentionSpan[] = [];
  for (const match of raw.matchAll(
    /@\[(?:member|role|circle|restriction):[a-fA-F0-9-]{36}\]/g,
  )) {
    text += raw.slice(cursor, match.index);
    const item = resolveChatMention(match[0], items);
    const start = text.length;
    text += item ? mentionDisplay(item, items) : "@Menção indisponível";
    spans.push({ start, end: text.length, token: match[0] });
    cursor = match.index! + match[0].length;
  }
  return { text: text + raw.slice(cursor), spans };
}
export function writeMentionText(model: MentionText) {
  let raw = "";
  let cursor = 0;
  for (const span of model.spans) {
    raw += model.text.slice(cursor, span.start) + span.token;
    cursor = span.end;
  }
  return raw + model.text.slice(cursor);
}
export function replaceMentionRange(
  model: MentionText,
  start: number,
  end: number,
  insert: string,
): MentionText {
  const delta = insert.length - (end - start);
  return {
    text: model.text.slice(0, start) + insert + model.text.slice(end),
    spans: model.spans.flatMap((span) => {
      if (span.end <= start) return [span];
      if (span.start >= end)
        return [{ ...span, start: span.start + delta, end: span.end + delta }];
      // Any edit inside a selected mention releases it as ordinary text.
      return [];
    }),
  };
}
export function editMentionText(
  model: MentionText,
  next: string,
  caret = next.length,
): MentionText {
  let start = 0;
  while (
    start < Math.min(model.text.length, next.length, caret) &&
    model.text[start] === next[start]
  )
    start++;
  let oldEnd = model.text.length,
    newEnd = next.length;
  while (
    oldEnd > start &&
    newEnd > Math.max(start, caret) &&
    model.text[oldEnd - 1] === next[newEnd - 1]
  ) {
    oldEnd--;
    newEnd--;
  }
  return replaceMentionRange(model, start, oldEnd, next.slice(start, newEnd));
}
export function selectMention(
  model: MentionText,
  start: number,
  end: number,
  item: ChatMentionItem,
  items: ChatMentionItem[],
) {
  const label =
    item.kind === "agent" ? "@" + item.id : mentionDisplay(item, items);
  const result = replaceMentionRange(model, start, end, label + " ");
  if (item.kind !== "agent")
    result.spans.push({
      start,
      end: start + label.length,
      token: mentionToken(item),
    });
  result.spans.sort((a, b) => a.start - b.start);
  return { model: result, caret: start + label.length + 1 };
}
// Insert formatting around a selection without converting enclosed references to text.
export function formatMentionText(
  model: MentionText,
  start: number,
  end: number,
  result: { value: string; start: number; end: number },
) {
  const selected = model.text.slice(start, end);
  if (selected && result.value.slice(result.start, result.end) === selected) {
    const prefixDelta = result.start - start;
    const totalDelta = result.value.length - model.text.length;
    return {
      text: result.value,
      spans: model.spans.flatMap((span) => {
        if (span.end <= start) return [span];
        if (span.start >= end)
          return [
            {
              ...span,
              start: span.start + totalDelta,
              end: span.end + totalDelta,
            },
          ];
        if (span.start >= start && span.end <= end)
          return [
            {
              ...span,
              start: span.start + prefixDelta,
              end: span.end + prefixDelta,
            },
          ];
        return [];
      }),
    };
  }
  return editMentionText(model, result.value, result.end);
}

// Only replace an existing recognized command. Preserve all other text and mentions.
export function agentPrefix(model: MentionText, ids: string[]) {
  const match = model.text.match(/^\s*@([a-z][a-z0-9_-]*)(?=\s|$) ?/i);
  const id = match?.[1].toLowerCase();
  return match &&
    id &&
    ids.includes(id) &&
    !model.spans.some((s) => s.start < match[0].length)
    ? { id, end: match[0].length }
    : undefined;
}
