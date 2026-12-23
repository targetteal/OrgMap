import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpToLine,
  ArrowDownToLine,
  ArrowRightFromLine,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  CornerUpRight,
  Link2,
  MessageSquareText,
  PaintRoller,
  Presentation,
  Repeat2,
  SquarePen,
  Sparkles,
  BookOpen,
  Trash2,
  Heading1,
  Heading2,
  Heading3,
  Heading4,
  Heading5,
  Heading6,
  Type,
  CodeXml,
  List,
  ListOrdered,
  ListChecks,
  Quote,
  Lightbulb,
  ChevronDown,
  type LucideIcon,
} from "lucide-react";
import type { Editor } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import * as Y from "yjs";
import { blockColors } from "../../../../packages/content/page-block-color";
import type { FeatureContext } from "../../feature-contract";
import { service } from "./model";
import { blockAnchor } from "./PageHeadingJump";
import { canDuplicate } from "./PageMove";
import { transformOptions, transformRestriction } from "./PageTransform";

export type BlockContext = {
  editor: Editor;
  doc: Y.Doc;
  context?: FeatureContext;
  roomId?: string;
  review?: (kind: "comment" | "suggest", imagePos?: number) => void;
};
type Action = {
  label: string;
  Icon?: LucideIcon;
  run: () => void;
  group?: string;
  shortcut?: string;
  nested?: boolean;
  checked?: boolean;
  swatch?: string;
  disabled?: boolean;
};
const icons: Record<string, LucideIcon> = {
  text: Type,
  1: Heading1,
  2: Heading2,
  3: Heading3,
  4: Heading4,
  5: Heading5,
  6: Heading6,
  code: CodeXml,
  bullet: List,
  ordered: ListOrdered,
  task: ListChecks,
  quote: Quote,
  callout: Lightbulb,
  fold: ChevronDown,
};
const labels: Record<string, string> = {
  paragraph: "Texto",
  pageFold: "Seção recolhível",
  pageCallout: "Destaque",
  orderedList: "Lista numerada",
  bulletList: "Lista com marcadores",
  taskList: "Lista de tarefas",
  blockquote: "Citação",
  codeBlock: "Código",
  knowledgeCollection: "Base de dados",
  table: "Tabela",
  horizontalRule: "Divisor",
  pageImage: "Imagem",
  pageColumns: "Colunas",
  roomReference: "Referência",
  htmlEmbed: "HTML",
  pageOutline: "Sumário",
};
const normalize = (s: string) =>
  s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

