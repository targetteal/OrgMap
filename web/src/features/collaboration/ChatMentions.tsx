import { createContext, useContext } from "react";
import { Bot, Circle, ShieldCheck, UserRound } from "lucide-react";

export type ChatMentionKind = "member" | "role" | "circle" | "restriction";
export type ChatMentionItem = {
  kind: ChatMentionKind | "agent";
  id: string;
  title: string;
  path?: string;
  description?: string;
};
export const ChatMentionContext = createContext<{
  items: ChatMentionItem[];
  navigate?: (path: string) => void;
}>({ items: [] });
export const mentionLabels = {
  member: "Pessoa",
  role: "Papel",
  circle: "Círculo",
  restriction: "Política / restrição",
  agent: "Agente local",
};
export const mentionIcons = {
  member: UserRound,
  role: Circle,
  circle: Circle,
  restriction: ShieldCheck,
  agent: Bot,
};
export function mentionDisplay(
  item: ChatMentionItem,
  items: ChatMentionItem[],
) {
  const same = items.filter(
    (other) => other.kind !== "agent" && other.title === item.title,
  );
  if (same.length < 2) return "@" + item.title;
  const peers = same
    .filter((other) => other.kind === item.kind)
    .sort((a, b) => a.id.localeCompare(b.id));
  return (
    "@" +
    item.title +
    " (" +
    mentionLabels[item.kind] +
    (peers.length > 1
      ? " " + (peers.findIndex((other) => other.id === item.id) + 1)
      : "") +
    ")"
  );
}

const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
export function mentionToken(item: ChatMentionItem) {
  return item.kind !== "agent" && uuid.test(item.id)
    ? "@[" + item.kind + ":" + item.id + "]"
    : "@" + item.id;
}
export function resolveChatMention(token: string, items: ChatMentionItem[]) {
  const match = token.match(
    /^@\[(member|role|circle|restriction):([a-f\d-]{36})\]$/i,
  );
  return match && uuid.test(match[2])
    ? items.find(
        (item) =>
          item.kind === match[1].toLowerCase() &&
          item.id.toLowerCase() === match[2].toLowerCase(),
      )
    : undefined;
}
export function ChatMention({ token }: { token: string }) {
  const { items, navigate } = useContext(ChatMentionContext);
  const item = resolveChatMention(token, items);
  if (!item || !item.path || !navigate)
    return <span className="co-mention-unavailable">Menção indisponível</span>;
  const Icon = mentionIcons[item.kind];
  return (
    <button
      type="button"
      className="co-message-mention"
      title={mentionLabels[item.kind] + ": " + item.title}
      onClick={() => navigate(item.path!)}
    >
      <Icon size={13} aria-hidden="true" />
      {mentionDisplay(item, items).slice(1)}
    </button>
  );
}
const normalize = (value: string) =>
  value.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("pt-BR");
export function chatMentionQuery(value: string, caret: number) {
  const before = value.slice(0, caret);
  // Commands and references are literal inside code; emails never open the picker.
  if ((before.match(/^```/gm)?.length ?? 0) % 2) return undefined;
  const line = before.slice(before.lastIndexOf("\n") + 1);
  if ((line.match(/`/g)?.length ?? 0) % 2) return undefined;
  const match = before.match(/(?:^|\s)@([\p{L}\p{N}_-]*)$/u);
  return match
    ? { query: match[1], start: caret - match[1].length - 1, end: caret }
    : undefined;
}
export function chatMentionOptions(
  items: ChatMentionItem[],
  query: string,
  start: number,
) {
  const key = normalize(query);
  const aliases: Record<string, string> = {
    member: "pessoa pessoas membro membros",
    role: "papel papeis",
    circle: "circulo circulos",
    restriction: "politica politicas restricao restricoes acordo",
    agent: "agente agentes",
  };
  return items
    .filter(
      (item) =>
        (item.kind !== "agent" || start === 0) &&
        normalize(
          item.title + " " + item.id + " " + aliases[item.kind],
        ).includes(key),
    )
    .slice(0, 12);
}
export function insertChatMention(
  value: string,
  range: { start: number; end: number },
  item: ChatMentionItem,
) {
  const insert = mentionToken(item) + " ";
  return {
    value: value.slice(0, range.start) + insert + value.slice(range.end),
    caret: range.start + insert.length,
  };
}
