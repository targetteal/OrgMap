import test from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import type { FeatureContext } from "../../feature-contract";
import { previewFallback, subscribePagePreview } from "./PagePreviewData";
import { encode } from "./model";
import { summarizePage } from "../../../../packages/content/page-preview";
const pagePreview = (updates: string[]) =>
  summarizePage(updates[0] ? Buffer.from(updates[0], "base64") : null);
const pageExcerpt = (updates: string[]) => pagePreview(updates).text ?? "";
function response(
  revision: string,
  preview?: ReturnType<typeof summarizePage>,
) {
  return { data: { items: [{ id: "page", revision, preview }], deferred: [] } };
}

function updates() {
  const doc = new Y.Doc(),
    root = doc.getXmlFragment("default"),
    p = new Y.XmlElement("paragraph"),
    text = new Y.XmlText();
  root.insert(0, [p]);
  p.insert(0, [text]);
  text.insert(0, "Trecho real <script>literal</script>", { bold: {} });
  const result = [encode(Y.encodeStateAsUpdate(doc))];
  doc.destroy();
  return result;
}
test("excerpt extracts literal text without formatting markup or changing its source", () => {
  const source = updates();
  assert.equal(pageExcerpt(source), "Trecho real <script>literal</script>");
  assert.equal(pageExcerpt(source), pageExcerpt(source));
  assert.equal(pageExcerpt([]), "");
  assert.throws(() => pageExcerpt(["invalid"]));
});
test("XML hooks are omitted from excerpts", () => {
  const doc = new Y.Doc();
  doc
    .getXmlFragment("default")
    .insert(0, [new Y.XmlHook("image") as unknown as Y.XmlElement]);
  assert.equal(pageExcerpt([encode(Y.encodeStateAsUpdate(doc))]), "");
  doc.destroy();
});
const flush = () => new Promise((resolve) => setTimeout(resolve, 40));
test("live previews deduplicate per session, org and member and discard on denial", async () => {
  let calls = 0,
    denied = false;
  const api = async () => {
    calls++;
    if (denied) throw new Error("403");
    return response("a".repeat(64), pagePreview(updates()));
  };
  const c = {
    session: {},
    organizationId: "org",
    bootstrap: { membership: { id: "member" } },
    api,
  } as unknown as FeatureContext;
  const values: string[] = [];
  const a = subscribePagePreview(c, "page", (value) =>
    values.push(value.state + ":" + (value.text ?? "")),
  );
  const b = subscribePagePreview(c, "page", () => {});
  await flush();
  assert.equal(calls, 1);
  assert.match(values.at(-1)!, /^ready:Trecho/);
  denied = true;
  a.refresh();
  assert.equal(values.at(-1), "loading:");
  await flush();
  assert.equal(values.at(-1), "unavailable:");
  a.release();
  b.release();
  denied = false;
  const fresh = subscribePagePreview(c, "page", () => {});
  await flush();
  assert.equal(calls, 3);
  const member = subscribePagePreview(
    { ...c, bootstrap: { membership: { id: "other" } } } as FeatureContext,
    "page",
    () => {},
  );
  const org = subscribePagePreview(
    { ...c, organizationId: "other" },
    "page",
    () => {},
  );
  const session = subscribePagePreview(
    { ...c, session: {} as FeatureContext["session"] },
    "page",
    () => {},
  );
  await flush();
  assert.equal(calls, 6);
  for (const subscription of [fresh, member, org, session])
    subscription.release();
});
test("last subscriber aborts request and next visit starts fresh", async () => {
  let signal: AbortSignal | undefined,
    calls = 0;
  const c = {
    session: {},
    organizationId: "org",
    bootstrap: { membership: { id: "m" } },
    api: async (_path: string, options: { signal: AbortSignal }) => {
      calls++;
      signal = options.signal;
      return await new Promise(() => {});
    },
  } as unknown as FeatureContext;
  const a = subscribePagePreview(c, "page", () => {}),
    b = subscribePagePreview(c, "page", () => {});
  await flush();
  a.release();
  assert.equal(signal?.aborted, false);
  b.release();
  assert.equal(signal?.aborted, true);
  const next = subscribePagePreview(c, "page", () => {});
  await flush();
  assert.equal(calls, 2);
  next.release();
});

test("a prévia de tarefas considera o estado de cada item, inclusive em sublistas", async () => {
  const doc = new Y.Doc();
  const root = doc.getXmlFragment("default");
  const list = new Y.XmlElement("taskList");
  root.insert(0, [list]);
  const parent = new Y.XmlElement<Record<string, boolean>>("taskItem");
  list.insert(0, [parent as unknown as Y.XmlElement]);
  parent.setAttribute("checked", true);
  const nested = new Y.XmlElement("taskList");
  const paragraph = new Y.XmlElement("paragraph");
  parent.insert(0, [paragraph, nested]);
  paragraph.insert(0, [new Y.XmlText("Organizar oficina")]);
  const child = new Y.XmlElement("taskItem");
  nested.insert(0, [child]);
  child.setAttribute("checked", "false");
  const step = new Y.XmlElement("paragraph");
  child.insert(0, [step]);
  step.insert(0, [new Y.XmlText("Preparar sala")]);
  assert.deepEqual(pagePreview([encode(Y.encodeStateAsUpdate(doc))]).taskRows, [
    { name: "Organizar oficina", complete: true },
    { name: "Preparar sala", complete: false },
  ]);
  const preview = () => pagePreview([encode(Y.encodeStateAsUpdate(doc))]).tasks;
  assert.deepEqual(preview(), { done: 1, total: 2 });
  child.setAttribute("checked", "true");
  assert.deepEqual(preview(), { done: 2, total: 2 });
  doc.destroy();
});

