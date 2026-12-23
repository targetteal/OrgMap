import { useState } from "react";
import { CalendarDays, Flag, Network, Target } from "lucide-react";
import { Button, Dialog } from "../../ui";
import { ToolCard } from "./ToolCard";
import { formalStructureModules } from "../formal/metadata";

const [organogram, positions] = formalStructureModules;

const modules = {
  organogram,
  positions,
  goals: {
    name: ["Objetivos", "Goals"], icon: Target, path: "/goals",
    description: ["Acompanhe OKRs, metas, marcos e listas de entregas.", "Track OKRs, goals, milestones and deliverables."],
    impact: ["A área de Objetivos e seus indicadores ficam indisponíveis no módulo. Objetivos também deixam de ser uma opção de destino em fluxos como o de tensões.", "Goals and their metrics become unavailable in the module. Workflows such as tensions can no longer target goals."],
  },
  work: {
    name: ["Projetos e tarefas", "Projects and tasks"], icon: Flag, path: "/projects",
    description: ["Planeje projetos, distribua tarefas e acompanhe as entregas da equipe.", "Plan projects, assign tasks and track the team's deliveries."],
    impact: ["A área de Projetos e tarefas fica indisponível para a organização.", "Projects and tasks become unavailable to the organization."],
  },
  meetings: {
    name: ["Reuniões", "Meetings"], icon: CalendarDays, path: "/meetings",
    description: ["Agende encontros, organize pautas, conduza reuniões e guarde as atas.", "Schedule meetings, prepare agendas, facilitate sessions and keep minutes."],
    impact: ["A área de Reuniões fica indisponível. Opções que encaminham itens para uma pauta também ficam indisponíveis.", "Meetings and actions that send items to an agenda become unavailable."],
  },
  governance: {
    name: ["Governança", "Governance"], icon: Network, path: "/structure/proposals",
    description: ["Trate tensões, discuta propostas e acompanhe restrições e decisões.", "Process tensions, discuss proposals and track restrictions and decisions."],
    impact: ["Os fluxos de propostas, tensões e restrições ficam indisponíveis. A estrutura de círculos e papéis continua acessível.", "Proposals, tensions and restrictions become unavailable. The circle and role structure remains accessible."],
  },
} as const;

type ModuleKey = keyof typeof modules;
type Props = {
  values: Partial<Record<ModuleKey, boolean>>;
  canManage: boolean;
  busy: boolean;
  entryModule?: string;
  error: string;
  language: "pt" | "en";
  navigate: (path: string) => void;
  change: (module: ModuleKey, enabled: boolean) => Promise<boolean>;
};

export function ModuleCards({ values, canManage, busy, language, navigate, change, error, entryModule }: Props) {
  const [confirm, setConfirm] = useState<ModuleKey | null>(null);
  const pt = language === "pt";
  const i = pt ? 0 : 1;
  return <>
    {(Object.keys(modules) as ModuleKey[]).map(key => {
      const module = modules[key];
      const active = values[key] === true;
      return <ToolCard key={key} name={module.name[i]} description={module.description[i]} Icon={module.icon}
        active={active} canManage={canManage} busy={busy} language={language} onOpen={() => navigate(module.path)}
        onChange={() => active ? setConfirm(key) : void change(key, true)} />;
    })}
    {confirm && canManage && <Dialog title={(pt ? "Desativar " : "Disable ") + modules[confirm].name[i] + "?"}
      hideClose={busy} onClose={() => { if (!busy) setConfirm(null); }}>
      {error && <p role="alert">{error}</p>}
      <p>{modules[confirm].impact[i]}</p>
      {confirm === entryModule && <p>{pt ? "Esta é a página inicial da equipe. Até a reativação, os membros entrarão por Papéis e Círculos." : "This is the team’s start page. Until you turn it back on, members will land on Roles and Circles."}</p>}
      <p>{pt ? "A mudança vale para toda a organização e preserva o conteúdo salvo." : "This change affects the entire organization and preserves saved content."}</p>
      <div className="form-actions">
        <Button disabled={busy} onClick={() => setConfirm(null)}>{pt ? "Cancelar" : "Cancel"}</Button>
        <Button className="danger" disabled={busy} onClick={async () => {
          if (await change(confirm, false)) setConfirm(null);
        }}>{pt ? "Desativar" : "Disable"}</Button>
      </div>
    </Dialog>}
  </>;
}
