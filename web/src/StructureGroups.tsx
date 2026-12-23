import { useRef, useState } from "react";
import { Link2, Plus, X } from "lucide-react";
import type { FeatureContext } from "./feature-contract";
import { errorMessage } from "./api";
import { showDecision } from "./features/formal/Decisions";
import { governanceVocabulary } from "./governance-vocabulary";

export function StructureGroups({ context, selected, refreshMap }: { context: FeatureContext; selected?: string; refreshMap?: () => Promise<void> }) {
  const { bootstrap, structure, organizationId } = context;
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");
  const [parent, setParent] = useState(bootstrap.rootCircleId ?? "");
  const [error, setError] = useState("");
  const [last, setLast] = useState<{id: string; name: string}>();
  const submission = useRef<{value: string; key: string} | undefined>(undefined);
  const input = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const groups = structure.nodes.filter(node => node.kind === "CIRCLE");
  const root = bootstrap.rootCircleId ?? "";
  const close = () => {
    if (busy) return;
    setOpen(false);
    trigger.current?.focus();
  };
  function toggle() {
    if (open) return close();
    if (!name && !last) setParent(selected ?? root);
    setOpen(true);
  }
  async function add() {
    if (busy || !name.trim()) return;
    const value = JSON.stringify([organizationId, parent, name.trim()]);
    if (submission.current?.value !== value) submission.current = { value, key: crypto.randomUUID() };
    setBusy(true);
    setError("");
    try {
      const response = await context.api<{circle: {id: string; name: string}}>(
        "/organizations/" + organizationId + "/circles",
        {method: "POST", key: submission.current.key, body: { mode: "DIRECT", parentCircleId: parent, name: name.trim() }},
      );
      submission.current = undefined;
      setLast(response.data.circle);
      setName("");
      if (refreshMap) {
        try { await refreshMap(); }
        catch { setError("Grupo salvo. Recarregue a página para atualizar o mapa."); }
      } else context.refresh();
      input.current?.focus();
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusy(false);
    }
  }
  return <>
    <button ref={trigger} type="button" className="sx-add-group" aria-expanded={open} aria-label="Adicionar grupo"
      title="Adicionar grupo" onClick={toggle}><Plus size={16} /><span>Grupo</span></button>
    {open && <form className="sx-group-editor" aria-label="Adicionar grupo" onSubmit={e => { e.preventDefault(); void add(); }}
      onKeyDown={e => {if (e.key === "Escape") {e.stopPropagation(); close();}}}>
      <header><strong>Adicionar grupo</strong>
        <button type="button" aria-label="Fechar criação de grupo" disabled={busy} onClick={close}><X size={17}/></button>
      </header>
      <p>Uma assembleia, um conselho ou uma equipe aparece como {governanceVocabulary(bootstrap).circle.toLocaleLowerCase("pt-BR")} no mapa. Você pode ligar os grupos depois.</p>
      <label>Nome do grupo<input ref={input} autoFocus required maxLength={180} readOnly={busy}
        placeholder="Ex. Conselho fiscal" value={name} onChange={e => {setName(e.target.value); setError("");}} /></label>
      <label>Faz parte de
        <select value={parent} disabled={busy} onChange={e => setParent(e.target.value)}>
          {groups.map(group => <option key={group.entityId} value={group.entityId}>
            {group.entityId === root ? group.name + " · organização" : group.name}
          </option>)}
        </select>
      </label>
      <p>Essa escolha indica onde o grupo fica no mapa. Não cria uma chefia.</p>
      {error && <p role="alert">{error}</p>}
      <button className="primary" type="submit" disabled={busy || !name.trim()}>Adicionar ao mapa</button>
      {last && <footer>
        <p role="status"><strong>{last.name}</strong> foi adicionado. Você pode criar outro grupo aqui.</p>
        {(bootstrap.membership.orgRole === "OWNER" || bootstrap.capabilities["settings.manage"]) && groups.length > 2 &&
          <button type="button" disabled={busy} onClick={() => {close();showDecision({scope:last.id,view:"link"});}}>
            <Link2 size={16}/> Relacionar grupos
          </button>}
      </footer>}
    </form>}
  </>;
}
