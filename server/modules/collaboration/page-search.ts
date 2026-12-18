import { previewBatchSize } from "../../../packages/content/page-preview.js";
import { searchPage } from "../../../packages/content/page-search.js";
import { fail, id, text } from "../../src/core.js";
import type { Ctx } from "../../src/runtime.js";
import { readPageSnapshots } from "./page-snapshots.js";

export async function pageSearch(ctx: Ctx, pages: unknown, value: unknown) {
  if (!Array.isArray(pages) || !pages.length || pages.length > previewBatchSize)
    return fail(400, "INVALID_REQUEST");
  const pageIds = pages.map((page) => id(page).toLowerCase());
  if (new Set(pageIds).size !== pageIds.length)
    return fail(400, "INVALID_REQUEST");
  const query = text(value, 160);
  if ([...query].length < 2) return fail(400, "INVALID_REQUEST");

  const items: { id: string; excerpt: string }[] = [];
  const deferred: string[] = [];
  for (const row of await readPageSnapshots(ctx, pageIds)) {
    if (row.deferred) {
      deferred.push(row.id);
      continue;
    }
    let excerpt: string | undefined;
    try {
      excerpt = searchPage(row.snapshot, query);
    } catch {
      // Skip unreadable snapshots without exposing their content or failing the batch.
      continue;
    }
    if (excerpt !== undefined) items.push({ id: row.id, excerpt });
  }
  return { items, deferred };
}
