import * as Y from "yjs";
import {
  maxSnapshotBytes,
  maxUpdateBytes,
} from "../../../../packages/contracts/collaboration";
import { writeCollection, type CollectionData } from "./CollectionData";

// A copied selection is one transaction. Estimate the encoded maps themselves
// rather than treating JS code units, UTF-8 and Yjs identifiers as equal.
export function fitsCollectionCopy(
  doc: Y.Doc,
  copies: Iterable<{ id: string; data: CollectionData; reuse: boolean }>,
  fragmentBytes: number,
) {
  const scratch = new Y.Doc();
  try {
    for (const copy of copies)
      if (!copy.reuse) writeCollection(scratch, copy.id, copy.data);
    const bytes = Y.encodeStateAsUpdate(scratch).length + fragmentBytes;
    // Reserve space for node/view metadata and longer CRDT clocks.
    const estimate = bytes + 16384;
    return (
      estimate <= maxUpdateBytes &&
      Y.encodeStateAsUpdate(doc).length + estimate <= maxSnapshotBytes
    );
  } finally {
    scratch.destroy();
  }
}
