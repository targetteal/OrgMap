// The authenticated parent owns the room and transport. Each session has a
// separate port, attached only to the shared Y.Doc (never the private layer).
// Start peers from the same server checkpoint, never independent projections.
export function connectNative(Y, doc, port, onRebase, commit, onMovement) {
  const remote = Symbol("orgmap-remote");
  let active = true;
  // Y.Map stores one whole element per key. Two concurrent moves can otherwise
  // resolve by client ID without the person who lost the move ever knowing.
  const elements = doc.getMap("elements");
  const moves = new Map();
  let sequence = 0;
  const same = (a, b) => a.x === b.x && a.y === b.y;
  const track = (event, tx) => {
    if (!tx.local || tx.origin === remote) return;
    for (const [id, { oldValue }] of event.changes.keys) {
      const next = elements.get(id);
      if (!next || !oldValue) {
        moves.delete(id);
        continue;
      }
      if (same(oldValue, next)) continue;
      const changes = moves.get(id) ?? [];
      changes.push({
        sequence: sequence + 1,
        from: { x: oldValue.x, y: oldValue.y },
        to: { x: next.x, y: next.y },
      });
      moves.set(id, changes);
    }
  };
  elements.observe(track);
  function acknowledge(n) {
    for (const [id, changes] of moves) {
      const left = changes.filter((change) => change.sequence > n);
      if (left.length) moves.set(id, left);
      else moves.delete(id);
    }
  }
  function review(persisted) {
    const conflicts = [];
    for (const [id, changes] of moves) {
      const saved = persisted.get(id),
        local = elements.get(id);
      if (!saved || !local || saved.type !== local.type) continue;
      const from = changes[0].from;
      if (same(saved, from) || same(saved, local) || same(local, from))
        continue;
      conflicts.push({ id, x: local.x, y: local.y, saved });
    }
    return conflicts;
  }
  const send = (bytes, origin, _doc, tx) => {
    if (!active || origin === remote || !tx.local) return;
    // Yjs and other listeners can still be using this buffer.
    const copy = bytes.slice();
    port.postMessage({ type: "update", sequence: ++sequence, bytes: copy }, [
      copy.buffer,
    ]);
  };
  const stop = () => {
    if (!active) return;
    active = false;
    elements.unobserve(track);
    doc.off("update", send);
    port.close();
  };
  doc.on("update", send);
  port.onmessage = ({ data }) => {
    if (!active) return;
    if (data?.type === "saved") return acknowledge(data.sequence);
    if (data === "disconnect") return stop();
    if (data?.type === "settle") {
      commit();
      port.postMessage({ type: "settled", requestId: data.requestId });
      return;
    }
    if (data === "vector") {
      const bytes = Y.encodeStateVector(doc);
      port.postMessage({ type: "vector", bytes }, [bytes.buffer]);
      return;
    }
    try {
      if (data?.type === "merge") {
        const merged = Y.mergeUpdates(data.parts);
        port.postMessage({ type: "merged", bytes: merged }, [merged.buffer]);
        return;
      }
      const bytes = data?.bytes;
      if (
        !(bytes instanceof Uint8Array) ||
        !bytes.length ||
        bytes.length > 16 * 1024 * 1024
      )
        throw Error();
      if (data.type === "rebase") {
        const server = new Y.Doc();
        try {
          Y.applyUpdate(server, bytes);
          const conflicts = review(server.getMap("elements"));
          if (data.pending) {
            // Validate the entire chain before changing the visible document.
            const merged = new Y.Doc();
            try {
              Y.applyUpdate(merged, bytes);
              for (const patch of data.pending) Y.applyUpdate(merged, patch);
              if (merged.store.pendingStructs || merged.store.pendingDs)
                throw Error();
              Y.applyUpdate(
                doc,
                Y.encodeStateAsUpdate(merged, Y.encodeStateVector(server)),
                remote,
              );
            } finally {
              merged.destroy();
            }
          }
          Y.applyUpdate(doc, bytes, remote);
          if (doc.store.pendingStructs || doc.store.pendingDs) throw Error();
          if (conflicts.length) {
            // Keep the accepted location independent of the Yjs tie-break.
            // Send this resolution only in the rebased delta, never separately.
            doc.transact(() => {
              for (const { id, x, y, saved } of conflicts) {
                const merged = elements.get(id);
                if (!merged) continue;
                if (!same(merged, saved))
                  elements.set(id, { ...merged, x: saved.x, y: saved.y });
                moves.delete(id);
                onMovement?.(id, { x, y }, saved);
              }
            }, remote);
          }
          onRebase?.(server.getMap("elements"));
          const delta = Y.encodeStateAsUpdate(doc, Y.encodeStateVector(server));
          port.postMessage({ type: "rebased", sequence, bytes: delta }, [
            delta.buffer,
          ]);
        } finally {
          server.destroy();
        }
        return;
      }
      if (data.type === "diff") {
        const delta = Y.encodeStateAsUpdate(doc, bytes);
        port.postMessage({ type: "diff", bytes: delta }, [delta.buffer]);
        return;
      }
      if (data.type !== "update") throw Error();
      Y.applyUpdate(doc, bytes, remote);
      const missing = !!(doc.store.pendingStructs || doc.store.pendingDs);
      port.postMessage({ type: missing ? "resync" : "received" });
    } catch {
      port.postMessage({ type: "invalid" });
      stop();
    }
  };
  port.postMessage({ type: "connected" });
  return stop;
}
