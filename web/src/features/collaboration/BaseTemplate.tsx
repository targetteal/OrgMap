import { useEffect, useRef, useState } from "react";
import { Copy, LockKeyhole } from "lucide-react";
import type { FeatureContext } from "../../feature-contract";
import type { BaseBlock } from "../../../../packages/content/base-site";
import {
  copyTemplate,
  prepareTemplate,
  readTemplate,
} from "./BaseTemplateData";
import "./PageStudio.css";
import "./BaseTemplate.css";

function Preview({ block: b }: { block: BaseBlock }) {
  if (b.kind === "image")
    return (
      <figure
        style={{
          width: b.width + "%",
          marginLeft: b.align === "left" ? 0 : "auto",
          marginRight: b.align === "right" ? 0 : "auto",
        }}
      >
        <img src={b.src} alt={b.alt} />
        {b.caption && <figcaption>{b.caption}</figcaption>}
      </figure>
    );
  if (b.kind === "table")
    return (
      <>
        {b.title && <h2>{b.title}</h2>}
        <div className="bt-grid">
          <table>
            <tbody>
              {b.rows.map((row, i) => (
                <tr key={i}>
                  {row.map((cell, j) =>
                    i ? (
                      <td key={j}>{cell}</td>
                    ) : (
                      <th key={j} scope="col">
                        {cell}
                      </th>
                    ),
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </>
    );
  if (b.style === "hr") return <hr />;
  if (b.style === "pre") return <pre>{b.text}</pre>;
  if (b.style === "blockquote") return <blockquote>{b.text}</blockquote>;
  if (b.style === "p") return <p>{b.text}</p>;
  return <h2 aria-level={Number(b.style[1])}>{b.text}</h2>;
}

type Plan = ReturnType<typeof prepareTemplate>;
export default function BaseTemplate({
  c,
  token,
  refresh,
}: {
  c: FeatureContext;
  token: string;
  refresh: () => Promise<void>;
}) {
  const [plan, show] = useState<Plan>();
  const [notice, say] = useState("");
  const [attempt, reload] = useState(0);
  const [busy, lock] = useState(false);
  const [conflict, preserve] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const writing = useRef(false);
  useEffect(() => {
    const request = new AbortController();
    controller.current = request;
    const signal = request.signal;
    say("");
    void readTemplate(token, signal)
      .then((source) => {
        if (!signal.aborted) show(prepareTemplate(source));
      })
      .catch(() => {
        if (!signal.aborted)
          say(
            "Não foi possível abrir este modelo. Confira se a página ainda permite cópias.",
          );
      });
    return () => request.abort();
  }, [token, attempt]);
  useEffect(
    () =>
      c.registerNavigationGuard?.(() =>
        writing.current
          ? "A cópia está em andamento. Se você sair, a página poderá ficar vazia."
          : null,
      ),
    [c.registerNavigationGuard],
  );
  async function duplicate() {
    const signal = controller.current?.signal;
    if (!signal || !plan || writing.current || conflict) return;
    lock(true);
    writing.current = true;
    say("");
    try {
      const current = await readTemplate(token, signal);
      if (signal.aborted) return;
      if (JSON.stringify(current) !== JSON.stringify(plan.source)) {
        if (plan.roomId) {
          preserve(true);
          say("O modelo mudou. A página já criada foi preservada.");
          return;
        }
        show(prepareTemplate(current));
        say("O modelo mudou. Confira a nova versão antes de duplicar.");
        return;
      }
      const id = await copyTemplate(c, plan, signal);
      if (signal.aborted) return;
      await refresh();
      writing.current = false;
      if (!signal.aborted) c.navigate("/knowledge/" + id);
    } catch (e) {
      if (signal.aborted) return;
      if ((e as { code?: string })?.code === "VERSION_CONFLICT") {
        preserve(true);
        say("A página criada já tem conteúdo. Nenhuma alteração foi feita.");
      } else
        say(
          plan.roomId
            ? "A página foi criada, mas a cópia não foi confirmada. Tente novamente na mesma página."
            : "Não foi possível confirmar a cópia. Verifique sua conexão e a disponibilidade do modelo.",
        );
    } finally {
      writing.current = false;
      if (!signal.aborted) lock(false);
    }
  }
  const snapshot = plan?.source.snapshot;
  return (
    <section className="bt-template" aria-label="Modelo de página">
      <header>
        <span>
          <LockKeyhole size={14} aria-hidden />
          Pessoal · {c.bootstrap.organization.name}
        </span>
        <button disabled={busy} onClick={() => c.navigate("/knowledge")}>
          {plan?.roomId ? "Voltar à biblioteca" : "Cancelar"}
        </button>
        {plan && !conflict && (
          <button
            className="bt-copy"
            disabled={busy}
            onClick={() => void duplicate()}
          >
            <Copy size={15} aria-hidden />
            {busy
              ? "Copiando…"
              : plan.roomId
                ? "Tentar novamente"
                : "Duplicar modelo"}
          </button>
        )}
      </header>
      <article>
        {notice && (
          <div className="bt-notice" role="alert">
            {notice}
            {!plan && (
              <button onClick={() => reload((n) => n + 1)}>
                Tentar novamente
              </button>
            )}
            {plan?.roomId && (
              <button onClick={() => c.navigate("/knowledge/" + plan.roomId)}>
                Abrir página criada
              </button>
            )}
          </div>
        )}
        {!snapshot && !notice && <p role="status">Abrindo modelo…</p>}
        {snapshot && (
          <>
            <p className="bt-help">
              A cópia será privada e terá apenas o conteúdo publicado. Você
              poderá editá-la sem alterar a página original.
            </p>
            {snapshot.cover &&
              (snapshot.cover.startsWith("data:") ? (
                <img className="bt-cover" alt="" src={snapshot.cover} />
              ) : (
                <div
                  className="bt-cover"
                  data-cover={snapshot.cover}
                  aria-hidden
                />
              ))}
            <h1>
              {snapshot.icon && snapshot.icon + " "}
              {snapshot.title}
            </h1>
            {snapshot.blocks.map((block, i) => (
              <Preview key={i} block={block} />
            ))}
          </>
        )}
      </article>
    </section>
  );
}
