import { createHash } from "node:crypto";
import {
  previewBatchSize,
  summarizePage,
  type PreviewResult,
} from "../../../packages/content/page-preview.js";
import { id, fail } from "../../src/core.js";
import type { Ctx } from "../../src/runtime.js";
import { readPageSnapshots } from "./page-snapshots.js";

export async function pagePreviews(
  ctx: Ctx,
  input: unknown,
): Promise<PreviewResult> {
  if (!Array.isArray(input) || !input.length || input.length > previewBatchSize)
    return fail(400, "INVALID_REQUEST");
  const requested = new Map<string, string | undefined>();
  for (const entry of input) {
    if (
      !entry ||
      typeof entry !== "object" ||
      Array.isArray(entry) ||
      Object.keys(entry).some((k) => k !== "id" && k !== "known")
    )
      return fail(400, "INVALID_REQUEST");
    const key = id(entry.id).toLowerCase();
    if (
      requested.has(key) ||
      (entry.known !== undefined &&
        (typeof entry.known !== "string" ||
          !/^[a-f0-9]{64}$/.test(entry.known)))
    )
      return fail(400, "INVALID_REQUEST");
    requested.set(key, entry.known);
  }
  const rows = await readPageSnapshots(ctx, Array.from(requested.keys()));
  const result: PreviewResult = { items: [], deferred: [] };
  for (const row of rows) {
    if (row.deferred) {
      result.deferred.push(row.id);
      continue;
    }
    const revision = createHash("sha256")
      .update(row.snapshot ?? "")
      .digest("hex");
    const item = { id: row.id, revision };
    if (revision === requested.get(row.id)) {
      result.items.push(item);
      continue;
    }
    try {
      result.items.push({ ...item, preview: summarizePage(row.snapshot) });
    } catch {
      result.items.push({ ...item, preview: { state: "unavailable" } });
    }
  }
  return result;
}
