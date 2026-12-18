import { Archive, ChevronRight, Hash, Search, X } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { FeatureContext } from "../../feature-contract";
import { verifiedViewer } from "./FluxerSession";
import { circles } from "./Placement";
import type { Catalog } from "./model";

export function FluxerDirectory({
  context, viewer, routes, filter, onFilter, close, open,
}: {
  context: FeatureContext;
  viewer: string;
  routes: Record<string, string>;
  filter: string;
  onFilter: (circle: string) => void;
  close: () => void;
  open: (route: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [data, setData] = useState<Catalog>();
  const [failed, setFailed] = useState(false);
  const [archived, showArchived] = useState(false);
  const [query, search] = useState("");
  const { api, organizationId, bootstrap } = context;
  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    void api<Catalog>("/organizations/" + organizationId + "/collaboration", {
      signal: controller.signal,
    }).then(({data}) => {
      if (controller.signal.aborted) return;
      if (verifiedViewer(data) === viewer) setData(data);
      else setFailed(true);
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, [api, bootstrap.authorizationRevision, organizationId, viewer]);
  const visibleCircles = circles(context);
  const circle = visibleCircles.some((item) => item.entityId === filter) ? filter : "";
  const matches = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const term = matches(query.trim());
  const archive = data?.archived ?? [];
  const current = data?.rooms.filter((room) =>
    !!routes[room.id] && data.fluxerRoutes?.[room.id] === routes[room.id]) ?? [];
  const listed = (archived ? archive : current).filter((room) => room.kind === "channel" &&
    (!circle || room.circleId === circle) && matches(room.title).includes(term));
  const loading = !failed && !data;
  return (
    <dialog ref={dialog} className="fluxer-picker fluxer-directory" aria-labelledby={title}
      onCancel={(event) => { event.preventDefault(); close(); }}
      onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
      <section>
        <div>
          <h2 id={title}>Explorar canais</h2>
          <button type="button" aria-label="Fechar" onClick={close}><X size={18} /></button>
        </div>
        <div className="fluxer-filters" role="group" aria-label="Situação dos canais">
          <button type="button" aria-pressed={!archived} onClick={() => showArchived(false)}>Vinculados</button>
          <button type="button" aria-pressed={archived} onClick={() => showArchived(true)}>Arquivados</button>
        </div>
        <label>
          <Search size={18} aria-hidden />
          <input autoFocus aria-label="Buscar canais" placeholder="Buscar canais"
            value={query} onChange={(event) => search(event.target.value)} />
        </label>
        <label className="fluxer-directory-circle">
          Círculo
          <select value={circle} onChange={(event) => onFilter(event.target.value)}>
            <option value="">Todos os círculos</option>
            {visibleCircles.map((item) => <option key={item.entityId} value={item.entityId}>{item.name}</option>)}
          </select>
        </label>
        {!!listed.length && <ul aria-label={archived ? "Canais arquivados" : "Canais vinculados"}>
          {listed.map((room) => (
            <li key={room.id}>
              {archived ? <span className="fluxer-directory-item"><Archive size={17} aria-hidden />{room.title}</span>
                : <button type="button" onClick={() => open(routes[room.id])}>
                    <Hash size={17} aria-hidden /><span>{room.title}</span><ChevronRight size={17} aria-hidden />
                  </button>}
            </li>
          ))}
        </ul>}
        {loading && <p role="status">Carregando canais…</p>}
        {failed && <p role="alert">Não foi possível confirmar o acesso aos canais.</p>}
        {data && !listed.length && <p role="status">{archived ? "Nenhum canal arquivado." : "Nenhum canal vinculado."}</p>}
      </section>
    </dialog>
  );
}
