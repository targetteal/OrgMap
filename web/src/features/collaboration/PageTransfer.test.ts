import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import {
  blocks,
  markdown,
  pageLines,
  parseMarkdown,
  readWord,
  wordFile,
} from "./PageTransfer";
import { csvText } from "./TableCsvText";
import { parseDelimited } from "./TablePaste";

test("transfers retain readable text and links without expanding references or script embeds", async () => {
  const dom = new JSDOM();
  const prior = globalThis.DOMParser;
  globalThis.DOMParser = dom.window.DOMParser;
  try {
    const allowed = "# Decisões\n- [Ação](https://example.org/)";
    const lines = pageLines({
      type: "doc",
      content: [
        ...blocks(parseMarkdown(allowed)),
        {
          type: "roomReference",
          attrs: { roomId: "privado", title: "nome privado" },
        },
        { type: "htmlEmbed", attrs: { code: "<script>privado</script>" } },
        { type: "knowledgeCollection", attrs: { id: "privado" } },
      ],
    });
    assert.equal(markdown(lines), allowed);
    assert.equal(markdown(await readWord(await wordFile(lines))), allowed);
    assert.equal(markdown(parseMarkdown("[texto](javascript:alert)")), "texto");
    await assert.rejects(readWord(new Uint8Array(4)));
  } finally {
    globalThis.DOMParser = prior;
    dom.window.close();
  }
});

test("CSV exports just visible records in order and omits linked page names", () => {
  const rows = ["alto", "=2+3", 'Ação, "B"\nC'].map((name, rank) => ({
    name,
    id: String(rank),
    rank,
    status: "todo" as const,
    cells: {},
    ...(rank === 0 ? { pageId: "privado" } : {}),
  }));
  const data = { rows, title: "", fields: [] };
  const csv = csvText(data, [rows[2], rows[0], rows[1]]);
  assert.deepEqual(
    parseDelimited(csv, ",").map((row) => row[0]),
    ["Nome", rows[2].name, "", "'=2+3"],
  );
  assert.throws(() => parseDelimited('"quebrado', ","));
});
