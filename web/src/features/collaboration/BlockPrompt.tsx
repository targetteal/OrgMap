import { useLayoutEffect, useRef, useState } from "react";
import { Sparkles, X } from "lucide-react";

export function BlockPrompt({
  source,
  image,
  instruction,
  close,
}: {
  source: string;
  image: boolean;
  instruction?: string;
  close: () => void;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [notice, report] = useState("");
  const [ready, available] = useState(false);
  useLayoutEffect(() => {
    function check() {
      available(
        !window.dispatchEvent(
          new window.Event("lume:block-ready", { cancelable: true }),
        ),
      );
    }
    check();
    window.addEventListener("focus", check);
    return () => window.removeEventListener("focus", check);
  }, []);
  const [prompt, write] = useState(
    (instruction ??
      (image
        ? "Sugira três legendas curtas para esta imagem com base na descrição abaixo."
        : "Revise o texto abaixo, mantendo o sentido e o tom.")) +
      "\n\n" +
      source.slice(0, 2650),
  );
  useLayoutEffect(() => {
    dialog.current?.showModal();
    field.current?.focus();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="pg-prompt"
      aria-label="Perguntar à IA"
      onClose={close}
    >
      <header>
        <Sparkles size={16} />
        <strong>Perguntar à IA</strong>
        <button aria-label="Fechar" onClick={() => dialog.current?.close()}>
          <X size={16} />
        </button>
      </header>
      <p>
        {image
          ? "Somente a legenda e o texto alternativo entram na pergunta. Descreva a imagem se precisar."
          : "Revise o trecho e a instrução antes de levar a pergunta à Lume."}
      </p>
      <textarea
        ref={field}
        maxLength={3000}
        aria-label="Pergunta"
        value={prompt}
        onChange={(e) => write(e.target.value)}
      />
      <output>
        {notice ||
          (!ready
            ? "A Lume está indisponível ou ocupada. Você pode copiar a pergunta."
            : "")}
      </output>
      <footer>
        <button
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(prompt);
              report("Pergunta copiada.");
            } catch {
              field.current?.select();
              report("Copie o texto selecionado.");
            }
          }}
        >
          Copiar pergunta
        </button>
        {ready && (
          <button
            disabled={!prompt.trim()}
            onClick={() => {
              const request = new window.CustomEvent("lume:block", {
                cancelable: true,
                detail: prompt,
              });
              window.dispatchEvent(request);
              if (request.defaultPrevented) dialog.current?.close();
              else
                report(
                  "Lume indisponível ou com rascunho em andamento. Você pode copiar a pergunta.",
                );
            }}
          >
            Abrir na Lume
          </button>
        )}
      </footer>
    </dialog>
  );
}
