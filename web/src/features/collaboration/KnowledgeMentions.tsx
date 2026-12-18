import { Node } from "@tiptap/core";
import {
  NodeViewWrapper,
  ReactNodeViewRenderer,
  type NodeViewProps,
} from "@tiptap/react";
import { Circle, FileText, ShieldCheck } from "lucide-react";
import { createContext, useContext, useEffect, useMemo, useState } from "react";
import type { FeatureContext } from "../../feature-contract";
import { entityPath } from "../../model";

export const mentionNode = "orgMention";
const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
export const mentionKinds = {
  role: { label: "Papel", Icon: Circle, aliases: ["papel", "papeis", "role"] },
  circle: { label: "Círculo", Icon: Circle, aliases: ["circulo", "circulos"] },
  restriction: {
    label: "Restrição",
    Icon: ShieldCheck,
    aliases: [
      "restricao",
      "restricoes",
      "politica",
      "politicas",
      "acordo",
      "acordos",
    ],
  },
};
export type MentionKind = keyof typeof mentionKinds;
export type Mention = {
  kind: MentionKind;
  id: string;
  title: string;
  path: string;
};

export const KnowledgeMentionContext = createContext<{
  mentions: Mention[];
  navigate?: FeatureContext["navigate"];
}>({ mentions: [] });

function isKind(value: unknown): value is MentionKind {
  return value === "role" || value === "circle" || value === "restriction";
}

function MentionNodeView({ node }: NodeViewProps) {
  const { mentions, navigate } = useContext(KnowledgeMentionContext);
  const mention = mentions.find(
    (item) => item.kind === node.attrs.kind && item.id === node.attrs.id,
  );
  const { Icon, label } = mention
    ? mentionKinds[mention.kind]
    : { Icon: FileText, label: "Menção" };
  return (
    <NodeViewWrapper
      as="span"
      className="collab-page-mention"
      contentEditable={false}
    >
      {mention && navigate ? (
        <button
          type="button"
          className="collab-page-mention-link"
          title={label + ": " + mention.title}
          onClick={() => navigate(mention.path)}
        >
          <Icon size={13} aria-hidden="true" />
          {mention.title}
        </button>
      ) : (
        <span className="collab-page-mention-unavailable">
          Menção indisponível
        </span>
      )}
    </NodeViewWrapper>
  );
}

export const KnowledgeMention = Node.create({
  name: mentionNode,
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  marks: "",
  addAttributes() {
    return {
      kind: { default: null, rendered: false },
      id: { default: null, rendered: false },
    };
  },
  parseHTML() {
    return [
      {
        tag: "span[data-org-mention][data-kind][data-id]",
        getAttrs: (element) => {
          const kind = element.getAttribute("data-kind");
          const id = element.getAttribute("data-id");
          return isKind(kind) && id && uuid.test(id) ? { kind, id } : false;
        },
      },
    ];
  },
  renderHTML({ node }) {
    const { kind, id } = node.attrs;
    if (!isKind(kind) || typeof id !== "string" || !uuid.test(id))
      return ["span", "Menção indisponível"];
    return [
      "span",
      { "data-org-mention": "", "data-kind": kind, "data-id": id },
      "@" + mentionKinds[kind].label,
    ];
  },
  renderText({ node }) {
    return isKind(node.attrs.kind)
      ? "@" + mentionKinds[node.attrs.kind].label
      : "Menção indisponível";
  },
  addNodeView() {
    return ReactNodeViewRenderer(MentionNodeView);
  },
});

type Restriction = {
  id: string;
  title: string;
  archived?: boolean;
  workflow?: string;
  publishedVersion?: number | null;
};
type RestrictionList = {
  items: Restriction[];
  page?: { nextCursor: string | null };
};

export function useKnowledgeMentions(context?: FeatureContext) {
  const api = context?.api;
  const organization = context?.organizationId;
  const revision = context?.bootstrap.authorizationRevision;
  const actor = context?.bootstrap.membership.id;
  const scope = JSON.stringify([organization, actor, revision]);
  const [catalog, setCatalog] = useState<{ scope: string; items: Mention[] }>();

  useEffect(() => {
    if (!api || !organization) return;
    const request = api;
    const base =
      "/organizations/" + encodeURIComponent(organization) + "/documents";
    let controller: AbortController | undefined;
    async function fetchRestrictions() {
      controller?.abort();
      const { signal } = (controller = new AbortController());
      try {
        const items: Restriction[] = [];
        let cursor: string | null = null;
        do {
          const response: { data: RestrictionList } = await request(
            base + (cursor ? "?cursor=" + encodeURIComponent(cursor) : ""),
            { signal },
          );
          items.push(...response.data.items);
          cursor = response.data.page?.nextCursor ?? null;
        } while (cursor && !signal.aborted);
        if (signal.aborted) return;
        setCatalog({
          scope,
          items: items
            .filter(
              (item) =>
                uuid.test(item.id) &&
                !item.archived &&
                (item.workflow !== "GOVERNANCE" ||
                  item.publishedVersion != null),
            )
            .map((item) => ({
              kind: "restriction",
              id: item.id,
              title: item.title,
              path: "/structure/working-agreements/" + item.id,
            })),
        });
      } catch {
        if (!signal.aborted) setCatalog({ scope, items: [] });
      }
    }
    function refreshVisible() {
      if (!document.hidden) void fetchRestrictions();
    }
    void fetchRestrictions();
    const refresh = window.setInterval(refreshVisible, 60_000);
    return () => {
      window.clearInterval(refresh);
      controller?.abort();
    };
  }, [api, organization, scope]);

  const nodes = context?.structure.nodes;
  return useMemo(() => {
    const mentions: Mention[] = [];
    for (const node of nodes ?? []) {
      if (
        !uuid.test(node.entityId) ||
        (node.kind !== "CIRCLE" && node.kind !== "ROLE")
      )
        continue;
      mentions.push({
        kind: node.kind === "CIRCLE" ? "circle" : "role",
        id: node.entityId,
        title: node.name,
        path: entityPath(node),
      });
    }
    if (catalog?.scope === scope) mentions.push(...catalog.items);
    return mentions.sort((a, b) => a.title.localeCompare(b.title, "pt-BR"));
  }, [nodes, catalog, scope]);
}
