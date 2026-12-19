import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { validLibrary } from "../../server/modules/collaboration/library-layout.js";

test("library accepts references only, with unique sections and a valid active book", () => {
  const link = { id: randomUUID(), icon: "board" };
  const section = {
    id: randomUUID(),
    label: "Oficina",
    links: [link],
    color: "blue",
    folded: false,
  };
  const book = { id: "home", label: "Atalhos", sections: [section] };
  const layout = { active: "home", compact: true, books: [book] };
  assert.ok(validLibrary(layout));
  for (const value of [
    { ...layout, active: randomUUID() },
    { ...layout, books: [book, book] },
    { ...layout, books: [book, { ...book, id: randomUUID() }] },
    { ...layout, books: [{ ...book, label: " " }] },
    {
      ...layout,
      books: [
        {
          ...book,
          sections: Array.from({ length: 241 }, () => ({
            ...section,
            id: randomUUID(),
          })),
        },
      ],
    },
    ...[
      [link, link],
      [{ ...link, title: "Título privado" }],
      [{ ...link, icon: "external" }],
      [{ ...link, id: "invalid" }],
    ].map((links) => ({
      ...layout,
      books: [{ ...book, sections: [{ ...section, links }] }],
    })),
  ])
    assert.equal(validLibrary(value), false);
});

test("section ancestry stays acyclic and inside the same book, independent of serialization order", () => {
  const a = { id: randomUUID(), label: "Plano", links: [] };
  const b = { id: randomUUID(), label: "Pesquisa", links: [], parentId: a.id };
  const book = { id: "home", label: "Oficina", sections: [b, a] };
  const layout = { active: "home", compact: false, books: [book] };
  assert.ok(validLibrary(layout));
  for (const extra of [
    { ...a, parentId: b.id },
    { ...a, parentId: a.id },
    { ...a, parentId: null },
    { ...a, parentId: randomUUID() },
  ]) {
    assert.equal(
      validLibrary({ ...layout, books: [{ ...book, sections: [b, extra] }] }),
      false,
    );
  }
  assert.equal(
    validLibrary({
      ...layout,
      books: [
        { ...book, sections: [a] },
        { ...book, id: randomUUID(), sections: [b] },
      ],
    }),
    false,
  );
});
