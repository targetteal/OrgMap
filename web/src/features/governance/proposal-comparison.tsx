import type { RichDocument } from "../../../../packages/content/index";
import { RichTextView } from "../../editor";
import type { DefinitionItem } from "../../structure-definition";
import { definitionItems } from "../../text-diff";
import { useLocalization } from "../../localization";

type Value = string | RichDocument | null | undefined;

// Keep each version intact. Reconstructing a paragraph from diff tokens loses
// formatting, links and role mentions and gives screen readers a hybrid phrase.
export function ProposalComparison({
  current,
  proposed,
  revision,
}: {
  current?: Value;
  proposed?: Value;
  revision?: number;
}) {
  const { locale } = useLocalization();
  if (JSON.stringify(current) === JSON.stringify(proposed))
    return proposed ? <RichTextView value={proposed} /> : null;
  const pt = locale.startsWith("pt");
  return (
    <div className="gov-comparison">
      {current && (
        <div className="gov-comparison-current">
          <strong>
            {revision
              ? (pt ? "Revisão " : "Revision ") + (revision - 1)
              : proposed
                ? pt
                  ? "Em vigor"
                  : "Current"
                : pt
                  ? "Remover"
                  : "Remove"}
          </strong>
          <RichTextView value={current} />
        </div>
      )}
      {proposed && (
        <div className="gov-comparison-proposed">
          <strong>
            {revision
              ? (pt ? "Revisão " : "Revision ") + revision
              : current
                ? pt
                  ? "Na proposta"
                  : "Proposed"
                : pt
                  ? "Adicionar"
                  : "Add"}
          </strong>
          <RichTextView value={proposed} />
        </div>
      )}
    </div>
  );
}

export function ProposalDefinitions({
  current,
  proposed,
  revision,
  empty,
}: {
  current?: DefinitionItem[];
  proposed?: DefinitionItem[];
  revision?: number;
  empty?: string;
}) {
  const original = definitionItems(current),
    next = definitionItems(proposed);
  const before = new Map(original.map((i) => [i.id, i]));
  const after = new Map(next.map((i) => [i.id, i]));
  const order = [...next, ...original.filter((i) => !after.has(i.id))];
  if (!order.length) return empty ? <p className="muted">{empty}</p> : null;
  return (
    <ul className="gov-comparison-list">
      {order.map(({ id }) => {
        const old = before.get(id),
          item = after.get(id);
        return (
          <li key={id}>
            <ProposalComparison
              revision={revision}
              current={old?.richText ?? old?.text}
              proposed={item?.richText ?? item?.text}
            />
          </li>
        );
      })}
    </ul>
  );
}
