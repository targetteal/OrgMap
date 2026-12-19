import { useRef, useState } from "react";
import { Upload } from "lucide-react";
import type { Doc } from "yjs";
import { place, project } from "./projection";

export function BoardImport({
  doc,
  commit,
}: {
  doc: Doc;
  commit: (f: () => void) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, report] = useState(""),
    [data, set] = useState<ReturnType<typeof project>>();
  const input = useRef<HTMLInputElement>(null),
    revision = useRef(0);
  async function read(file?: File) {
    const key = ++revision.current;
    report("");
    set(undefined);
    if (!file) return;
    try {
      if (file.size > 4000000)
        throw Error("Escolha um arquivo JSON de até 4 MB.");
      const result = project(JSON.parse(await file.text()));
      if (key === revision.current) set(result);
    } catch (e) {
      if (key === revision.current)
        report(
          e instanceof SyntaxError
            ? "Arquivo JSON inválido."
            : (e as Error).message,
        );
    }
  }
  return (
    <>
      <button
        title="Importar mapa"
        aria-label="Importar mapa"
        onClick={() => {
          if (input.current) input.current.value = "";
          void read();
          dialog.current?.showModal();
        }}
      >
        <Upload size={16} />
      </button>
      <dialog
        ref={dialog}
        aria-label="Importar mapa"
        onKeyDown={(e) => e.stopPropagation()}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (data)
              try {
                place(doc, data, commit);
                dialog.current?.close();
              } catch (e) {
                report((e as Error).message);
              }
          }}
        >
          <h2>Trazer um mapa para o quadro</h2>
          <p>
            Selecione um JSON do HexaMap ou da Trama. O arquivo original fica
            neste dispositivo.
          </p>
          <input
            ref={input}
            aria-label="Arquivo do mapa"
            type="file"
            accept=".json,application/json"
            onChange={(e) => void read(e.target.files?.[0])}
          />
          {data && (
            <>
              <strong>
                {data.source} · {data.entries.length} notas ·{" "}
                {data.links.length} conexões
              </strong>
              <p>
                {data.entries
                  .slice(0, 4)
                  .map((e) => e.label)
                  .join(" · ")}
                {data.entries.length > 4 ? "…" : ""}
              </p>
              <p>
                Quem acessa o quadro verá os títulos e as setas.{" "}
                {data.source === "Trama"
                  ? "Sinais causais, ciclos e apresentações"
                  : "Coordenadas, pertencimentos e textos detalhados"}{" "}
                ficam no mapa original. A cópia é independente.
              </p>
            </>
          )}
          {error && <p role="alert">{error}</p>}
          <button className="co-primary" disabled={!data}>
            Adicionar ao quadro
          </button>
          <button type="button" onClick={() => dialog.current?.close()}>
            Cancelar
          </button>
        </form>
      </dialog>
    </>
  );
}
