import { digest } from "lib0/hash/sha256";
import type { CollectionData } from "./CollectionData";

export type CollectionCopy = {
  id: string;
  data: CollectionData;
  reuse: boolean;
};

export function remapCollectionCopies(
  copies: Map<string, CollectionCopy>,
  samePage: boolean,
  reserveId: () => string,
) {
  const unavailable = new Map<string, string>();
  for (const [source, copy] of copies) {
    // A local cut reattaches the original Y.Map, including changes made since cutting.
    if (copy.reuse) continue;
    const fields = copy.data.fields.map((field) => {
      const spec = field.spec;
      if (spec?.kind !== "relation" && spec?.kind !== "rollup") return field;
      const target = spec.collectionId;
      if (!target) return field;
      const companion = copies.get(target);
      let collectionId =
        companion?.id ?? (samePage ? target : unavailable.get(target));
      if (!collectionId) {
        // A nonempty, unresolvable target preserves both the external type and cell values.
        collectionId = reserveId();
        unavailable.set(target, collectionId);
      }
      return { ...field, spec: { ...spec, collectionId } };
    });
    copies.set(source, { ...copy, data: { ...copy.data, fields } });
  }
}

// Scope copy identity to a member and page across tabs, without serializing raw IDs.
// This marker controls remapping only. Authorization stays on the page boundary.
export function pageMarker(org: string, member: string, page: string) {
  const bytes = digest(
    new TextEncoder().encode(
      JSON.stringify(["orgmap-collection-v1", org, member, page]),
    ),
  );
  return Array.from(bytes, (n) => n.toString(16).padStart(2, "0")).join("");
}
