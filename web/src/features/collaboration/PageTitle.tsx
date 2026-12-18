import { useLayoutEffect, useRef, useState } from "react";
import { Pencil } from "lucide-react";
import type { FeatureContext } from "../../feature-contract";
import { service, canManageRoom, type Room } from "./model";
import "./PageTitle.css";

type Edit = { expected: string; draft: string };

export function PageTitle({
  c,
  room,
  refresh,
}: {
  c: FeatureContext;
  room: Room;
  refresh: () => void;
}) {
  const [edit, set] = useState<Edit>();
  const [busy, saving] = useState(false);
  const [error, report] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const allowed = canManageRoom(c, room);
  const title = edit?.draft.trim() ?? "";
  const stale = edit && room.title !== edit.expected;
  useLayoutEffect(() => {
    const input = field.current;
    if (!input) return;
    const fit = () => {
      input.style.height = "auto";
      input.style.height = input.scrollHeight + "px";
    };
    fit();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(fit);
    observer.observe(input.parentElement!);
    return () => observer.disconnect();
  }, [edit?.draft]);
  useLayoutEffect(() => {
    if (edit) field.current?.select();
  }, [!!edit]);
  function close() {
    set(undefined);
    report("");
    requestAnimationFrame(() =>
      trigger.current?.focus({ preventScroll: true }),
    );
  }
  async function submit() {
    if (!edit || !allowed || busy || stale || !title || [...title].length > 200)
      return;
    if (title === room.title) return close();
    saving(true);
    report("");
    try {
      await service(c).post("/rooms/" + room.id + "/rename", {
        title,
        expectedTitle: edit.expected,
      });
      refresh();
      close();
    } catch (e) {
      if ((e as { code?: string })?.code === "VERSION_CONFLICT") {
        report("O título mudou. Atualizando a página…");
        refresh();
      } else {
        report(
          "Não foi possível confirmar a alteração. Confira a conexão e tente novamente.",
        );
      }
    } finally {
      saving(false);
    }
  }
  if (!allowed || !edit)
    return (
      <h1 className="co-doc-heading">
        {allowed ? (
          <button
            type="button"
            ref={trigger}
            aria-label={"Renomear página “" + room.title + "”"}
            onClick={() => set({ expected: room.title, draft: room.title })}
          >
            {room.title}
            <Pencil aria-hidden="true" size={16} />
          </button>
        ) : (
          room.title
        )}
      </h1>
    );
  return (
    <form
      className="co-doc-heading-editor"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.nativeEvent.isComposing) {
          e.preventDefault();
          e.stopPropagation();
          if (!busy) close();
        }
      }}
    >
      <textarea
        ref={field}
        rows={1}
        aria-label="Título da página"
        readOnly={busy}
        value={edit.draft}
        onChange={(e) => {
          report("");
          set({ ...edit, draft: e.target.value.replace(/[\r\n]+/g, " ") });
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) {
            e.preventDefault();
            void submit();
          }
        }}
      />
      {stale ? (
        <p role="alert">
          O título mudou para <strong>{room.title}</strong>. Seu texto continua
          acima.
        </p>
      ) : error ? (
        <p role="alert">{error}</p>
      ) : [...title].length > 200 ? (
        <p role="alert">Use até 200 caracteres.</p>
      ) : null}
      <div>
        <button type="button" disabled={busy} onClick={close}>
          {stale ? "Usar título atual" : "Cancelar"}
        </button>
        {stale ? (
          <button
            type="button"
            disabled={busy}
            key="review"
            onClick={(event) => {
              event.preventDefault();
              report("");
              set({ ...edit, expected: room.title });
              field.current?.focus();
            }}
          >
            Revisar meu texto
          </button>
        ) : (
          <button
            type="submit"
            disabled={busy || !title || [...title].length > 200}
          >
            {busy ? "Salvando…" : "Salvar título"}
          </button>
        )}
      </div>
    </form>
  );
}
