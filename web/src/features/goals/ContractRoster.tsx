import { useMemo, useState, type FormEvent } from "react";
import { Network, Search, Users, X } from "lucide-react";
import {
  rosterMembers, type GoalRosterInput, type GoalSelection, type GoalSource,
} from "../../../../packages/contracts/goal-roster";
import type { ContractPlan } from "../../../../packages/contracts/goal-contracting";
import type { FeatureContext } from "../../feature-contract";
import { HelpTip } from "../formal/FieldHelp";
import { useResource } from "../formal/shared";

import { governanceVocabulary } from "../../governance-vocabulary";

const explain = {
  UNIT: "Acompanha a posição titular da unidade, mesmo quando a liderança muda.",
  POSITION: "Segue a pessoa que ocupa esta posição.",
  CIRCLE: "Inclui quem ocupa papéis diretamente neste círculo.",
  ROLE: "Inclui as pessoas que exercem este papel hoje.",
};
const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR");
const names = (row: GoalSource) => row.people.map(p => p.name).join(", ") || "Sem ocupante";
const kindId = (s: Pick<GoalSource,"kind" | "id">) => s.kind + s.id;
type Creation = GoalRosterInput & { title: string; periodId: string };

export function PlanCreator({ context, busy, periods, onCreate, tick }: {
  context: FeatureContext;
  busy: boolean;
  periods: { id: string; title: string }[];
  tick: number;
  onCreate: (body: Creation) => void;
}) {
  const terms = governanceVocabulary(context.bootstrap);
  const labels = { UNIT: terms.unit === "Unidade" ? "Liderança" : "Liderança · " + terms.unit, POSITION: terms.position, ROLE: terms.role, CIRCLE: terms.circle };
  const coordinator = context.bootstrap.membership.id;
  const remote = useResource<{ refs: GoalSource[] }>(context, "/goals/contracts/structure", tick);
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(40);
  const [peopleSearch, setPeopleSearch] = useState("");
  const [kind, setKind] = useState("");
  const [selected, setSelected] = useState<Record<string, GoalSelection["duty"]>>({});
  const [manual, setManual] = useState<Record<string, GoalSelection["duty"]>>({});
  const members = useMemo(() => context.members.filter(m => m.status === "ACTIVE" && m.memberType !== "GUEST" && m.id !== coordinator),
    [coordinator, context.members]);
  const refs = remote.data?.refs ?? [];
  const visibleMembers = members.filter(m => fold(m.displayName).includes(fold(peopleSearch.trim())));
  const titles = new Map(refs.map(row => [row.id, row.name]));
  const parent = (row: GoalSource) => (row.parentId && titles.get(row.parentId)) || "";
  const rows = refs.filter(row => selected[kindId(row)]);
  const input: GoalRosterInput = {
    participantIds: members.filter(m => manual[m.id] === "NEGOTIATE").map(m => m.id),
    reviewerIds: members.filter(m => manual[m.id] === "REVIEW").map(m => m.id),
    selections: rows.map(row => ({
      id: row.id, kind: row.kind, duty: selected[kindId(row)], memberIds: row.people.map(p => p.id),
    })),
  };
  const { reviewerIds, participantIds } = rosterMembers(input, coordinator);
  const query = fold(search.trim());
  const match = refs.filter(row => (!kind || row.kind === kind) &&
    fold([row.name, labels[row.kind], parent(row), names(row)].join(" ")).includes(query));
  const people = new Map(context.members.map(m => [m.id, m.displayName]));
  const reviewers = reviewerIds.map(id => people.get(id) ?? "Pessoa indisponível");
  const negotiations = participantIds.filter(id => id !== coordinator && !reviewerIds.includes(id));
  const invalid = rows.length !== Object.keys(selected).length
    ? "Uma função deixou de estar disponível. Remova as escolhas da estrutura e confira os participantes."
    : rows.some(row => !row.people.length) ? "Uma função ficou vaga. Atualize a escolha para prosseguir."
    : reviewerIds.includes(coordinator) ? "Você coordena este plano. Escolha uma revisão da qual não faça parte."
      : reviewerIds.length > 20 || participantIds.length > 81 ? "Divida o plano em grupos de até 20 revisores e 81 participantes."
        : !reviewerIds.length ? "Escolha pelo menos uma pessoa ou função para revisar." : "";
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || invalid) return;
    const data = new FormData(event.currentTarget);
    onCreate({ ...input, title: String(data.get("title")).trim(), periodId: String(data.get("periodId")) });
  }
  function toggle(source: boolean, id: string, duty: GoalSelection["duty"]) {
    (source ? setSelected : setManual)(previous => {
      const next = { ...previous };
      if (next[id] === duty) delete next[id];
      else next[id] = duty;
      return next;
    });
  }
  function choices(source: boolean, id: string, name: string, enabled: boolean) {
    const current = (source ? selected : manual)[id];
    return (["NEGOTIATE", "REVIEW"] as const).map(duty => {
      const label = duty === "NEGOTIATE" ? "Participa" : "Revisa";
      return <label key={duty} className="roster-toggle">
        <input type="checkbox" disabled={!enabled && !current} aria-label={name + " " + label.toLowerCase()}
          checked={current === duty} onChange={() => toggle(source, id, duty)} />
        {label}
      </label>;
    });
  }
  return <form className="contract-form contract-composer" onSubmit={submit}>
    <div className="contract-fields-row">
      <label>Nome do plano<input name="title" required maxLength={180} placeholder="Ex.: Metas de Atendimento" /></label>
      <label>Período<select name="periodId" aria-label="Período" defaultValue={periods.length === 1 ? periods[0].id : ""} required>
        <option value="">Escolher período</option>
        {periods.map(period => <option key={period.id} value={period.id}>{period.title}</option>)}
      </select></label>
    </div>
    <div className="roster-layout">
      <div className="roster-config">
        <div className="roster-label"><h3>Quem participa?</h3>
          <HelpTip topic="participação e revisão">Quem participa pode negociar entregas. Quem revisa também acessa todas as propostas e precisa aprovar o plano inteiro.</HelpTip>
        </div>
        <p className="contract-note">Quem participa negocia entregas. Quem revisa também aprova o plano inteiro. Você coordena.</p>
        {!!refs.length && <>
          <div className="roster-filter">
            <div><Search size={15} aria-hidden="true" />
              <input aria-label="Buscar na estrutura" type="search" placeholder="Função, equipe ou pessoa" value={search} onChange={e => { setSearch(e.target.value); setLimit(40); }} />
            </div>
            <select aria-label="Filtrar por tipo" value={kind} onChange={e => { setKind(e.target.value); setLimit(40); }}>
              <option value="">Todos os tipos</option>
              {Object.entries(labels).filter(([value]) => refs.some(row => row.kind === value)).map(([value, label]) =>
                <option key={value} value={value}>{label}</option>)}
            </select>
          </div>
          <div className="contract-roster-scroll roster-structure">
            {match.slice(0,limit).map(row => <div key={kindId(row)} className="contract-roster-row">
              <div><small>{labels[row.kind]}{parent(row) && " · " + parent(row)}</small>
                <div className="roster-label"><strong>{row.name}</strong><HelpTip topic={row.name}>{explain[row.kind]}</HelpTip></div>
                <small>{names(row)}</small>
              </div>
              {choices(true, kindId(row), labels[row.kind] + " " + row.name, !!row.people.length)}
            </div>)}
            {match.length > limit && <button className="contract-link" type="button" onClick={() => setLimit(limit + 40)}>Mostrar mais · {limit} de {match.length}</button>}
            {!match.length && <p className="contract-note">Nenhuma função encontrada. Experimente outro nome ou tipo.</p>}
          </div>
        </>}
        {remote.error && <p role="alert">Não foi possível carregar a estrutura. Recarregue a página ou escolha pessoas pelo nome.</p>}
        {remote.data && !refs.length && <p className="contract-note">Ainda não há funções disponíveis. Você pode começar com os nomes da equipe.</p>}
        <details className="mare-disclosure quiet roster-direct" open={!refs.length || undefined}>
          <summary>Escolher pessoas pelo nome</summary>
          <p className="contract-note">Estas pessoas continuarão no plano mesmo se mudarem de função.</p>
          {members.length > 10 && <input type="search" value={peopleSearch} onChange={e => setPeopleSearch(e.target.value)} aria-label="Buscar pessoa" placeholder="Buscar pessoa" />}
          <div className="contract-roster-scroll">
            {!visibleMembers.length && !!members.length && <p>Nenhum nome encontrado.</p>}
            {visibleMembers.map(m => <div key={m.id} className="contract-roster-row">
              <strong>{m.displayName}</strong>
              {choices(false, m.id, m.displayName, true)}
            </div>)}
            {!members.length && <p>Convide outra pessoa da organização para participar da revisão.</p>}
          </div>
        </details>
      </div>
      <aside className="roster-preview" aria-label="Prévia do plano">
        <h3>Como o plano vai funcionar</h3>
        <div aria-live="polite">
          <div className="roster-step"><Users size={17} aria-hidden="true"/><div><strong>Negociação</strong>
            <p>{["Você", ...negotiations.map(id => people.get(id)), ...reviewers].join(", ")}</p></div></div>
          <div className="roster-step"><Network size={17} aria-hidden="true"/><div><strong>Revisão coletiva</strong>
            <p>{reviewers.join(", ") || "Aguardando escolha"}</p></div></div>
          {rows.map(row => <button key={kindId(row)} type="button" className="contract-link"
            onClick={() => toggle(true, kindId(row), selected[kindId(row)])} aria-label={"Retirar " + row.name}>
            <X size={14} aria-hidden="true"/> {labels[row.kind]} · {row.name}
          </button>)}
          {rows.length !== Object.keys(selected).length && <button type="button" className="contract-link" onClick={() => setSelected({})}>Limpar escolhas da estrutura</button>}
          <p className="contract-note">{invalid || "Cada pessoa aprova uma vez, mesmo acumulando funções. O plano entra em vigor após todas as aprovações."}</p>
        </div>
        <button className="primary" disabled={busy || !!invalid}>Criar plano</button>
      </aside>
    </div>
  </form>;
}

