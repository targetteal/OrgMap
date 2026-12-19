import test from "node:test";
import assert from "node:assert/strict";
import { createRecordSaveState } from "./RecordSaveState";

test("a página mantém o aviso até todos os registros confirmarem a gravação", () => {
  const store = createRecordSaveState();
  const first = store.editor("a"),
    child = store.editor("a.b");
  const states: string[] = [];
  const unsubscribe = store.subscribe(() => states.push(store.snapshot()));
  first("saving");
  first("saving");
  child("error");
  first("saved");
  assert.equal(store.snapshot(), "error");
  const next = store.editor("a.b");
  child("saved");
  assert.equal(store.snapshot(), "error");
  next("saving");
  next("saved");
  unsubscribe();
  first("saving");
  assert.deepEqual(states, ["saving", "error", "error", "saving", "saved"]);
});
