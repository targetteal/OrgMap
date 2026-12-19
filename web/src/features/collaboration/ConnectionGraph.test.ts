import assert from "node:assert/strict";
import test from "node:test";
import { readGraph } from "./ConnectionGraph";
const entry = (id: string) => ({ id, title: id, kind: "page" as const });
function fixture() {
  const calls: string[] = [];
  let revision = "a";
  const get = async <T>(path: string) => {
    calls.push(path);
    const params = new URL(path, "https://example.invalid").searchParams;
    if (params.get("known") === revision)
      return { revision, unchanged: true } as T;
    const i = Number(params.get("after") ?? 0);
    return {
      revision,
      center: entry("focus"),
      outgoing: [],
      sources: [entry(revision + i)],
      after: String(i + 1),
    } as T;
  };
  return {
    get,
    calls,
    edit: () => {
      revision = "b";
    },
  };
}
test("o mapa reutiliza resultados estáveis e recupera a profundidade consultada após mudança", async () => {
  const { get, calls, edit } = fixture();
  const signal = new AbortController().signal;
  const first = await readGraph(get, "focus", signal);
  assert.equal(calls.length, 3);
  assert.equal(await readGraph(get, "focus", signal, first), first);
  assert.equal(calls.length, 4);
  const more = await readGraph(get, "focus", signal, first, true);
  assert.equal(more.sources.length, 6);
  edit();
  const live = await readGraph(get, "focus", signal, more);
  assert.deepEqual(
    live.sources.map((s) => s.id),
    ["b0", "b1", "b2", "b3", "b4", "b5"],
  );
  assert.equal(first.sources.length, 3);
});
test("o mapa não mistura páginas após uma mudança enquanto a busca avança", async () => {
  const { get, edit } = fixture();
  const signal = new AbortController().signal;
  const first = await readGraph(get, "focus", signal);
  edit();
  const next = await readGraph(get, "focus", signal, first, true);
  assert.equal(next.sources.length, 6);
  assert(next.sources.every((s) => s.id.startsWith("b")));
});
test("trocar de foco interrompe a leitura de lotes pendentes", async () => {
  const { get, calls } = fixture();
  const ctrl = new AbortController();
  const read = readGraph(get, "focus", ctrl.signal);
  ctrl.abort();
  await assert.rejects(read, { name: "AbortError" });
  assert.equal(calls.length, 1);
});
