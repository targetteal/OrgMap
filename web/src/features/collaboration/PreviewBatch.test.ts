import test from "node:test";
import assert from "node:assert/strict";
import type { FeatureContext } from "../../feature-contract";
import { readPreview } from "./PreviewBatch";

const page = "ae4bf408-b093-49da-b1cf-443dcd8361fa";
const current = "a".repeat(64);
type Lookup = { id: string; known?: string };

function fixture() {
  const calls: Lookup[][] = [];
  const context = {
    session: {},
    organizationId: "org",
    bootstrap: { membership: { id: "member" } },
    api: async (_url: string, options: { body: { pages: Lookup[] } }) => {
      const { pages } = options.body;
      calls.push(pages);
      const unique = new Set(pages.map(({ id }) => id.toLowerCase()));
      assert.equal(unique.size, pages.length);
      const [first, ...later] = pages;
      return {
        data: {
          items: [
            {
              id: first.id,
              revision: current,
              preview: first.known === current ? undefined : { state: "ready" },
            },
          ],
          deferred: later.map(({ id }) => id),
        },
      };
    },
  } as unknown as FeatureContext;
  return { context, calls };
}

test("a card click and a conditional refresh share one full preview", async () => {
  const { context, calls } = fixture();
  const results = await Promise.all(
    [current, undefined, current].map((known) =>
      readPreview(context, page, known, new AbortController().signal),
    ),
  );
  assert.deepEqual(calls, [[{ id: page, known: undefined }]]);
  for (const item of results) assert.equal(item?.preview?.state, "ready");
});

test("deferred readers keep matching revisions and coalesce conflicting ones", async () => {
  const { context, calls } = fixture();
  const other = "158f773b-d39f-4eed-acaf-462aa77ba959";
  const read = (id: string, known: string) =>
    readPreview(context, id, known, new AbortController().signal);
  const results = await Promise.all([
    read(page, current),
    read(other, current),
    read(page.toUpperCase(), current),
    read(other, "b".repeat(64)),
  ]);
  assert.deepEqual(calls, [
    [
      { id: page, known: current },
      { id: other, known: undefined },
    ],
    [{ id: other, known: undefined }],
  ]);
  assert.deepEqual(
    results.map((item) => item?.id),
    [page, other, page, other],
  );
  assert.deepEqual(
    results.map((item) => item?.preview?.state),
    [undefined, "ready", undefined, "ready"],
  );
});

test("cancelling one reader leaves peers active and never crosses membership", async () => {
  const { context, calls } = fixture();
  const peer = fixture();
  peer.context.session = context.session;
  peer.context.bootstrap.membership.id = "another-member";
  const cancel = new AbortController();
  const reads = [
    readPreview(context, page, undefined, cancel.signal),
    readPreview(context, page, current, new AbortController().signal),
    readPreview(peer.context, page, undefined, new AbortController().signal),
  ];
  cancel.abort();
  const [cancelled, original, another] = await Promise.all(reads);
  assert.equal(cancelled, undefined);
  assert.equal(original?.revision, current);
  assert.equal(another?.preview?.state, "ready");
  assert.deepEqual(calls, [[{ id: page, known: current }]]);
  assert.deepEqual(peer.calls, [[{ id: page, known: undefined }]]);
});
