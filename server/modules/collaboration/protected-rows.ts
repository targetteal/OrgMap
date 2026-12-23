import { relocateRecordProperties } from "./record-properties.js";
import { createHash } from "node:crypto";
import * as Y from "yjs";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ModuleRuntime, TenantOptions } from "../../src/runtime.js";
import { body, fail, id, uuid } from "../../src/core.js";
import { maxSnapshotBytes } from "../../../packages/contracts/collaboration.js";
import { parseRelationAddress, relationAddress } from "../../../packages/contracts/collection-property.js";
import { collectionNode, collectionStore, readCollection, writeCollection } from "../../../packages/content/collection-data.js";
import { activeRecord } from "./record-pages.js";

type Version = { version: string; at: string; author: string | null; source: string };

function splitRecord(snapshot: Buffer, source: string, collection: string, record: string) {
  const shared = new Y.Doc();
  const protectedDoc = new Y.Doc();
  try {
    Y.applyUpdate(shared, snapshot);
    const store = collectionStore(shared);
    const collectionKey = [...store.keys()].find(key => key.toLowerCase() === collection);
    const entry = collectionKey ? store.get(collectionKey) : undefined;
    const data = readCollection(entry);
    const row = data?.rows.find(candidate => candidate.id.toLowerCase() === record);
    const rows = entry?.get("rows");
    if (row && data) {
      const copy = new Y.XmlElement(collectionNode);
      copy.setAttribute("id", collectionKey!);
      protectedDoc.getXmlFragment("default").push([copy]);
      writeCollection(protectedDoc, collectionKey!, {
        ...data,
        fields: data.fields.map(field => {
          const spec = field.spec;
          if (spec?.kind !== "relation" || parseRelationAddress(spec.collectionId ?? collection)) return field;
          return { ...field, spec: { ...spec, collectionId: relationAddress(source,spec.collectionId ?? collection) } };
        }),
        rows: [row],
      });
    }
    // Also remove tombstones with a live value (for example when an old version
    // still has the row in the trash). Yjs garbage collects the removed subtree.
    if (rows instanceof Y.Map) {
      for (const key of rows.keys()) if (key.toLowerCase() === record) rows.delete(key);
    }
    return {
      shared: Buffer.from(Y.encodeStateAsUpdate(shared)),
      private: Buffer.from(Y.encodeStateAsUpdate(protectedDoc)),
      row,
    };
  } finally {
    shared.destroy();
    protectedDoc.destroy();
  }
}

export function registerProtectedRows(
  app: FastifyInstance, core: ModuleRuntime, base: string,
  scope: (mode: TenantOptions["mode"], owner?: boolean) => TenantOptions,
  changed: (request: FastifyRequest) => void,
) {
  app.post(base + "/rooms/:roomId/protect-record", { bodyLimit: 4096 }, async request => {
    const source = id((request.params as Record<string, unknown>).roomId).toLowerCase();
    const guard = scope("write", true);
    guard.beforeReplay = async (ctx, prior) => {
      const { rowCount } = await ctx.c.query(
        `SELECT 1 FROM collaboration_rooms WHERE organization_id=$1 AND id=$2
           AND personal_owner_id=$3 AND NOT archived`,
        [ctx.org.id,prior.id,ctx.member.id],
      );
      if (!rowCount) return fail(404,"RESOURCE_NOT_FOUND");
    };
    const result = await core.tenant(request, guard, async ctx => {
      const input = body(request, ["collectionId", "rowId", "confirmedAudience", "expectedRevision"]);
      if (input.confirmedAudience !== "personal" || typeof input.expectedRevision !== "string" || !/^[a-f0-9]{64}$/.test(input.expectedRevision))
        return fail(400,"INVALID_REQUEST");
      const collection = id(input.collectionId).toLowerCase();
      const record = id(input.rowId).toLowerCase();
      const { rows } = await ctx.c.query<{
        snapshot: Buffer | null; page_history: Version[]; page_edits: string;
        page_edited_at: Date | null; created_at: Date; page_editor: string | null;
      }>(
        `SELECT snapshot,page_history,page_edits,page_edited_at,created_at,page_editor
           FROM collaboration_rooms WHERE organization_id=$1 AND id=$2 AND kind='page'
           AND personal_owner_id IS NULL AND NOT archived AND NOT page_locked FOR UPDATE`,
        [ctx.org.id,source],
      );
      const page = rows[0];
      if (!page?.snapshot || !activeRecord(page.snapshot, collection, record)) return fail(404,"RESOURCE_NOT_FOUND");
      if (createHash("sha256").update(page.snapshot).digest("hex") !== input.expectedRevision)
        return fail(409,"VERSION_CONFLICT");
      const next = splitRecord(page.snapshot,source,collection,record);
      if (!next.row || next.shared.length > maxSnapshotBytes || next.private.length > maxSnapshotBytes)
        return fail(422,"DOMAIN_INVARIANT");
      if (next.row.pageId) {
        const target = await ctx.c.query(
          `SELECT 1 FROM collaboration_rooms WHERE organization_id=$1 AND id=$2
             AND personal_owner_id=$3 AND kind='page' AND NOT archived`,
          [ctx.org.id, next.row.pageId, ctx.member.id],
        );
        if (!target.rowCount) return fail(422,"DOMAIN_INVARIANT");
      }

      const archive = [{
        version: page.page_edits,
        at: (page.page_edited_at ?? page.created_at).toISOString(),
        author: page.page_editor,
        source: page.snapshot.toString("base64"),
      }, ...page.page_history].slice(0, 8);
      const history = archive.map(item => ({
        item, split: splitRecord(Buffer.from(item.source, "base64"),source,collection,record),
      }));
      const serialized = (kind: "shared" | "private") => JSON.stringify(history
        .filter(({ split }) => kind === "shared" || split.row)
        .map(({ item, split }) => ({ ...item, source: split[kind].toString("base64") })));
      const destination = uuid();
      const moved = await ctx.c.query<{ ok: boolean }>(
        "SELECT orgmap_relocate_collection_row($1,$2,$3,$4,$5,$6,$7,$8) AS ok",
        [source,destination,collection+"/"+record,next.row.name.trim() || "Registro reservado",
          next.shared,serialized("shared"),next.private,serialized("private")],
      );
      if (!moved.rows[0]?.ok) return fail(422,"DOMAIN_INVARIANT");
      await relocateRecordProperties(ctx, source, destination, collection, record);
      return { id: destination };
    });
    changed(request);
    return result;
  });
}
