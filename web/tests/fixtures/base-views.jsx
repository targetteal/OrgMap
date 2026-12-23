import React from "react";
import { createRoot } from "react-dom/client";
import { Doc } from "yjs";
import "../../src/styles.css";
import "../../src/mare-foundation.css";
import "../../src/account/theme.css";
import "../../src/features/collaboration/style.css";
import { Page } from "../../src/features/collaboration/Page";
import { writeCollection } from "../../src/features/collaboration/CollectionData";
const doc = new Doc(),
  id = crypto.randomUUID(),
  chan = crypto.randomUUID(),
  cost = crypto.randomUUID();
const data = {
  title: "Edição de dezembro",
  fields: [
    {
      id: chan,
      label: "Canal",
      rank: 0,
      spec: { kind: "select", options: ["Blog", "Newsletter"] },
    },
    { id: cost, label: "Custo", spec: { kind: "number" }, rank: 1 },
  ],
  rows: [
    "Revisar entrevista",
    "Fechar newsletter",
    "Produzir ensaio sobre as novas formas de organização do trabalho",
    "Publicar edição",
    "Validar as fontes",
  ].map((name, i) => ({
    name,
    rank: i,
    id: crypto.randomUUID(),
    status: ["todo", "doing", "doing", "done", "todo"][i],
    period: [
      "2026-12-22",
      "2026-12-24/2026-12-26",
      "2026-12-25",
      "2026-12-26",
      undefined,
    ][i],
    location: ["-23.55,-46.63", "-22.9,-43.18", undefined, "38.7,-9.1"][i],
    cells: { [chan]: String(i % 2), [cost]: String(i * 95 + 120) },
  })),
};
if (location.search.includes("properties")) {
  const extra = [
    [
      "Temas e segmentos de publicação",
      {
        kind: "multiSelect",
        options: [
          "Uma opção longa que ocupa mais de uma linha",
          "Eventos",
          "Livros",
        ],
      },
    ],
    ["Prazo", { kind: "date" }],
    ["Responsável", { kind: "person" }],
    ["Anexos", { kind: "files" }],
    ["Revisado", { kind: "checkbox" }],
    [
      "Registrar conclusão da revisão editorial",
      { kind: "button", action: "doing" },
    ],
    ["Situação", { kind: "status" }],
    ["Relação", { kind: "relation" }],
    ["Código editorial", { kind: "sequence" }],
    ["Endereço", { kind: "place" }],
  ];
  for (const [label, spec] of extra)
    data.fields.push({
      label,
      spec,
      id: crypto.randomUUID(),
      rank: data.fields.length,
    });
}
writeCollection(doc, id, data);
createRoot(document.querySelector("#root")).render(
  <div className="co-shell" style={{ display: "block", height: "auto" }}>
    <Page doc={doc} rooms={[]} open={() => {}} />
  </div>,
);
const t = setInterval(() => {
  const editor = document.querySelector(".tiptap")?.editor;
  if (editor) {
    clearInterval(t);
    editor.commands.setContent({
      type: "doc",
      content: [{ type: "knowledgeCollection", attrs: { id } }],
    });
  }
}, 50);