test("uma atualização durante a leitura dispara outra leitura condicional sem apagar a prévia", async () => {
  const requests: string[] = [];
  let finish!: (value: unknown) => void;
  const c = {
    session: {},
    organizationId: "org",
    bootstrap: { membership: { id: "member" } },
    api: (_path: string, options: { body: { pages: { known?: string }[] } }) =>
      new Promise((resolve) => {
        requests.push(options.body.pages[0].known ?? "");
        finish = resolve;
      }),
  } as unknown as FeatureContext;
  const states: string[] = [];
  const preview = subscribePagePreview(c, "page", (v) => states.push(v.state));
  const revision = "a".repeat(64);
  preview.invalidate();
  preview.invalidate();
  await flush();
  assert.equal(requests.length, 1);
  finish(response(revision, pagePreview(updates())));
  await flush();
  assert.equal(requests.length, 2);
  assert.equal(requests[1], revision);
  assert.equal(states.at(-1), "ready");
  const count = states.length;
  finish(response(revision));
  await flush();
  assert.equal(states.length, count);
  preview.invalidate();
  await flush();
  finish(response("b".repeat(64), pagePreview([])));
  await flush();
  assert.equal(states.length, count + 1);
  preview.release();
  preview.invalidate();
  assert.equal(requests.length, 3);
});
test("um quadro observa uma vez cada página visível e libera o canal ao sair", async () => {
  const { PreviewWatch } = await import("./PreviewWatch");
  const watch = new PreviewWatch();
  const events: string[] = [];
  const a = watch.observe("a", () => events.push("a1"));
  const b = watch.observe("a", () => events.push("a2"));
  const c = watch.observe("b", () => events.push("b"));
  assert.equal(watch.query, "?watch=a,b");
  watch.invalidate(["a", "a", "c"]);
  a();
  watch.invalidate(["a", "b"]);
  b();
  c();
  assert.deepEqual(events, ["a1", "a2", "b"]);
  assert.equal(watch.query, "");
});

test("lotes retomam páginas adiadas e deixam de fora as que saíram da área visível", async () => {
  const { readPreview } = await import("./PreviewBatch");
  const calls: string[][] = [];
  const c = {
    session: {},
    organizationId: "org",
    bootstrap: { membership: { id: "m" } },
    api: async (_path: string, opts: { body: { pages: { id: string }[] } }) => {
      const ids = opts.body.pages.map((p) => p.id);
      calls.push(ids);
      return {
        data: {
          items: ids
            .slice(0, 2)
            .map((id) => ({ id, revision: "a".repeat(64) })),
          deferred: ids.slice(2),
        },
      };
    },
  } as unknown as FeatureContext;
  const ac = new AbortController();
  const items = ["a", "b", "c", "d"].map((id) =>
    readPreview(
      c,
      id,
      undefined,
      id === "b" ? ac.signal : new AbortController().signal,
    ),
  );
  ac.abort();
  assert.deepEqual(
    (await Promise.all(items)).map((item) => item?.id),
    ["a", undefined, "c", "d"],
  );
  assert.deepEqual(calls, [["a", "c", "d"], ["d"]]);
});

test("perda de rede preserva a última prévia identificada e recusa de acesso remove o conteúdo", async () => {
  let phase = 0;
  const c = {
    session: {},
    organizationId: "org",
    bootstrap: { membership: { id: "member" } },
    api: async () => {
      if (phase === 1) throw { code: "NETWORK_ERROR" };
      if (phase === 3) throw { code: "ACTION_DENIED" };
      return response(
        "a".repeat(64),
        phase === 0 ? pagePreview(updates()) : undefined,
      );
    },
  } as unknown as FeatureContext;
  const results: import("./PagePreviewData").PagePreview[] = [];
  const preview = subscribePagePreview(c, "page", (item) => results.push(item));
  await flush();
  try {
    for (phase = 1; phase <= 3; phase++) {
      preview.invalidate();
      await flush();
      const value = results.at(-1)!;
      if (phase === 3) assert.deepEqual(value, { state: "unavailable" });
      else {
        assert.match(value.text ?? "", /^Trecho/);
        assert.equal(value.offline, phase === 1);
      }
    }
  } finally {
    preview.release();
  }
});

test("message-only previews count citations without exposing the linked conversation", () => {
  const doc = new Y.Doc();
  try {
    const root = doc.getXmlFragment("default");
    const read = () => summarizePage(Y.encodeStateAsUpdate(doc));
    assert.equal(previewFallback(read()), "Página sem texto");
    for (const id of ["one", "two"]) {
      const ref = new Y.XmlElement("roomReference");
      ref.setAttribute("roomId", "private-room");
      ref.setAttribute("messageId", id);
      ref.setAttribute("title", "Sensitive conversation");
      root.push([ref]);
      if (id === "one") assert.equal(previewFallback(read()), "1 mensagem citada");
    }
    assert.deepEqual(read(), { state: "ready", text: "", messageReferences: 2 });
    assert.equal(previewFallback(read()), "2 mensagens citadas");
  } finally {
    doc.destroy();
  }
});
