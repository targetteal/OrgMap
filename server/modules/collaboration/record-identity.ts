import * as Y from "yjs";
import { collectionRoot } from "../../../packages/content/collection-data.js";
import { fail } from "../../src/core.js";

// A row owns a separately persisted document. A deleted Y.Map key still has
// an Item in the encoded Yjs history, even after its value has been GC'd.
// Keep the Item references before applying an update. Matching only public
// UUIDs would let a replacement row inherit the previous record's document.
function reserve(map: Y.Map<unknown>) {
  const history = new Map(map._map);
  const reserved = new Set([...history.keys()].map((key) => key.toLowerCase()));
  return (next: Y.Map<unknown>) => {
    if (next !== map) fail(400, "INVALID_REQUEST");
    for (const key of next._map.keys()) {
      if (history.get(key) === next._map.get(key)) continue;
      const canonical = key.toLowerCase();
      if (reserved.has(canonical)) fail(400, "INVALID_REQUEST");
      reserved.add(canonical);
    }
  };
}

export function guardRecordIdentity(doc: Y.Doc) {
  const collections = doc.getMap(collectionRoot);
  const checkCollections = reserve(collections);
  const prior = new Map<string, ReturnType<typeof reserve>>();
  for (const [key, collection] of collections) {
    const rows = collection instanceof Y.Map && collection.get("rows");
    if (rows instanceof Y.Map) prior.set(key, reserve(rows));
  }
  return () => {
    checkCollections(collections);
    for (const [key, collection] of collections) {
      if (!(collection instanceof Y.Map)) return fail(400, "INVALID_REQUEST");
      const rows = collection.get("rows");
      if (!(rows instanceof Y.Map)) return fail(400, "INVALID_REQUEST");
      const check = prior.get(key);
      if (check) check(rows);
      else {
        const ids = new Set<string>();
        for (const row of rows._map.keys()) {
          const canonical = row.toLowerCase();
          if (ids.has(canonical)) fail(400, "INVALID_REQUEST");
          ids.add(canonical);
        }
      }
    }
  };
}
