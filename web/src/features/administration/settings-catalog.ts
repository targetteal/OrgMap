import type { LucideIcon } from "lucide-react";
import { Building2, Database, Globe, Grid2X2, Network, ShieldCheck, UsersRound } from "lucide-react";
import { modulesSettings } from "./settings-navigation";

type LocalText = readonly [pt: string, en: string];
export type SettingsDestination = {
  path: string;
  title: LocalText;
  aliases?: string;
  owner?: boolean;
};
export type SettingsArea = {
  id: string;
  title: LocalText;
  description: LocalText;
  Icon: LucideIcon;
  pages: SettingsDestination[];
  tasks?: SettingsDestination[];
};

const organization = "/administration/settings";
export const settingsAreas: SettingsArea[] = [
  { id:"identity", title:["Identidade e boas-vindas","Identity and welcome"],
    description:["Dados, marca e primeira experiência na organização.","Organization details, branding and first sign-in."], Icon:Building2, pages:[
      {path:organization,title:["Dados da organização","Organization details"],aliases:"nome idioma fuso vocabulário contatos informações legais language timezone"},
      {path:organization+"#appearance",title:["Marca","Branding"],aliases:"tema aparência logotipo cor imagens theme logo"},
      {path:organization+"#welcome",title:["Boas-vindas","Welcome"],aliases:"mensagem onboarding página inicial login vídeo"},
    ] },
  { id:"people", title:["Pessoas e diretório","People and directory"],
    description:["Perfis, grupos e informações do diretório.","Profiles, groups and directory details."], Icon:UsersRound, pages:[
      {path:"/administration/profiles",title:["Perfis e hierarquia","Profiles and hierarchy"],aliases:"gestora gestor manager"},
      {path:"/administration/groups",title:["Grupos","Groups"]},
      {path:"/administration/fields",title:["Campos de perfil","Profile fields"],aliases:"privado campo schema"},
      {path:"/administration/templates",title:["Modelos de perfil","Profile templates"]},
      {path:organization+"#profile-display",title:["Exibição no diretório","Directory display"],aliases:"cartão cartão de perfil campos"},
    ] },
  { id:"access", title:["Acesso e segurança","Access and security"],
    description:["Quem pode entrar, administrar e supervisionar conteúdo.","Who can join, administer and supervise content."], Icon:ShieldCheck, pages:[
      {path:organization+"#invitations",title:["Entrada e convites","Admission and invitations"],aliases:"convite cadastro link de inscrição domínio onboarding"},
      {path:organization+"#security",title:["Segurança de acesso","Sign-in security"],aliases:"senha MFA 2FA expiração password"},
      {path:"/administration/grants",title:["Permissões administrativas","Administrative permissions"],aliases:"delegação delegar revogar"},
      {path:organization+"#privacy",title:["Supervisão e privacidade","Oversight and privacy"],aliases:"reuniões privadas indicadores exportação consentimento"},
    ], tasks:[
      {path:organization+"?invite=tracking#invitations",title:["Acompanhar convites pendentes","Track pending invitations"],aliases:"acompanhar envio aceites convites pendentes histórico pending invitation status"},
      {path:organization+"?invite=link#invitations",title:["Gerar link de inscrição","Issue a registration link"],aliases:"gerar novo emitir link de inscrição convite cadastro join enrollment"}
    ] },
  { id:"governance", title:["Governança e estrutura","Governance and structure"],
    description:["Políticas, papéis, regras e círculos.","Policies, roles, rules and circles."], Icon:Network, pages:[
      {path:"/settings/governance-model",title:["Modelo de governança","Governance model"],aliases:"O2 instalação regras"},
      {path:"/administration/policies",title:["Políticas da organização","Organization policies"],aliases:"método consentimento gestão coletiva"},
      {path:"/settings/governance-model#essential",title:["Papéis essenciais","Essential roles"]},
      {path:"/settings/governance-model#circle-options",title:["Opções dos círculos","Circle options"],aliases:"autoenergização"},
      {path:"/structure/advanced#role-templates",title:["Modelos de papéis e ocupações","Role templates and assignments"]},
      {path:"/structure/advanced#fields",title:["Campos da estrutura","Structure fields"]},
      {path:"/structure/advanced#indicators",title:["Métricas e checklists","Metrics and checklists"],aliases:"indicadores"},
      {path:"/structure/advanced#history",title:["Histórico da estrutura","Structure history"],aliases:"capturas auditoria"},
    ] },
  { id:"modules", title:["Módulos e integrações","Modules and integrations"],
    description:["Ferramentas, conexões, assistente e notificações.","Tools, connections, assistant and notifications."], Icon:Grid2X2, pages:[
      {path:modulesSettings,title:["Módulos e plugins","Modules and plugins"],aliases:"ativar objetivos goals canais base quadros fluxer freero projetos reuniões deliberações deliberations"},
      {path:"/interoperability#connections",title:["Integrações","Integrations"],aliases:"conexões OIDC SAML calendário chave API"},
      {path:"/assistant#instructions",title:["Assistente","Assistant"],aliases:"lume instruções"},
      {path:organization+"#notifications",title:["Notificações da organização","Organization notifications"],aliases:"e-mail avisos"},
    ] },
  { id:"publishing", title:["Publicação na web","Web publishing"],
    description:["Páginas e cópias acessíveis por link público.","Pages and copies available through a public link."], Icon:Globe, pages:[
      {path:"/administration/pages",title:["Páginas públicas","Public pages"],aliases:"revogar publicação link público base prévia"},
    ] },
  { id:"data", title:["Dados e operações","Data and operations"],
    description:["Arquivos, transferências e encerramento.","Files, transfers and organization closure."], Icon:Database, pages:[
      {path:organization+"#uploads",title:["Envio de arquivos","File uploads"],aliases:"anexos política PDF PNG"},
      {path:"/platform/jobs",title:["Importação e exportação","Import and export"],aliases:"downloads jobs transferências"},
      {path:organization+"#closure",title:["Encerramento da organização","Organization closure"],aliases:"apagar exclusão cancelar recibo",owner:true},
    ] },
];

function normalize(text: string) {
  return text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
}

export function findSettings(query: string, areas: SettingsArea[], language: 0 | 1) {
  const tokens = normalize(query).trim().split(/\s+/).filter(Boolean);
  if (!tokens.length) return [];
  return areas.flatMap(area => [...(area.tasks ?? []), ...area.pages]
    .filter(page => tokens.every(token => normalize([area.title[language], page.title[language], page.aliases].join(" ")).includes(token)))
    .map(page => ({ area, page })));
}
