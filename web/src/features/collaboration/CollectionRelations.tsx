import { AutomationOrigin } from "./ButtonAutomations";
import { RecordContext } from "./RecordContext";
import { service } from "./model";
import { parseRelationAddress } from "../../../../packages/contracts/collection-property";
import { useLibraryPopover } from "./LibraryPopover";
import { Pick } from "./ViewControls";
import { Check, Link2, Plus, Search } from "lucide-react";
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
  const { collections, id } = useRelations();
  const record = useContext(RecordContext);
  const room =
    useContext(AutomationOrigin) ??
    (record && !record.path ? record.roomId : "");
  return (
    <>
      {room &&
        record &&
        [...collections].flatMap(([key, data]) =>
          data.fields.flatMap((field) => {
            const spec = field.spec;
            if (
              spec?.kind !== "relation" ||
              !field.presentation?.reciprocal ||
              (spec.collectionId ?? key) !== id
            )
              return [];
            const addr = parseRelationAddress(key);
            return [
              <ReverseField
                key={[room, key, field.id, rowId].join("/")}
                room={room}
                source={addr?.roomId ?? room}
                collection={addr?.collectionId ?? key}
                sourceKey={key}
                field={field}
                rowId={rowId}
                data={data}
              />,
            ];
          }),
        )}
      <References rowId={rowId} />
    </>
  );
}

function ReverseField({
  room,
  source,
  collection,
  sourceKey,
  field,
  rowId,
  data,
}: {
  room: string;
  source: string;
  collection: string;
  sourceKey: string;
  field: Field;
  rowId: string;
  data: CollectionData;
}) {
  const { id, open } = useRelations();
  const record = useContext(RecordContext)!;
  const picker = useLibraryPopover("start");
  const [term, search] = useState("");
  const [error, fail] = useState("");
  const [busy, wait] = useState(false);
  const [updates, update] = useState<
    Record<string, { before: string; after: string; row: Row }>
  >({});
  const links = (r: Row) => {
    const u = updates[r.id],
      v = r.cells[field.id] ?? "";
    return u && u.row === r && u.before === v ? u.after : v;
  };
  const has = (r: Row) => links(r).split(",").includes(rowId);
  const rows = data.rows.filter(
    (r) => !(sourceKey === id && rowId === r.id) && !r.protectedRoomId,
  );
  const name = field.presentation!.reciprocal!;
  const matches = rows.filter((r) =>
    (r.name || "Sem título").toLowerCase().includes(term.trim().toLowerCase()),
  );
  async function toggle(r: Row) {
    if (busy) return;
    wait(true);
    fail("");
    const expected = links(r);
    try {
      const { value } = await service(record.context).post<{ value: string }>(
        "/rooms/" +
          source +
          "/records/" +
          collection +
          "." +
          r.id +
          "/reverse-link",
        {
          field: field.id,
          roomId: room,
          path: id + "." + rowId,
          expected,
          add: !has(r),
        },
        crypto.randomUUID(),
      );
      update((u) => ({
        ...u,
        [r.id]: { row: r, before: r.cells[field.id] ?? "", after: value },
      }));
    } catch {
      fail(
        "Não foi possível alterar o vínculo. Confira o acesso e os valores atuais.",
      );
    } finally {
      wait(false);
    }
  }
  return (
    <div className="cr-reverse">
      <span>
        <Link2 size={15} />
        {name}
      </span>
      {rows.filter(has).map((r) => (
        <button
          type="button"
          key={r.id}
          onClick={() => open?.({ collectionId: sourceKey, rowId: r.id })}
        >
          {r.name || "Sem título"} <ArrowUpRight size={13} />
        </button>
      ))}
      {!record.locked && (
        <button
          ref={picker.trigger}
          type="button"
          aria-label={"Editar vínculos de " + name}
          aria-expanded={picker.open}
          aria-haspopup="dialog"
          onClick={() => {
            search("");
            picker.toggle("input");
          }}
        >
          <Plus size={14} /> Vincular
        </button>
      )}
      <div
        className="library-popover db-related"
        ref={picker.panel}
        id={picker.id}
        popover="auto"
        onToggle={picker.sync}
        onKeyDown={picker.navigate}
        role="dialog"
        aria-label={name}
      >
        <div className="library-popover-heading">
          {data.title} · {field.label}
        </div>
        <div className="db-search">
          <Search size={15} aria-hidden />
          <input
            aria-label="Buscar item relacionado"
            placeholder="Buscar item…"
            value={term}
            onChange={(e) => search(e.target.value)}
          />
        </div>
        {matches.map((r) => (
          <button
            type="button"
            key={r.id}
            data-popover-option=""
            className="library-popover-option"
            disabled={
              busy ||
              (!has(r) &&
                !!links(r) &&
                field.spec?.kind === "relation" &&
                !field.spec.multiple)
            }
            aria-pressed={has(r)}
            onClick={() => void toggle(r)}
          >
            <span>{r.name || "Sem título"}</span>
            {has(r) && <Check size={15} />}
          </button>
        ))}
        {!matches.length && <p>Nenhum item encontrado.</p>}
        {error && <p role="alert">{error}</p>}
      </div>
    </div>
  );
}
function References({ rowId }: { rowId: string }) {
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
        <div className="cr-sum">
          <Pick
            label="Somar propriedade das referências"
            value={summary?.label ?? ""}
            items={[
              { id: "", label: "Somar valores…" },
              ...numbers.map(({ label }) => ({ id: label, label })),
            ]}
            onPick={(label) => select({ scope, label })}
          />
          {summary ? (
            <output>
              Soma de {links.length} itens visíveis{" "}
              <strong>{displayNumber(summary.total)}</strong>
            </output>
          ) : (
            <small>Propriedades numéricas em comum</small>
          )}
        </div>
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
