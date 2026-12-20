import { FileUser, Network } from "lucide-react";

export const formalStructureModules = [
  {
    id: "organogram",
    name: ["Organograma", "Org chart"],
    icon: Network,
    path: "/organograma",
    description: ["Unidades, posições, linhas de reporte e histórico da estrutura formal.", "Units, positions, reporting lines and formal structure history."],
    impact: ["O organograma e suas integrações ficam indisponíveis até a reativação.", "The org chart and its integrations are unavailable until re-enabled."],
  },
  {
    id: "positions",
    name: ["Cargos", "Job catalog"],
    icon: FileUser,
    path: "/cargos",
    description: ["Fichas de cargo, propriedades e escuta sobre o trabalho praticado.", "Job profiles, custom properties and feedback on work in practice."],
    impact: ["A manutenção das fichas fica indisponível. As coleções já publicadas continuam na Base de conhecimento.", "Profile maintenance becomes unavailable. Published collections remain in the Knowledge Base."],
  },
] as const;