export function RosterNotice({ plan, busy, coordinator, person, refresh }: {
  plan: ContractPlan; busy: boolean; coordinator: boolean; person: (id: string) => string; refresh: () => void;
}) {
  if (!plan.roster) return null;
  const current = plan.currentSelections;
  const vacancy = current?.some(s => !s.memberIds.length);
  const conflict = current?.some(s => s.duty === "REVIEW" && s.memberIds.includes(plan.coordinatorId));
  return <details className="mare-disclosure quiet contract-card" open={!!current || undefined}>
    <summary>{current ? "A composição da equipe mudou" : "Como os participantes foram escolhidos"}</summary>
    <ul className="contract-reviewers">{plan.roster.selections.map((s, i) =>
      <li key={kindId(s)}><strong>{s.name} · {s.duty === "REVIEW" ? "Revisão" : "Negociação"}</strong>
        <span>{s.memberIds.map(person).join(", ")}{current && " → " + (current[i].memberIds.map(person).join(", ") || "Sem ocupante")}</span></li>)}</ul>
    {current && <p className="contract-note" role="status">{plan.state === "ACTIVE"
      ? "O acordo vigente permanece válido. Confira a equipe ao renegociar."
      : vacancy ? "Preencha a função vaga na estrutura e volte ao plano para continuar."
        : conflict ? "Quem coordena não pode revisar. Confira a atribuição na estrutura."
          : "A coordenação precisa confirmar a equipe. Os compromissos pessoais permanecem e a revisão coletiva recomeça."}</p>}
    {current && coordinator && plan.state !== "ACTIVE" && !vacancy && !conflict &&
      <button type="button" className="primary" disabled={busy} onClick={refresh}>Confirmar nova equipe</button>}
  </details>;
}
