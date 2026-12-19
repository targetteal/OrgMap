import { useLayoutEffect, useRef, useState } from "react";
import type { DrawingCopy } from "./BoardFreeroRecovery";
import { LockKeyhole, History, PencilLine, Trash2, Plus } from "lucide-react";

export function SaveDrawingVersion({
  cancel,
  save,
}: {
  cancel: () => void;
  save: (name: string) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState("");
  useLayoutEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      className="bf-decision"
      aria-label="Salvar versão local"
      ref={ref}
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={(e) => {
        e.preventDefault();
        e.stopPropagation();
        cancel();
      }}
    >
      <div>
        <LockKeyhole size={16} />
        Só você
      </div>
      <h2>Salvar versão local</h2>
      <p>
        Você poderá abrir esta versão ao voltar ao desenho neste navegador, por
        até 7 dias na mesma sessão. Para guardar por mais tempo, baixe uma
        cópia.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) save(name.trim());
        }}
      >
        <label>
          Nome da versão
          <input
            autoFocus
            required
            maxLength={80}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Antes da votação"
          />
        </label>
        <footer>
          <button type="button" onClick={cancel}>
            Cancelar
          </button>
          <button disabled={!name.trim()}>Salvar versão</button>
        </footer>
      </form>
    </dialog>
  );
}

const timestamp = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});
function savedAt(row: DrawingCopy) {
  return timestamp.format(Number(row.key.split(":")[0]));
}

export function DrawingLibrary({
  copies,
  open,
  remove,
  original,
}: {
  copies: DrawingCopy[];
  open: (row: DrawingCopy) => void;
  remove: (row: DrawingCopy) => Promise<void>;
  original: () => void;
}) {
  const [target, setTarget] = useState<DrawingCopy>();
  const [deleting, setDeleting] = useState(false);
  const [failed, setFailed] = useState(false);
  const modal = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const el = modal.current;
    if (!target || !el) return;
    el.showModal();
    return () => el.close();
  }, [target]);
  async function confirm() {
    if (!target || deleting) return;
    setDeleting(true);
    try {
      await remove(target);
      setTarget(undefined);
      requestAnimationFrame(() =>
        list.current?.querySelector<HTMLButtonElement>("button")?.focus(),
      );
    } catch {
      setFailed(true);
    } finally {
      setDeleting(false);
    }
  }
  return (
    <section className="bf-recover" ref={list} aria-label="Desenhos locais">
      <h2>Retomar o desenho?</h2>
      <p>
        <LockKeyhole size={15} /> Só você, neste navegador e nesta sessão. As
        cópias ficam disponíveis por até 7 dias.
      </p>
      <ul>
        {copies.map((row) => {
          const Icon = row.name ? History : PencilLine;
          const label = row.name ?? "Rascunho automático";
          return (
            <li key={row.key}>
              <button
                type="button"
                aria-label={
                  (row.name ? "Abrir · " + row.name : "Retomar") +
                  " · " +
                  savedAt(row)
                }
                onClick={() => open(row)}
              >
                <Icon size={19} />
                <span>
                  <strong>{label}</strong>
                  <small>{savedAt(row)}</small>
                </span>
                <b>{row.name ? "Abrir" : "Retomar"}</b>
              </button>
              <button
                type="button"
                aria-label={"Apagar " + label + " · " + savedAt(row)}
                title={"Apagar " + label}
                onClick={() => {
                  setFailed(false);
                  setTarget(row);
                }}
              >
                <Trash2 size={16} />
              </button>
            </li>
          );
        })}
      </ul>
      <button type="button" onClick={original}>
        <Plus size={16} />
        Abrir original em outra cópia
      </button>
      {target && (
        <dialog
          className="bf-decision"
          aria-label="Apagar cópia local?"
          ref={modal}
          onKeyDown={(e) => e.stopPropagation()}
          onCancel={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (!deleting) setTarget(undefined);
          }}
        >
          <div>
            <Trash2 size={16} />
            {savedAt(target)}
          </div>
          <h2>Apagar cópia local?</h2>
          <p>
            Você perderá{" "}
            <strong>{target.name ?? "este rascunho automático"}</strong>. O
            quadro original e as outras cópias serão mantidos.
          </p>
          {failed && (
            <p role="alert">Não foi possível apagar. Tente de novo.</p>
          )}
          <footer>
            <button disabled={deleting} onClick={() => setTarget(undefined)}>
              Cancelar
            </button>
            <button disabled={deleting} onClick={confirm}>
              {deleting ? "Apagando…" : "Apagar cópia"}
            </button>
          </footer>
        </dialog>
      )}
    </section>
  );
}
