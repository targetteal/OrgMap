import * as Y from "yjs";
import {
  childMap,
  collectionLimits,
  collectionNode,
  collectionStore,
  fitsCollectionText,
  parseCollection,
  readCollection,
  writeCollection,
} from "./CollectionData";
import {
  maxSnapshotBytes,
  maxUpdateBytes,
} from "../../../../packages/contracts/collaboration";

export function overflowCount(doc: Y.Doc) {
  if (!doc.share.has("collections")) return 0;
  let count = 0;
  for (const entry of collectionStore(doc).values())
    count += Math.max(
      0,
      (childMap(entry, "rows")?.size ?? 0) - collectionLimits.rows,
    );
  return count;
}

// Never edit the open document until the server has accepted the repair.
// The snapshot and the reviewed delta are coupled by expectedRevision.
export function planOverflow(local: Y.Doc, confirmed: Y.Doc) {
  const workspace = new Y.Doc();
  try {
    Y.applyUpdate(workspace, Y.encodeStateAsUpdate(confirmed));
    Y.applyUpdate(workspace, Y.encodeStateAsUpdate(local));
    const confirmedRoot = collectionStore(confirmed);
    const root = collectionStore(workspace);
    const moved: string[] = [];
    for (const [id, entry] of [...root]) {
      const records = childMap(entry, "rows");
      if (!records || records.size <= collectionLimits.rows) continue;
      const accepted = readCollection(confirmedRoot.get(id));
      if (!accepted)
        throw Error("Não foi possível identificar a base de dados confirmada.");
      // Rows in the trash are still owned by their original collection.
      const confirmedRows = childMap(confirmedRoot.get(id), "rows");
      const keep = new Set(confirmedRows?.keys());
      const extras = [...records].filter(([key]) => !keep.has(key));
      if (!extras.length || extras.length > collectionLimits.rows)
        throw Error("Não foi possível separar as linhas pendentes.");
      if (root.size >= collectionLimits.collections)
        throw Error(
          "A página já tem 12 bases de dados. Baixe o rascunho antes de liberar espaço.",
        );
      const rows = extras.map(([key, record]) => {
        if (record.has("trashed"))
          throw Error("Restaure os itens pendentes da lixeira antes de separar a base de dados.");
        const { name, rank, status, period, location, ...cells } =
          record.toJSON();
        return { id: key, name, rank, status, period, location, cells };
      });
      for (const [key] of extras) records.delete(key);
      const source = readCollection(entry);
      if (!source)
        throw Error("Confira a estrutura da base de dados antes de continuar.");
      const data = parseCollection({
        title: ("Pendentes · " + source.title).slice(0, collectionLimits.title),
        fields: source.fields,
        rows,
      });
      if (!data)
        throw Error("Não foi possível preservar todas as propriedades.");
      const newId = crypto.randomUUID();
      writeCollection(workspace, newId, data);
      const block = new Y.XmlElement<{ id: string }>(collectionNode);
      block.setAttribute("id", newId);
      workspace.getXmlFragment("default").push([block]);
      moved.push(...data.rows.map((r) => r.name || "Item sem nome"));
    }
    if (!moved.length)
      throw Error("A base de dados mudou. Confira novamente a versão sincronizada.");
    const update = Y.encodeStateAsUpdate(
      workspace,
      Y.encodeStateVector(confirmed),
    );
    const snapshot = Y.encodeStateAsUpdate(workspace);
    if (!fitsCollectionText(workspace, 0))
      throw Error("A página está no limite de texto.");
    if (update.length > maxUpdateBytes || snapshot.length > maxSnapshotBytes)
      throw Error(
        "A página não tem espaço suficiente. Baixe o rascunho antes de continuar.",
      );
    return { update, snapshot, moved };
  } finally {
    workspace.destroy();
  }
}
