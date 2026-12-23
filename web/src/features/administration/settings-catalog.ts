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
      {path:organization,title:["Dados da organização","Organization details"],aliases:"mudar alterar trocar nome renomear idioma fuso vocabulário contatos informações legais language timezone"},
      {path:organization+"#appearance",title:["Marca","Branding"],aliases:"tema aparência logotipo cor imagens theme logo"},
      {path:organization+"#welcome",title:["Boas-vindas","Welcome"],aliases:"mensagem onboarding página inicial login vídeo começar onde a equipe começa destino organograma entrada"},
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
      {path:organization+"?invite=compose#invitations",title:["Enviar convites","Send invitations"],aliases:"convidar pessoas membros email adicionar equipe invite people"},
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
      {path:"/structure/advanced#indicators",title:["Indicadores e medições","Indicators and measurements"],aliases:"métricas indicadores metas medidas histórico"},
      {path:"/structure/advanced#history",title:["Histórico da estrutura","Structure history"],aliases:"capturas auditoria"},
    ] },
  { id:"modules", title:["Módulos e integrações","Modules and integrations"],
    description:["Ferramentas, conexões, assistente e notificações.","Tools, connections, assistant and notifications."], Icon:Grid2X2, pages:[
      {path:modulesSettings,title:["Módulos e plugins","Modules and plugins"],aliases:"ativar desativar desligar habilitar objetivos goals canais base quadros fluxer freero projetos reuniões governança deliberações deliberations"},
      {path:"/interoperability#connections",title:["Integrações","Integrations"],aliases:"conexões OIDC SAML calendário chave API"},
      {path:"/assistant#instructions",title:["Assistente","Assistant"],aliases:"lume instruções configuração IA"},
      {path:organization+"#notifications",title:["Notificações da organização","Organization notifications"],aliases:"e-mail avisos"},
    ] },
  { id:"publishing", title:["Publicação na web","Web publishing"],
    description:["Páginas e cópias acessíveis por link público.","Pages and copies available through a public link."], Icon:Globe, pages:[
      {path:"/administration/pages",title:["Páginas públicas","Public pages"],aliases:"revogar publicação link público base prévia"},
    ] },
  { id:"data", title:["Dados e operações","Data and operations"],
    description:["Arquivos, transferências e encerramento.","Files, transfers and organization closure."], Icon:Database, pages:[
      {path:organization+"#uploads",title:["Envio de arquivos","File uploads"],aliases:"anexos política PDF PNG"},
      {path:"/platform/jobs",title:["Importação e exportação","Import and export"],aliases:"exportar importar baixar dados planilha downloads jobs transferências"},
      {path:organization+"#closure",title:["Encerramento da organização","Organization closure"],aliases:"apagar exclusão cancelar recibo",owner:true},
    ], tasks:[
      {path:"/platform/jobs#export",title:["Exportar dados de um recurso","Export resource data"],aliases:"exportar dados baixar planilha export download"},
    ] },
];

const searchStopWords = new Set(["o", "a", "os", "as", "um", "uma", "de", "da", "do", "das", "dos", "em", "na", "no", "e", "para", "como", "the", "an", "of", "to", "and", "in"]);

function words(text: string): string[] {
  return text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

export function findSettings(query: string, areas: SettingsArea[], language: 0 | 1) {
  const tokens = words(query).filter(word => !searchStopWords.has(word));
  if (!tokens.length) return [];
  const results = areas.flatMap(area => [...(area.tasks ?? []), ...area.pages].flatMap(page => {
    const title = words(page.title[language]);
    const context = [...words(page.aliases ?? ""), ...words(area.title[language])];
    const scores = tokens.map<number>(token =>
      title.includes(token) ? 5 : title.some(word => word.startsWith(token)) ? 3
        : context.includes(token) ? 2 : context.some(word => word.startsWith(token)) ? 1 : 0);
    return scores.includes(0) ? [] : [{ area, page, score: scores.reduce((total, score) => total + score, 0) }];
  }));
  return results.sort((a, b) => b.score - a.score);
}
