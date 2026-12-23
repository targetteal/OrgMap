import { CalendarDays, CircleDot, FileUser, Flag, Network, Target, ArrowUpRight, Check } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { OrganizationEntry } from "../../organization-entry";
import "./entry-choice.css";

type Page = {
  value: Exclude<OrganizationEntry["destination"], "HOME" | "SHARED">;
  module?: string;
  path: string;
  label: string;
  task: string;
  icon: LucideIcon;
};
export const entryPages: Page[] = [
  { value: "STRUCTURE", path: "/structure", label: "Papéis e Círculos", task: "Ver quem faz o quê e como as pessoas se organizam.", icon: CircleDot },
  { value: "ORGANOGRAM", module: "organogram", path: "/organograma", label: "Organograma", task: "Ver áreas, posições, vagas e quem se reporta a quem.", icon: Network },
  { value: "POSITIONS", module: "positions", path: "/cargos", label: "Cargos", task: "Consultar atribuições e requisitos de cada cargo.", icon: FileUser },
  { value: "GOALS", module: "goals", path: "/goals", label: "Objetivos", task: "Acompanhar metas, indicadores e resultados.", icon: Target },
  { value: "WORK", module: "work", path: "/projects", label: "Projetos", task: "Organizar tarefas e entregas da equipe.", icon: Flag },
  { value: "MEETINGS", module: "meetings", path: "/meetings", label: "Reuniões", task: "Preparar pautas e consultar atas.", icon: CalendarDays },
];
export function entryPage(destination?: string) {
  return entryPages.find(item => item.value === destination) ?? entryPages[0];
}

type Props = {
  value: string;
  structureLabel: string;
  modules: Record<string, boolean>;
  disabled: boolean;
  canActivate: boolean;
  canImport: boolean;
  dirty: boolean;
  onChange: (destination: Page["value"]) => void;
  activate: (module: string, enabled: boolean) => Promise<boolean>;
  navigate: (path: string) => void;
};
export function EntryChoice({ value, structureLabel, modules, disabled, canActivate, canImport, dirty, onChange, activate, navigate }: Props) {
  const chosen = entryPage(value);
  const title = (page: Page) => page.value === "STRUCTURE" ? structureLabel : page.label;
  const active = (page: Page) => !page.module || modules[page.module] === true;
  const effective = active(chosen) ? chosen : entryPages[0];
  const enabled = entryPages.filter(active);
  const inactive = entryPages.filter(page => !active(page));
  return <section className="entry-choice" aria-labelledby="entry-choice-title">
    <div className="entry-choices">
      <h3 id="entry-choice-title">Onde a equipe começa?</h3>
      <p>Escolha a primeira página após o login. Cada pessoa pode circular pelas demais ferramentas disponíveis.</p>
      <div className="entry-options" role="radiogroup" aria-label="Página padrão após o login">
        {enabled.map(page => <label key={page.value}>
          <page.icon size={19} aria-hidden />
          <span><strong>{title(page)}</strong><small>{page.task}</small></span>
          <input type="radio" name="entry-destination" value={page.value} checked={page === chosen}
            disabled={disabled} onChange={() => onChange(page.value)} />
        </label>)}
      </div>
      {inactive.length > 0 && canActivate && <details className="entry-more" open={!active(chosen) || undefined}>
        <summary>Ativar outras ferramentas ({inactive.length})</summary>
        <p>A ativação vale imediatamente para toda a organização e mantém os dados atuais. Depois, escolha a página inicial e salve a seção.</p>
        {inactive.map(page => <div key={page.value}>
          <page.icon size={18} aria-hidden />
          <span><strong>{title(page)}</strong><small>{page.task}</small></span>
          <button type="button" disabled={disabled} aria-label={"Ativar " + page.label}
            onClick={() => void activate(page.module!, true)}>Ativar</button>
        </div>)}
      </details>}
    </div>
    <aside className="entry-sample" aria-label="Prévia da entrada de membros">
      <h3>Entrada de membros</h3>
      <div aria-live="polite">
        {chosen !== effective && <p>{chosen.label} está inativo. Até a reativação, a equipe entrará por {title(effective)}.</p>}
        {enabled.map(page => <div key={page.value} data-current={effective === page}>
          <page.icon size={17} aria-hidden /><span>{title(page)}</span>
          {page === effective && <Check size={16} aria-label="Página inicial" />}
        </div>)}
      </div>
      <p>Links diretos continuam abrindo a página indicada. Convidados só veem o que foi compartilhado com eles.</p>
      {dirty ? <p>Salve as alterações antes de abrir outra página.</p> : <>
      <button type="button" onClick={() => navigate(effective.path)}>Abrir {title(effective)}<ArrowUpRight size={15} aria-hidden /></button>
      {canImport && modules.organogram && <button type="button" onClick={() => navigate("/organograma?view=import")}>Importar organograma<ArrowUpRight size={15} aria-hidden /></button>}
      </>}
    </aside>
  </section>;
}
