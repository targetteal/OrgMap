import {
  createContext,
  useMemo,
  useState,
  useContext,
  type ReactNode,
} from "react";
import { Bot } from "lucide-react";
import type { Member } from "../../api";
const ConversationPhotos = createContext<ReadonlyMap<string, string>>(
  new Map(),
);
export function ConversationDirectory({
  organizationId,
  members,
  children,
}: {
  organizationId: string;
  members: Member[];
  children: ReactNode;
}) {
  const photos = useMemo(
    () =>
      new Map(
        members
          .filter((m) => m.status === "ACTIVE")
          .map((m) => [
            m.id,
            "/api/v1/organizations/" +
              encodeURIComponent(organizationId) +
              "/members/" +
              encodeURIComponent(m.id) +
              "/avatar",
          ]),
      ),
    [organizationId, members],
  );
  return (
    <ConversationPhotos.Provider value={photos}>
      {children}
    </ConversationPhotos.Provider>
  );
}
const identityTone = (id: string) =>
  [...id].reduce((sum, ch) => (sum * 31 + ch.charCodeAt(0)) >>> 0, 0) % 6;
export function Avatar({
  id,
  name,
  bot,
  small = false,
}: {
  id: string;
  name: string;
  bot?: string | null;
  small?: boolean;
}) {
  const directory = useContext(ConversationPhotos);
  const src = bot ? undefined : directory.get(id);
  const [failed, fail] = useState<string>();
  return (
    <span
      className={
        "co-avatar co-person-avatar co-tone-" +
        identityTone(bot ?? id) +
        (small ? " co-avatar-mini" : "") +
        (bot ? " co-avatar-bot" : "")
      }
      title={name}
      aria-hidden="true"
    >
      {src && src !== failed ? (
        <img
          key={src}
          loading="lazy"
          decoding="async"
          src={src}
          alt=""
          onError={() => fail(src)}
        />
      ) : bot ? (
        <>
          <Bot size={small ? 13 : 21} />
          <span className="co-bot-initial">{name[0]}</span>
        </>
      ) : (
        name
          .trim()
          .split(/\s+/)
          .slice(0, 2)
          .map((part) => part[0])
          .join("")
      )}
    </span>
  );
}
