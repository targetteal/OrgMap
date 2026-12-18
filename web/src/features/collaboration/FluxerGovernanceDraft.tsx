import { X } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { FeatureContext } from "../../feature-contract";
import { prepareMessageDraft } from "../../proposal-handoff";
import { circles } from "./Placement";

type Source = { text: string; href: string };

export function FluxerGovernanceDraft({ context, link, defaultCircle, preferred, close }: {
  context: FeatureContext;
  link: string;
  defaultCircle?: string | null;
  preferred?: "tensions" | "proposals";
  close: () => void;
}) {
  const title = useId();
  const modal = useRef<HTMLDialogElement>(null);
  const [source, setSource] = useState<Source>();
  const [failed, fail] = useState(false);
  const available = circles(context);
  const [circle, choose] = useState(defaultCircle ?? context.bootstrap.rootCircleId ?? "");
  const destination = available.some((item) => item.entityId === circle) ? circle : "";
  const { api, organizationId } = context;
  const [roomPath, query] = link.split("?");
  const message = new URLSearchParams(query).get("fluxerMessage");
  const roomId = roomPath.split("/").at(-1);
  const path = "/organizations/" + organizationId + "/collaboration/rooms/" + roomId + "/fluxer-source/" + message;
  useLayoutEffect(() => {
    const node = modal.current!;
    node.showModal();
    return () => node.close();
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    void api<Source>(path,{signal:controller.signal}).then(({data})=>{
      if (!controller.signal.aborted) {
        if (data.href === link) setSource(data);
        else fail(true);
      }
    }).catch(()=>{
      if (!controller.signal.aborted) fail(true);
    });
    return () => controller.abort();
  }, [api, link, path]);
  function prepare(section:"proposals"|"tensions") {
    if (!source || !destination) return;
    // The destination resolves the source independently under current access.
    context.navigate(prepareMessageDraft(section, link, destination));
    close();
  }
  return (
    <dialog ref={modal} aria-labelledby={title} className="fluxer-picker fluxer-directory fluxer-governance-draft"
      onCancel={(event) => { event.preventDefault(); close(); }}>
      <section>
        <div>
          <h2 id={title}>Preparar na governança</h2>
          <button type="button" aria-label="Fechar" onClick={close}><X size={18} /></button>
        </div>
        {!source ? <p role={failed ? "alert" : "status"}>{failed ? "Não foi possível ler a mensagem de origem." : "Verificando acesso à mensagem…"}</p> : <>
          <blockquote>{source.text}</blockquote>
          <p>O formulário recebe o link da mensagem. A leitura continua sujeita ao acesso ao canal.</p>
          <label className="fluxer-directory-circle">
            Círculo
            <select value={destination} onChange={(event) => choose(event.target.value)}>
              <option value="">Selecione o círculo</option>
              {available.map((item)=><option key={item.entityId} value={item.entityId}>{item.name}</option>)}
            </select>
          </label>
          <footer>
            {preferred !== "proposals" && <button type="button" disabled={!destination} onClick={() => prepare("tensions")}>Preparar tensão</button>}
            {preferred !== "tensions" && <button type="button" disabled={!destination} onClick={() => prepare("proposals")}>Preparar proposta</button>}
          </footer>
        </>}
      </section>
    </dialog>
  );
}
