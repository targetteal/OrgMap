import { sharedNumbers, incomingLinks } from "./RelationDirectory";
import { displayNumber } from "./CollectionRollup";
import {
  useState,
  createContext,
  useContext,
  useSyncExternalStore,
} from "react";
import { ArrowUpRight, ChevronRight } from "lucide-react";
import * as Y from "yjs";
import {
  collectionNode,
  collectionStore,
  readCollection,
  type CollectionData,
  type Field,
  type Row,
} from "./CollectionData";
import "./collection-relations.css";

export type ItemLink = { collectionId: string; rowId: string };
type Relations = {
  id: string;
  collections: ReadonlyMap<string, CollectionData>;
  open?: (link: ItemLink) => void;
};
export const RelationScope = createContext<Relations>({
  id: "",
  collections: new Map(),
});
export const useRelations = () => useContext(RelationScope);

export function activeCollections(doc: Y.Doc) {
  const ids = new Set<string>();
  for (const node of doc
    .getXmlFragment("default")
    .createTreeWalker(
      (n) => n instanceof Y.XmlElement && n.nodeName === collectionNode,
    )) {
    if (node instanceof Y.XmlElement) {
      const id = node.getAttribute("id");
      if (typeof id === "string") ids.add(id);
    }
  }
  return [...ids];
}

// Share one parsed snapshot per page across all collection node views.
// Detached data stays in Yjs for undo but cannot be picked or followed.
function indexPage(doc: Y.Doc) {
  const root = doc.getXmlFragment("default"),
    store = collectionStore(doc);
  const listeners = new Set<() => void>();
  let ids = activeCollections(doc);
  let cache: ReadonlyMap<string, CollectionData> | undefined;
  function changed() {
    cache = undefined;
    listeners.forEach((fn) => fn());
  }
  function structure() {
    const next = activeCollections(doc);
    if (
      next.length === ids.length &&
      next.every((value, i) => value === ids[i])
    )
      return;
    ids = next;
    changed();
  }
  function subscribe(listener: () => void) {
    if (!listeners.size) {
      ids = activeCollections(doc);
      cache = undefined;
      root.observeDeep(structure);
      store.observeDeep(changed);
    }
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
      if (!listeners.size) {
        root.unobserveDeep(structure);
        store.unobserveDeep(changed);
        cache = undefined;
      }
    };
  }
  function snapshot() {
    if (cache) return cache;
    const next = new Map<string, CollectionData>();
    for (const id of ids) {
      const data = readCollection(store.get(id));
      if (data) next.set(id, data);
    }
    return (cache = next);
  }
  return { subscribe, snapshot };
}
const indexes = new WeakMap<Y.Doc, ReturnType<typeof indexPage>>();
export function usePageCollections(doc: Y.Doc) {
  let index = indexes.get(doc);
  if (!index) {
    index = indexPage(doc);
    indexes.set(doc, index);
  }
  return useSyncExternalStore(index.subscribe, index.snapshot, index.snapshot);
}
export function relationRows(
  field: Field,
  local: Row[],
  collections?: Relations["collections"],
) {
  const spec = field.spec;
  return spec?.kind === "relation" && spec.collectionId
    ? (collections?.get(spec.collectionId)?.rows ?? [])
    : local;
}
export { incomingLinks } from "./RelationDirectory";
export function IncomingRelations({ rowId }: { rowId: string }) {
  const { collections, id, open } = useRelations();
  const links = incomingLinks(collections, { collectionId: id, rowId });
  const [choice, select] = useState({ scope: "", label: "" });
  if (!links.length) return null;
  const numbers = links.length > 1 ? sharedNumbers(collections, links) : [];
  const scope = links
    .map(({ link }) => link.collectionId + "/" + link.rowId)
    .sort()
    .join(",");
  const summary =
    choice.scope === scope
      ? numbers.find((n) => n.label === choice.label)
      : undefined;
  return (
    <details className="cr-links">
      <summary className="ci-disclosure">
        <ChevronRight size={16} aria-hidden />
        Referências a este item <span>{links.length}</span>
      </summary>
      {!!numbers.length && (
        <label className="cr-sum">
          <select
            aria-label="Somar propriedade das referências"
            value={summary?.label ?? ""}
            onChange={(event) => select({ scope, label: event.target.value })}
          >
            <option value="">Somar valores…</option>
            {numbers.map(({ label }) => (
              <option key={label} value={label}>
                {label}
              </option>
            ))}
          </select>
          {summary ? (
            <output>
              Soma de {links.length} itens visíveis{" "}
              <strong>{displayNumber(summary.total)}</strong>
            </output>
          ) : (
            <small>Propriedades numéricas em comum</small>
          )}
        </label>
      )}
      <div>
        {links.map(({ link, title, property, name }, i) => (
          <button key={i} type="button" onClick={() => open?.(link)}>
            <span>
              <strong>{name}</strong>
              <small>
                {title} · {property}
              </small>
            </span>
            {summary && <b>{displayNumber(summary.values[i])}</b>}
            <ArrowUpRight size={16} />
          </button>
        ))}
      </div>
    </details>
  );
}
