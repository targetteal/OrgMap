import { useEffect, useRef, useState } from "react";
import * as Y from "yjs";
import type { FeatureContext } from "../../feature-contract";
import { overflowCount, planOverflow } from "./CollectionRecovery";
import { encode, hydrate, service, type Detail } from "./model";

export function CollectionRescue({
  doc,
  roomId,
  c,
  retry,
}: {
  doc: Y.Doc;
  roomId: string;
  c: FeatureContext;
  retry: () => void;
}) {
  const [count, setCount] = useState(() => overflowCount(doc));
  const [plan, setPlan] = useState<
    ReturnType<typeof planOverflow> & { revision: string }
  >();
  const [busy, working] = useState(false);
  const [error, report] = useState("");
  const mounted = useRef(false);
  const modal = useRef<HTMLDialogElement>(null);
  const attempt = useRef(0);
  useEffect(() => {
    mounted.current = true;
    const changed = () => {
      setCount(overflowCount(doc));
      attempt.current++;
      setPlan(undefined);
    };
    doc.on("update", changed);
    return () => {
      mounted.current = false;
      doc.off("update", changed);
    };
  }, [doc]);
  useEffect(() => {
    if (plan) modal.current?.showModal();
  }, [plan]);
  const path = "/rooms/" + roomId;
  async function prepare() {
    const request = ++attempt.current;
    working(true);
    report("");
    const server = new Y.Doc();
    try {
      const latest = await service(c).get<Detail>(path);
      if (!mounted.current || request !== attempt.current) return;
      if (!latest.revision) throw Error("Versão indisponível.");
      hydrate(server, latest.updates);
      setPlan({ ...planOverflow(doc, server), revision: latest.revision });
    } catch (e) {
      report(
        e instanceof Error && !("code" in e)
          ? e.message
          : "Não foi possível conferir a página. Tente novamente.",
      );
    } finally {
      server.destroy();
      working(false);
    }
  }
  async function confirm() {
    if (!plan || busy) return;
    working(true);
    report("");
    try {
      await c.api(
        "/organizations/" +
          c.organizationId +
          "/collaboration" +
          path +
          "/updates",
        {
          method: "POST",
          key: crypto.randomUUID(),
          expectedSessionCsrf: c.session.csrfToken,
          body: {
            memberId: c.bootstrap.membership.id,
            expectedRevision: plan.revision,
            update: encode(plan.update),
          },
        },
      );
      if (!mounted.current) return;
      Y.applyUpdate(doc, plan.snapshot, "remote");
      // Keep the original keys and journal until every pending batch is acknowledged.
      // Their structs already exist in the repaired snapshot, making replays no-ops.
      retry();
    } catch {
      report(
        "A separação não foi confirmada. Confira a versão atual e tente novamente.",
      );
    } finally {
      working(false);
      setPlan(undefined);
    }
  }
  if (!count) return null;
  return (
    <section className="co-draft-notice cr-warning">
      <div>
        <strong>Itens acima da capacidade</strong>
        <span>
          {error ||
            "Confira quais itens ainda não foram sincronizados e separe-os em uma nova base de dados."}
        </span>
      </div>
      <button className="co-primary" disabled={busy} onClick={prepare}>
        {busy ? "Conferindo…" : "Revisar itens pendentes"}
      </button>
      {plan && (
        <dialog
          className="cr-modal"
          ref={modal}
          aria-label="Separar itens pendentes"
          onCancel={(e) => {
            e.preventDefault();
            if (!busy) setPlan(undefined);
          }}
        >
          <h2>Separar itens pendentes</h2>
          <p>
            Os itens abaixo vão para uma nova base de dados no fim da página. Os
            registros confirmados permanecem na base de dados original.
          </p>
          <ul>
            {plan.moved.map((name, i) => (
              <li key={i}>{name}</li>
            ))}
          </ul>
          <p>
            As propriedades serão copiadas. Vínculos entre bases de dados ficarão
            indisponíveis. A confirmação também sincroniza as outras edições
            deste rascunho.
          </p>
          <footer>
            <button disabled={busy} onClick={() => setPlan(undefined)}>
              Cancelar
            </button>
            <button disabled={busy} className="co-primary" onClick={confirm}>
              Separar e sincronizar
            </button>
          </footer>
        </dialog>
      )}
    </section>
  );
}
