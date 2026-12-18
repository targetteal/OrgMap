import type { Editor, Range } from "@tiptap/core";
import { useContext, useLayoutEffect, useRef, useState } from "react";
import { FilePlus2, LockKeyhole, UsersRound } from "lucide-react";
import { RecordContext } from "./RecordContext";
import { service } from "./model";
import { referenceNode } from "./reference";
import "./Subpage.css";

type Request = { range: Range; command: string; key: string };
const launch = new WeakMap<Editor, (range: Range) => void>();
export function startSubpage(editor: Editor, range: Range) {
  const start = launch.get(editor);
  if (!start) return false;
  start(range);
  return true;
}

export function Subpage({
  editor,
  refresh,
}: {
  editor: Editor;
  refresh?: () => void;
}) {
  const scope = useContext(RecordContext);
  const parent = scope?.rooms.find(
    (r) => r.id === scope.roomId && r.kind === "page",
  );
  const locked = useRef(parent?.locked);
  locked.current = parent?.locked;
  const [request, set] = useState<Request>();
  const [title, change] = useState("");
  const [busy, saving] = useState(false);
  const [error, report] = useState("");
  const modal = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    if (!parent || parent.locked) return;
    launch.set(editor, (range) => {
      const command = editor.state.doc.textBetween(range.from, range.to);
      set({ range: { ...range }, command, key: crypto.randomUUID() });
      change("");
      report("");
    });
    return () => {
      launch.delete(editor);
    };
  }, [editor, parent?.id, parent?.locked]);
  useLayoutEffect(() => {
    if (!request) return;
    const dialog = modal.current!;
    if (!parent?.locked) {
      dialog.showModal();
      dialog.querySelector("input")?.focus();
    }
    const map = ({ transaction }: { transaction: Editor["state"]["tr"] }) => {
      if (!transaction.docChanged) return;
      const r = request.range;
      r.from = transaction.mapping.map(r.from, 1);
      r.to = transaction.mapping.map(r.to, -1);
    };
    editor.on("transaction", map);
    return () => {
      editor.off("transaction", map);
      dialog.close();
    };
  }, [request, editor, parent?.locked]);
  if (!parent || !scope || !request) return null;
  const { context } = scope;
  const Audience = parent.personal ? LockKeyhole : UsersRound;
  function valid(req: Request) {
    const { from, to } = req.range;
    return (
      !locked.current &&
      !editor.isDestroyed &&
      to > from &&
      to <= editor.state.doc.content.size &&
      editor.state.doc.textBetween(from, to) === req.command
    );
  }
  function cancel() {
    if (busy) return;
    modal.current?.close();
    if (request && valid(request) && request.command.startsWith("/") && editor.isEditable)
      editor.chain().deleteRange({ ...request.range }).focus().run();
    set(undefined);
  }
  async function create(req: Request) {
    if (busy || !parent || !title.trim()) return;
    if (!valid(req)) {
      report("O texto mudou. Feche e escolha o ponto de inserção novamente.");
      return;
    }
    saving(true);
    report("");
    try {
      const child = await service(context).post(
        "/rooms",
        {
          kind: "page",
          parentId: parent.id,
          personal: !!parent.personal,
          circleId: parent.circleId ?? null,
          title: title.trim(),
        },
        req.key,
      );
      refresh?.();
      if (
        !valid(req) ||
        !editor
          .chain()
          .deleteRange(req.range)
          .insertContent([
            { type: referenceNode, attrs: { roomId: child.id } },
            { type: "paragraph" },
          ])
          .run()
      ) {
        report(
          "Página criada na biblioteca. O bloco mudou. Use /referência para inserir a página aqui.",
        );
        return;
      }
      modal.current?.close();
      set(undefined);
      // Restore the selection in the trailing paragraph synchronously. A
      // delayed focus could otherwise race the first typed character.
      if (!editor.isDestroyed) editor.view.focus();
    } catch {
      report(
        "Não foi possível confirmar a criação. Confira a conexão e tente novamente.",
      );
    } finally {
      saving(false);
    }
  }
  return (
    <dialog
      ref={modal}
      className="sp-create"
      aria-label="Criar subpágina"
      onCancel={(e) => {
        e.preventDefault();
        cancel();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void create(request);
        }}
      >
        <h2>
          <FilePlus2 size={20} />
          Nova subpágina
        </h2>
        <p>
          <Audience size={15} />
          {parent.personal ? "Pessoal" : "Organização"} · {parent.title}
        </p>
        <label>
          Título da subpágina
          <input
            value={title}
            disabled={busy}
            maxLength={200}
            placeholder="Ex. Diagnóstico"
            onChange={(e) => {
              change(e.target.value);
              if (error) {
                request.key = crypto.randomUUID();
                report("");
              }
            }}
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <footer>
          <button type="button" disabled={busy} onClick={cancel}>
            Cancelar
          </button>
          <button type="submit" disabled={busy || !title.trim()}>
            {busy ? "Criando…" : "Criar e inserir"}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
