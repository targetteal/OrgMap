import { test } from "node:test";
import assert from "node:assert/strict";
import type { FeatureContext } from "../../feature-contract";
import { searchPages } from "./PageSearch";
import { PreviewWatch } from "./PreviewWatch";
import { previewBatchSize } from "../../../../packages/content/page-preview";

function context(result: (pages: string[]) => unknown) {
  return {
    organizationId: "test",
    api: async (
      path: string,
      { body }: { body: { pages: string[]; query: string } },
    ) => {
      assert.equal(path, "/organizations/test/collaboration/page-search");
      assert.equal(body.query, "pauta");
      return { data: result(body.pages) };
    },
  } as unknown as FeatureContext;
}
test("page search only accepts requested pages, chunks ids and retries bounded snapshots", async () => {
  const ids = Array.from({ length: previewBatchSize + 1 }, (_, i) => String(i));
  const calls: string[][] = [];
  const c = context((pages) => {
    calls.push(pages);
    const deferred = calls.length === 1 ? [pages.at(-1)!] : [];
    return {
      items: [...pages.filter((id) => !deferred.includes(id)), "other"].map(
        (id) => ({ id, excerpt: "pauta" }),
      ),
      deferred,
    };
  });
  const found = await searchPages(
    c,
    [...ids, ...ids],
    "pauta",
    new AbortController().signal,
  );
  assert.deepEqual([...found.keys()], ids);
  assert.deepEqual(
    calls.map((v) => v.length),
    [previewBatchSize, 2],
  );
});
test("a cancelled search never returns an obsolete first batch or requests a second", async () => {
  const stop = new AbortController();
  let count = 0;
  const c = context(([id, ...rest]) => {
    count++;
    stop.abort();
    return { items: [{ id, excerpt: "pauta" }], deferred: rest };
  });
  const found = await searchPages(c, ["first", "second"], "pauta", stop.signal);
  assert.equal(count, 1);
  assert.equal(found.size, 0);
  await assert.rejects(
    searchPages(
      context((pages) => ({ items: [], deferred: pages })),
      ["first"],
      "pauta",
      new AbortController().signal,
    ),
    /sem progresso/,
  );
});
test("one event refreshes search once, also updating the card subscriber, then releases invisible pages", () => {
  const watch = new PreviewWatch();
  const hits: string[] = [];
  const release = watch.observe("a", () => hits.push("card"));
  const end = watch.observeSearch(["a", "b"], () => hits.push("search"));
  assert.equal(watch.query, "?watch=a,b");
  watch.invalidate(["a", "b", "a"]);
  end();
  assert.equal(watch.query, "?watch=a");
  watch.invalidate(["a", "b"]);
  release();
  assert.deepEqual(hits, ["search", "card", "card"]);
  assert.equal(watch.query, "");
});
