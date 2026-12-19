import { useState } from "react";
import { X } from "lucide-react";
import * as Y from "yjs";

const activities = [
  {
    title: "Retrospectiva",
    prompts: [
      "O que vale manter?",
      "O que precisa mudar?",
      "O que vamos experimentar?",
    ],
  },
  {
    title: "Tomada de decisão",
    prompts: [
      "Que tensão queremos resolver?",
      "Qual é a proposta?",
      "Que objeções ainda existem?",
    ],
  },
  {
    title: "Pesquisa de campo",
    prompts: [
      "O que observamos?",
      "Que hipóteses surgiram?",
      "Como podemos testá-las?",
    ],
  },
] as const;

export function WorkshopStarter({
  doc,
  commit,
  frame,
}: {
  doc: Y.Doc;
  commit: (fn: () => void) => void;
  frame: () => void;
}) {
  const [hidden, hide] = useState(false);
  if (hidden) return null;
  function start(prompts: readonly string[]) {
    const cards = doc.getMap<Y.Map<unknown>>("cards");
    if (cards.size || doc.getMap("shapes").size) return;
    commit(() =>
      prompts.forEach((prompt, col) => {
        const card = new Y.Map<unknown>();
        card.set("x", 32 + col * 276);
        card.set("y", 32);
        card.set("body", new Y.Text(prompt));
        card.set("color", ["mint", "rose", "sky"][col]);
        cards.set(crypto.randomUUID(), card);
      }),
    );
    frame();
  }
  return (
    <aside
      className="mare-starter"
      aria-label="Modelos de oficina"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <header>
        <strong>Começar com uma pergunta</strong>
        <button aria-label="Fechar modelos" onClick={() => hide(true)}>
          <X size={16} />
        </button>
      </header>
      {activities.map(({ title, prompts }) => (
        <button key={title} onClick={() => start(prompts)}>
          <span aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          <span>
            <strong>{title}</strong>
            <small>{prompts[0]}</small>
          </span>
        </button>
      ))}
    </aside>
  );
}