export function PageBlockActions({
  editor,
  doc,
  roomId,
  context,
  review,
  target,
  transform,
  duplicate,
  move,
  execute,
  notify,
  present,
  ask,
  initialPanel,
}: BlockContext & {
  target: { doc: Editor["state"]["doc"]; index: number; count: number };
  transform: (kind: string) => void;
  duplicate: () => void;
  move: (to: number) => void;
  execute: (act: () => void) => void;
  notify: (message: string) => void;
  present: () => void;
  ask: (text: string, instruction?: string) => void;
  initialPanel?: string;
}) {
  const [panel, open] = useState(initialPanel ?? "");
  const [query, search] = useState("");
  const [history, setHistory] = useState<{ author: string; at: string }>();
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!roomId || !context) return;
    const controller = new AbortController();
    void service(context)
      .get<{ at: string | null; author: string | null }>(
        "/rooms/" + roomId + "/versions",
        controller.signal,
      )
      .then((data) => {
        if (!controller.signal.aborted && data.at)
          setHistory({
            author:
              context.members.find((m) => m.id === data.author)?.displayName ??
              "",
            at: data.at,
          });
      })
      .catch(() => {});
    return () => controller.abort();
  }, [roomId, context]);
  const { index, count, doc: tree } = target;
  const node = tree.child(index);
  const root = tree.resolve(0);
  const start = root.posAtIndex(index),
    end = root.posAtIndex(index + count);
  const title =
    count > 1
      ? count + " blocos"
      : node.type.name === "heading"
        ? "Título " + node.attrs.level
        : (labels[node.type.name] ?? "Bloco");
  const text = tree.textBetween(start, end, "\n");
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  const chars = Array.from(text).length;
  const options = transformOptions(target);
  const safe = canDuplicate(tree, index, count);
  const sub = (value: string) => {
    open(value);
    search("");
    input.current?.focus({ preventScroll: true });
    if (input.current?.parentElement) input.current.parentElement.scrollTop = 0;
  };
  const actions: Action[] = [];
  const child = (label: string, Icon: LucideIcon, group: string) =>
    actions.push({ label, Icon, group, nested: true, run: () => sub(label) });
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  const mod = mac ? "⌘" : "Ctrl+";
  const selected = Array.from({ length: count }, (_, i) =>
    tree.child(index + i),
  );
  const paint = selected.every((n) =>
    ["paragraph", "heading"].includes(n.type.name),
  );
  function color(key: string, value: string | null) {
    execute(() => {
      const tr = editor.state.tr;
      selected.forEach((n, i) =>
        tr.setNodeMarkup(root.posAtIndex(index + i), undefined, {
          ...n.attrs,
          [key]: value,
        }),
      );
      editor.view.dispatch(tr);
      editor.view.focus();
    });
  }
  if (panel === "Transformar em") {
    for (const [id, label] of options)
      actions.push({
        label,
        Icon: icons[id],
        checked: label === title,
        run: () => transform(id),
      });
  } else if (panel === "Cor") {
    for (const key of ["ink", "paper"]) {
      const group = key === "ink" ? "Texto" : "Fundo";
      for (const [id, name] of [
        ["", "Padrão"],
        ...Object.entries(blockColors),
      ]) {
        actions.push({
          label: name,
          group,
          swatch: key + "-" + id,
          checked: selected.every((n) => (n.attrs[key] ?? "") === id),
          run: () => color(key, id || null),
        });
      }
    }
  } else if (panel === "Habilidades") {
    for (const [label, instruction] of [
      ["Resumir", "Resuma os pontos principais deste trecho em três frases."],
      ["Revisar escrita", "Revise o texto abaixo, mantendo o sentido e o tom."],
      [
        "Extrair ações",
        "Liste as ações, responsáveis e prazos mencionados. Indique o que ficou em aberto.",
      ],
    ])
      actions.push({
        label,
        Icon: Sparkles,
        run: () => execute(() => ask(text, instruction)),
      });
  } else if (panel === "Mover para") {
    for (const [to, label, Icon] of [
      [0, "Início da página", ArrowUpToLine],
      [index - 1, "Subir um bloco", ArrowUp],
      [index + 1, "Descer um bloco", ArrowDown],
      [tree.childCount - count, "Fim da página", ArrowDownToLine],
    ] as const) {
      actions.push({
        label,
        Icon,
        disabled: to < 0 || to === index || to + count > tree.childCount,
        run: () => move(to),
      });
    }
    tree.forEach((n, _, i) => {
      if (i >= index && i < index + count) return;
      const to = i < index ? i : i - count;
      if (to === index) return;
      actions.push({
        label:
          "Antes de " +
          (n.textContent.trim() || labels[n.type.name] || "Bloco " + (i + 1)),
        Icon: ArrowRightFromLine,
        group: "Nesta página",
        run: () => move(to),
      });
    });
  } else {
    if (options.length) child("Transformar em", Repeat2, "format");
    if (paint) child("Cor", PaintRoller, "format");
    if (roomId && count === 1)
      actions.push({
        label: "Copiar link do bloco",
        Icon: Link2,
        group: "edit",
        shortcut: mod + (mac ? "⌃L" : "Alt+L"),
        run: () =>
          execute(() => {
            const source = doc.getXmlFragment("default").get(index);
            if (
              !(source instanceof Y.XmlElement) ||
              source.nodeName !== node.type.name
            )
              return notify("Bloco indisponível.");
            const href = new URL(
              "/knowledge/" + roomId + "#block-" + blockAnchor(source),
              location.origin,
            );
            if (!navigator.clipboard)
              return notify("Área de transferência indisponível.");
            void navigator.clipboard.writeText(href.href).then(
              () => notify("Link copiado."),
              () => notify("Não foi possível copiar o link."),
            );
          }),
      });
    if (safe)
      actions.push({
        label: "Duplicar",
        Icon: Copy,
        group: "edit",
        shortcut: mod + "D",
        run: duplicate,
      });
    if (tree.childCount > count) child("Mover para", CornerUpRight, "edit");
    if (safe)
      actions.push({
        label: "Excluir",
        Icon: Trash2,
        group: "edit",
        shortcut: "Del",
        run: () =>
          execute(() => {
            editor.view.dispatch(
              editor.state.tr.delete(start, end).scrollIntoView(),
            );
            editor.view.focus();
          }),
      });
    if (
      review &&
      count === 1 &&
      node.isTextblock &&
      node.textContent.trim() &&
      node.content.size <= 1000
    ) {
      for (const kind of ["comment", "suggest"] as const)
        actions.push({
          label: kind === "comment" ? "Comentar" : "Sugerir edições",
          Icon: kind === "comment" ? MessageSquareText : SquarePen,
          group: "review",
          shortcut:
            mod + (mac ? "⇧" : "Shift+") + (kind === "comment" ? "M" : "X"),
          run: () =>
            execute(() => {
              editor.view.dispatch(
                editor.state.tr.setSelection(
                  TextSelection.create(tree, start + 1, end - 1),
                ),
              );
              editor.view.focus();
              review(kind);
            }),
        });
    }
    if (node.textContent.trim())
      actions.push({
        label: "Apresentar daqui",
        Icon: Presentation,
        group: "present",
        run: () => execute(present),
      });
  }
  if (!panel && text.trim()) {
    actions.push({
      label: "Perguntar à IA",
      Icon: Sparkles,
      group: "ai",
      run: () => execute(() => ask(text)),
    });
    child("Habilidades", BookOpen, "ai");
  }
  const term = normalize(query);
  const visible = actions.filter((a) => normalize(a.label).includes(term));
  function keys(e: KeyboardEvent<HTMLDivElement>) {
    if (e.nativeEvent.isComposing) return;
    const buttons = Array.from(
      e.currentTarget.querySelectorAll<HTMLButtonElement>(
        "button[data-action]:enabled",
      ),
    );
    const i = buttons.indexOf(e.target as HTMLButtonElement);
    const key = e.key;
    if (key === "ArrowDown" || key === "ArrowUp") {
      e.preventDefault();
      const next =
        key === "ArrowDown" ? i + 1 : i < 0 ? buttons.length - 1 : i - 1;
      (buttons[next] ?? input.current)?.focus();
      return;
    }
    if (((key === "ArrowLeft" && i >= 0) || key === "Escape") && panel) {
      e.preventDefault();
      sub("");
      return;
    }
    if (
      key === "ArrowRight" &&
      i >= 0 &&
      buttons[i].hasAttribute("data-nested")
    ) {
      e.preventDefault();
      buttons[i].click();
      return;
    }
    if (key === "Enter" && e.target === input.current) {
      e.preventDefault();
      buttons[0]?.click();
      return;
    }
    if (panel) return;
    const cmd = e.metaKey || e.ctrlKey;
    const action =
      key === "Delete" && (!query || i >= 0)
        ? "Excluir"
        : cmd && key.toLowerCase() === "d"
          ? "Duplicar"
          : cmd && key.toLowerCase() === "l" && (mac ? e.ctrlKey : e.altKey)
            ? "Copiar link do bloco"
            : cmd && e.shiftKey && key.toLowerCase() === "m"
              ? "Comentar"
              : cmd && e.shiftKey && key.toLowerCase() === "x"
                ? "Sugerir edições"
                : "";
    const hit = actions.find((a) => a.label === action);
    if (hit) {
      e.preventDefault();
      hit.run();
    }
  }
  return (
    <div className="pg-body" onKeyDown={keys} data-submenu={panel || undefined}>
      <input
        ref={input}
        aria-label="Buscar ações"
        placeholder={panel ? "Buscar…" : "Buscar ações…"}
        value={query}
        onChange={(e) => search(e.target.value)}
      />
      {panel ? (
        <button className="pg-back" onClick={() => sub("")}>
          <ChevronLeft />
          {panel}
        </button>
      ) : (
        <strong>{title}</strong>
      )}
      {visible.map(
        (
          {
            label,
            Icon,
            run,
            group,
            nested,
            checked,
            shortcut,
            swatch,
            disabled,
          },
          i,
        ) => (
          <div key={i + "-" + label} className="pg-entry">
            {i > 0 && group !== visible[i - 1].group && <hr />}
            {panel && group && group !== visible[i - 1]?.group && (
              <small>{group}</small>
            )}
            <button
              type="button"
              data-action=""
              data-nested={nested || undefined}
              disabled={disabled}
              onClick={run}
              title={label}
            >
              {Icon && <Icon />}
              {swatch && (
                <span
                  aria-hidden="true"
                  className="pg-swatch"
                  data-ink={
                    swatch.startsWith("ink-") ? swatch.slice(4) : undefined
                  }
                  data-paper={
                    swatch.startsWith("paper-") ? swatch.slice(6) : undefined
                  }
                >
                  A
                </span>
              )}
              <span className="pg-label">{label}</span>
              {nested ? (
                <ChevronRight className="pg-end" />
              ) : checked ? (
                <Check className="pg-end" />
              ) : shortcut ? (
                <kbd>{shortcut}</kbd>
              ) : null}
            </button>
          </div>
        ),
      )}
      {!visible.length && <small>Nenhuma ação encontrada.</small>}
      {!panel && !term && (
        <footer>
          {!options.length && <div>{transformRestriction(target)}</div>}
          {!safe && <div>Gerencie a base nas opções da vista.</div>}
          {history && (
            <>
              <b>Última edição da página</b>
              {history.author && (
                <div className="pg-author">
                  <span>{history.author[0]}</span>
                  {history.author}
                </div>
              )}
              <div>
                {new Date(history.at).toLocaleString("pt-BR", {
                  dateStyle: "medium",
                  timeStyle: "short",
                })}
              </div>
            </>
          )}
          {chars > 0 && (
            <div>
              {words} {words === 1 ? "palavra" : "palavras"}, {chars}{" "}
              {chars === 1 ? "caractere" : "caracteres"}
            </div>
          )}
        </footer>
      )}
    </div>
  );
}
