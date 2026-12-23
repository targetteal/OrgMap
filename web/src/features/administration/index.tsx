import {previewOrganizationTheme} from "../../WorkspaceBrand";
import {administrationMetadata} from './metadata';
import {OrganizationColorTheme} from "./OrganizationColorTheme";
import {SettingsFrame} from "./SettingsFrame";
import { CredentialPolicySettings } from "./security-settings";
import { AdmissionPolicySettings, type AdmissionAvailability } from "./admission-settings";
import { UploadPolicySettings } from "./upload-settings";
import { BrandingSettings } from "./branding-settings";
import { CloseOrganization } from "../../organization-deletion/CloseOrganization";
import { createBrandingTransport } from "./branding-transport";
import { CollaborationPluginSettings } from "../collaboration/Settings";
import { DeliberationPluginCard } from "../deliberation/PluginCard";
import { governanceVocabulary, structureTerms } from "../../governance-vocabulary";
import { EntryChoice, entryPage } from "./EntryChoice";
import { ModuleCards } from "./ModuleCards";
import { organizationSection, settingsHome, type OrganizationSection } from "./settings-navigation";
import { settingsAreas } from "./settings-catalog";
import { changedSettings, settingsFields, settingsWithSections, withoutMapStyle } from "./settings-drafts";
import { InvitationManagement } from "./invitation-management";
import { useLocalization, createMessageTranslator } from "../../localization";
import { administrationMessages, settingsMessages, type SettingsMessageKey } from "./messages";
import { localeOptions, timeZoneGroups } from "./regional-options";
import { RichTextEditor, RichTextView } from "../../editor";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type { FeatureContext, FeatureDefinition } from "../../feature-contract";
import { Button, Dialog, Field, Notice } from "../../ui";
import { errorMessage, RequestError } from "../../api";
import {
  Building2,
  Users,
  Eye,
  Heart,
  Sparkles,
  FileText,
  Plus,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Globe2,
  Bell,
  PanelTop,
  ShieldCheck,
  Search,
  ScrollText,
  TextCursorInput,
  ClipboardList,
  UsersRound,
  IdCard,
  KeyRound,
  type LucideIcon,
} from "lucide-react";
import "./administration.css";
import { OrganizationMapStyleCard } from "../../map-style/OrganizationMapStyleCard";
import {
  resolveAdministrationRoute,
} from "./routes";
const policyLabels: Record<string, string> = {
  "governance.method": "Método de governança",
  "structure.collectiveManagement": "Gestão coletiva dos círculos",
  "organization.allowGuests": "Participação de convidados",
  "member.profileVisibility": "Visibilidade dos perfis",
  "security.minimumPasswordLength": "Comprimento mínimo de senha",
};
const methodLabels: Record<string, string> = {
  MANUAL_FACILITATED: "Facilitação manual",
  CONSENT_ROUND: "Rodada de consentimento",
  CONSENT_WINDOW: "Janela de consentimento",
};
const historyLabels: Record<string, string> = {
  key: "Política ou campo",
  value: "Valor",
  allowOverride: "Permitir ajustes locais",
  reviewDurationHours: "Período de objeção (horas)",
  parentId: "Origem",
  name: "Nome",
  title: "Título",
  slug: "Endereço",
  sections: "Seções",
  heading: "Título da seção",
  text: "Texto",
  link: "Link",
  memberId: "Pessoa",
  managerId: "Pessoa gestora",
  memberIds: "Pessoas",
  fields: "Campos",
  values: "Valores do perfil",
  visibility: "Visibilidade",
  label: "Rótulo",
  type: "Tipo",
  required: "Obrigatório",
  locked: "Bloqueado",
  options: "Opções",
  description: "Descrição",
};
function readableValue(v: unknown): string {
  if (v === null || v === undefined || v === "") return "Não definido";
  if (typeof v === "boolean") return v ? "Sim" : "Não";
  const text = String(v);
  return (
    policyLabels[text] ??
    methodLabels[text] ??
    (
      {
        organization: "Organização",
        private: "Privado",
        text: "Texto",
        number: "Número",
        boolean: "Sim ou não",
        date: "Data",
        select: "Escolha única",
        multi: "Múltipla escolha",
      } as Record<string, string>
    )[text] ??
    text
  );
}
function HistoryValue({
  data,
  reference,
}: {
  data: unknown;
  reference: (id: string) => string;
}) {
  if (
    data &&
    typeof data === "object" &&
    "format" in data &&
    data.format === "orgmap-richtext"
  )
    return <RichTextView value={data as any} />;
  if (Array.isArray(data))
    return (
      <ul>
        {data.map((v, i) => (
          <li key={i}>
            <HistoryValue data={v} reference={reference} />
          </li>
        ))}
      </ul>
    );
  if (data && typeof data === "object")
    return (
      <dl>
        {Object.entries(data).map(([key, val]) => (
          <div key={key}>
            <dt>{historyLabels[key] ?? reference(key)}</dt>
            <dd>
              <HistoryValue data={val} reference={reference} />
            </dd>
          </div>
        ))}
      </dl>
    );
  return (
    <span>
      {typeof data === "string" && /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(data)
        ? reference(data)
        : readableValue(data)}
    </span>
  );
}
const domainMessages: Record<string, string> = {
  INVALID_RICH_DOCUMENT:
    "O conteúdo contém formatação inválida ou excede o limite permitido.",
  POLICY_UNSUPPORTED:
    "Esta política não está operacional. O registro foi preservado para consulta.",
  CIRCLE_POLICY_RECONCILIATION_REQUIRED:
    "Revise os ajustes locais dos círculos antes de desativar essa permissão.",
  PRIVATE_FIELD_RESTRICTED:
    "Este campo privado só pode ser alterado pela própria pessoa.",
  SCHEMA_PLAN_REQUIRED:
    "Verifique o plano de alteração do campo antes de salvar.",
  SCHEMA_PLAN_STALE:
    "Os perfis ou o campo mudaram após a análise. Gere um novo plano e revise antes de aplicar.",
  FIELD_TYPE_MISMATCH:
    "Há valores incompatíveis com este tipo de campo. Revise o plano e preserve os valores antes de alterar o tipo.",
  FIELD_LOCKED: "Este campo está bloqueado para edição.",
  REQUIRED_FIELD: "Preencha os campos obrigatórios.",
  HIERARCHY_CYCLE:
    "Essa relação criaria um ciclo na hierarquia. Escolha outro grupo ou pessoa gestora.",
  OVERRIDE_DENIED: "A política de origem não permite essa alteração derivada.",
  POLICY_EXISTS: "Já existe uma política para essa chave e origem.",
  PROFILE_EXISTS:
    "Esta pessoa já possui um perfil. Abra o perfil existente para editar.",
  PROFILE_DISPLAY_LIMIT:
    "Escolha até dois campos para o diretório e três para o cartão de perfil.",
  INVALID_DISPLAY_FIELD:
    "Somente campos organizacionais existentes podem ser exibidos.",
  PRIVATE_FIELD_RECLASSIFICATION_DENIED:
    "Um campo privado com valores não pode se tornar público. Crie outro campo e permita que cada pessoa escolha o que compartilhar.",
  INVALID_POLICY_VALUE: "O valor não é válido para a política selecionada.",
  PREVIEW_REVISION_CONFLICT:
    "A versão revisada mudou. Gere uma nova prévia antes de publicar.",
  OVERSIGHT_ACKNOWLEDGEMENT_REQUIRED:
    "Revise o aviso de supervisão antes de salvar a alteração.",
};
function adminError(error: unknown) {
  return error instanceof RequestError && domainMessages[error.code]
    ? domainMessages[error.code]
    : errorMessage(error);
}
type Row = {
  id: string;
  version: number;
  value: any;
  capabilities?: { update: boolean; history: boolean };
  supported?: boolean;
  publication?: {
    active: boolean;
    token: string;
    revision: number;
    slug: string;
  };
};
const labels: Record<string, string> = {
  settings: "Organização",
  policies: "Políticas",
  fields: "Campos de perfil",
  templates: "Modelos de perfil",
  groups: "Grupos",
  profiles: "Perfis e hierarquia",
  pages: "Páginas públicas",
  grants: "Permissões administrativas",
};
const blank: Record<string, any> = {
  policies: {
    key: "governance.method",
    value: "MANUAL_FACILITATED",
    reviewDurationHours: 168,
    parentId: null,
    allowOverride: false,
  },
  fields: {
    key: "",
    label: "",
    type: "text",
    required: false,
    locked: false,
    options: [],
    visibility: "organization",
  },
  templates: { name: "", fields: [] },
  groups: { name: "", parentId: null, memberIds: [] },
  profiles: {
    memberId: "",
    managerId: null,
    visibility: "organization",
    values: {},
  },
  pages: { title: "", slug: "", sections: [] },
};
const presets = [
  {
    name: "Vitrine da organização",
    headings: ["Nosso propósito", "Como trabalhamos", "Contato"],
    description:
      "Apresente o propósito e a forma de trabalhar da sua organização.",
    Icon: Building2,
  },
  {
    name: "Página de recrutamento",
    headings: ["Como é trabalhar aqui", "Oportunidades", "Como se candidatar"],
    description: "Convide pessoas a conhecer oportunidades e seu propósito.",
    Icon: Users,
  },
  {
    name: "Painel de transparência",
    headings: ["Compromissos", "Resultados", "Documentos públicos"],
    description:
      "Compartilhe informações que sua organização escolheu tornar públicas.",
    Icon: Eye,
  },
  {
    name: "Landing minimalista",
    headings: ["Nossa proposta", "Próximo passo"],
    description: "Seu propósito e uma chamada de ação clara.",
    Icon: Sparkles,
  },
  {
    name: "Cultura e governança",
    headings: ["Valores", "Como decidimos", "Como participar"],
    description: "Destaque seus valores e modelo de governança.",
    Icon: Heart,
  },
  { name: "Começar do zero", description: "", Icon: FileText, headings: ["Novo título"] },
];
const emptyCopy: Record<string, { Icon: LucideIcon; title: SettingsMessageKey; body: SettingsMessageKey; action: SettingsMessageKey }> = {
  policies: { Icon: ScrollText, title: "emptyPoliciesTitle", body: "emptyPoliciesBody", action: "addPolicy" },
  fields: { Icon: TextCursorInput, title: "emptyFieldsTitle", body: "emptyFieldsBody", action: "addField" },
  templates: { Icon: ClipboardList, title: "emptyTemplatesTitle", body: "emptyTemplatesBody", action: "addTemplate" },
  groups: { Icon: UsersRound, title: "emptyGroupsTitle", body: "emptyGroupsBody", action: "addGroup" },
  profiles: { Icon: IdCard, title: "emptyProfilesTitle", body: "emptyProfilesBody", action: "addProfile" },
  pages: { Icon: FileText, title: "emptyPagesTitle", body: "emptyPagesBody", action: "addPage" },
  grants: { Icon: KeyRound, title: "emptyGrantsTitle", body: "emptyGrantsBody", action: "addGrant" },
};
const permissionKeys: Record<string, SettingsMessageKey> = {
  settings: "permSettings",
  policy: "permPolicy",
  field: "permField",
  template: "permTemplate",
  group: "permGroup",
  profile: "permProfile",
  page: "permPage",
};
const sectionDescriptions: Partial<Record<OrganizationSection, readonly [string, string]>> = {
  organization: ["Nome, idioma, fuso e termos usados no espaço de trabalho.", "Name, language, time zone and terminology used in the workspace."],
  appearance: ["Ajuste as cores e a identidade visual que a equipe vê no OrgMap.", "Set the colors and visual identity your team sees in OrgMap."],
  welcome: ["Defina a mensagem e o destino de quem entra no espaço de trabalho.", "Set what people see when they enter the workspace."],
  "profile-display": ["Escolha as informações que ajudam as pessoas a se reconhecer no diretório.", "Choose the information that helps people recognize each other in the directory."],
  invitations: ["Acompanhe quem está entrando e controle as formas de ingresso.", "Follow who is joining and manage how people can enter."],
  modules: ["Escolha as ferramentas disponíveis para a equipe. Ativações são aplicadas na hora.", "Choose the tools available to your team. Activation changes take effect immediately."],
  notifications: ["Controle os e-mails de atividade enviados por esta organização.", "Control activity emails sent by this organization."],
  privacy: ["Defina o alcance da supervisão sobre conteúdo privado.", "Set the scope of oversight over private content."],
};
const welcomeAudiences = { MEMBER: "Membros", GUEST: "Convidados", ALL: "Membros e convidados" } as const;

const directorySurfaces = [
  { key: "directoryFields", title: "No diretório", limit: 2 },
  { key: "hoverFields", title: "No cartão de perfil", limit: 3 },
] as const;

function Navigation({ context: c }: { context: FeatureContext }) {
  const { locale } = useLocalization();
  const translate = createMessageTranslator(locale, administrationMessages);
  return (
    <nav className="admin-navigation" aria-label={translate("administration")}>
      {Object.entries(labels).map(([key, label]) => (
        <button
          key={key}
          className={resolveAdministrationRoute(c.path) === key ? "active" : ""}
          onClick={() => c.navigate("/administration/" + key)}
        >
          {translate(key as keyof (typeof administrationMessages)["pt-BR"])}
        </button>
      ))}
    </nav>
  );
}
function Administration({ context: c }: { context: FeatureContext }) {
  const { locale, formatInstant, formatNumber } = useLocalization();
  const translate = createMessageTranslator(locale, administrationMessages);
  const ts = createMessageTranslator(locale, settingsMessages);
  const [contentConflict, setContentConflict] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false),
    [search, setSearch] = useState("");
  const tab = resolveAdministrationRoute(c.path) ?? "settings";
  const base = "/organizations/" + c.organizationId + "/administration";
  const section = organizationSection(c.path, c.hash);
  const appearanceMode = tab === "settings" && section === "appearance";
  const showSettingsForm = section !== "modules" && Boolean(settingsFields[section]);
  const owner = c.bootstrap.membership.orgRole === "OWNER";
  const [updatedAdmission, setUpdatedAdmission] = useState<AdmissionAvailability>();
  const [visited, setVisited] = useState<ReadonlySet<OrganizationSection>>(() => new Set());
  useEffect(() => {
    setVisited(current => current.has(section) ? current : new Set([...current, section]));
  }, [section]);
  const opened = (target: OrganizationSection) => section === target || visited.has(target);
  const [returnToLink, setReturnToLink] = useState(false);
  const focusAdmission = () => {
    setReturnToLink(true);
    document.getElementById("admission-mode")?.focus();
  };
  const focusRegistrationLink = () => document.getElementById("invitation-link-heading")?.focus();
  const sectionPath = "/administration/settings" + (section === "organization" ? "" : "#" + section);
  const sectionTitle = settingsAreas.flatMap(area => area.pages).find(page => page.path === sectionPath)?.title[locale === "pt-BR" ? 0 : 1];
  const brandingTransport = useMemo(() => createBrandingTransport(c.organizationId, c.api), [c.organizationId, c.api]);
  const savedSettings = useRef<any>(null);
  const [rows, setRows] = useState<Row[]>([]),
    [settings, setSettings] = useState<any>(null),
    [cap, setCap] = useState<any>({}),
    [draft, setDraft] = useState<any>(null),
    [selected, setSelected] = useState<Row | null>(null),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [stamp, setStamp] = useState(0),
    [fields, setFields] = useState<Row[]>([]),
    [preview, setPreview] = useState<any>(null),
    [changePublicAddress, setChangePublicAddress] = useState(false),
    [confirmRevoke, setConfirmRevoke] = useState(false),
    [confirmDiscard, setConfirmDiscard] = useState(false),
    [groupPersonQuery, setGroupPersonQuery] = useState(""),
    [grantToRevoke, setGrantToRevoke] = useState<Row | null>(null),
    [publicUrl, setPublicUrl] = useState(""),
    [plan, setPlan] = useState<any>(null),
    [history, setHistory] = useState<any[]>([]);
  const editorDirty = Boolean(draft && JSON.stringify(draft) !== JSON.stringify(selected?.value ?? blank[tab] ??
    { memberId: "", action: "settings.manage", resourceId: null }));
  const previewTitle = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (preview) previewTitle.current?.focus();
  }, [preview]);
  useEffect(() => {
    const controller = new AbortController();
    setRows([]);
    setDraft(null);
    setSelected(null);
    setSettings(null);
    savedSettings.current = null;
    setContentConflict(false);
    setError("");
    setLoading(true);
    setPreview(null);
    setConfirmRevoke(false);
    setGrantToRevoke(null);
    setPublicUrl("");
    setPlan(null);
    setHistory([]);
    const section = c.api<any>(base + "/" + tab, { signal: controller.signal });
    Promise.all([
      section,
      tab === "fields" ? section : c.api<any>(base + "/fields", { signal: controller.signal }),
    ])
      .then(([res, fs]) => {
        if (controller.signal.aborted) return;
        setFields(fs.data.items);
        if (tab === "settings") {
          savedSettings.current = structuredClone(res.data.settings);
          setSettings(res.data);
          setCap(res.data.capabilities);
        } else {
          setRows(res.data.items);
          setCap(
            res.data.capabilities ?? {
              manage: c.bootstrap.membership.orgRole === "OWNER",
              create: c.bootstrap.membership.orgRole === "OWNER",
            },
          );
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(adminError(e));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [c.organizationId, tab, stamp]);
  const dirtySections = tab === "settings" && settings && savedSettings.current
    ? changedSettings(settings.settings, savedSettings.current) : [];
  const hasSettingsDraft = dirtySections.length > 0;
  const settingsDirty = dirtySections.includes(section);
  const otherDrafts = dirtySections.filter(item => item !== section);
  const [oversightConfirmed, setOversightConfirmed] = useState(false);
  const currentLocale = settings?.settings?.locale ?? "";
  const currentTimeZone = settings?.settings?.timezone ?? "";
  const localeChoices = useMemo(() => localeOptions(locale, currentLocale), [locale, currentLocale]);
  const timeZoneChoices = useMemo(() => timeZoneGroups(locale, currentTimeZone, ts("tzOther")), [locale, currentTimeZone]);
  const savedColorTheme=savedSettings.current?.branding?.colorTheme??"mare";
  const previewColorTheme=appearanceMode&&cap.manageTheme===true&&settings?.settings.branding.colorTheme!==savedColorTheme?settings?.settings.branding.colorTheme??null:null;
  const cancelThemePreview=()=>setSettings((current:any)=>current?{...current,settings:{...current.settings,branding:{...current.settings.branding,colorTheme:savedSettings.current?.branding?.colorTheme??"mare"}}}:current);
  useEffect(()=>{
    previewOrganizationTheme(c.organizationId,c.session.account.id,previewColorTheme);
    return()=>previewOrganizationTheme(c.organizationId,c.session.account.id,null);
  },[c.organizationId,c.session.account.id,previewColorTheme]);
  useEffect(()=>{
    if(!previewColorTheme)return;
    const escape=(event:KeyboardEvent)=>{if(event.key!=="Escape"||event.defaultPrevented||document.querySelector('dialog[open]'))return;event.preventDefault();cancelThemePreview();};
    window.addEventListener('keydown',escape);
    return()=>window.removeEventListener('keydown',escape);
  },[previewColorTheme]);
  useEffect(() => {
    if (!hasSettingsDraft && !editorDirty && !busy) return;
    const unregister = c.registerNavigationGuard?.(destination => {
      if (busy) return "Aguarde a confirmação da alteração antes de sair.";
      if (editorDirty) return "Salve ou descarte a edição antes de sair.";
      if (destination?.split(/[?#]/, 1)[0].replace(/\/$/, "") === "/administration/settings") return null;
      return "Há rascunhos nas configurações da organização. Salve ou descarte as alterações antes de sair.";
    });
    const beforeUnload = (event:BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", beforeUnload);
    return () => { unregister?.(); window.removeEventListener("beforeunload", beforeUnload); };
  }, [hasSettingsDraft, editorDirty, busy, c.registerNavigationGuard]);
  function closeEditor() {
    setConfirmDiscard(false);
    setDraft(null);
    setSelected(null);
    setPreview(null);
    setError("");
  }
  const edit = (row?: Row) => {
    setConfirmDiscard(false);
    setGroupPersonQuery("");
    setContentConflict(false);
    setSelected(row ?? null);
    setDraft(
      structuredClone(
        row?.value ??
          blank[tab] ?? {
            memberId: "",
            action: "settings.manage",
            resourceId: null,
          },
      ),
    );
    setPreview(null);
    setConfirmRevoke(false);
    setPublicUrl(
      row?.publication?.active
        ? "/public/pages/" + row.publication.token + "/" + row.publication.slug
        : "",
    );
    setPlan(null);
    setHistory([]);
    setError("");
  };
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      if (e instanceof RequestError && e.code === "VERSION_CONFLICT")
        setContentConflict(true);
      setError(adminError(e));
    } finally {
      setBusy(false);
    }
  };
  async function saveSettingsSection(target: OrganizationSection, next: any, remaining: OrganizationSection[]) {
    const res = await c.api<any>(base + "/settings", {
      method: "PUT",
      body: {
        settings: withoutMapStyle(settingsWithSections(savedSettings.current, next, [target])),
        ...(target === "privacy" ? { oversightAcknowledged: true } : {}),
      },
      version: settings.version,
    });
    savedSettings.current = structuredClone(res.data.settings);
    setSettings({ ...res.data, settings: settingsWithSections(res.data.settings, next, remaining) });
    if (target === "privacy") setOversightConfirmed(false);
    if (target === "appearance") window.dispatchEvent(new Event("orgmap:branding-changed"));
    if (c.refreshOrganizationSettings) {
      try { await c.refreshOrganizationSettings(); }
      catch { c.notify("Alterações salvas. A navegação ainda pode estar desatualizada."); }
    } else if (!remaining.length) c.refresh();
  }
  const moduleWrite = useRef(false);
  async function changeModule(module: string, enabled: boolean) {
    if (moduleWrite.current || busy || contentConflict || !cap.manage || settings.settings.modules[module] === enabled) return false;
    moduleWrite.current = true;
    let saved = false;
    try {
      await run(async () => {
        const next = { ...settings.settings, modules: { ...settings.settings.modules, [module]: enabled } };
        await saveSettingsSection("modules", next, dirtySections.filter(item => item !== "modules"));
        c.notify(enabled ? "Módulo ativado." : "Módulo desativado.");
        saved = true;
      });
      return saved;
    } finally {
      moduleWrite.current = false;
    }
  }
  const save = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      if (tab === "settings") {
        if (!settingsDirty || (section === "privacy" && !oversightConfirmed)) return;
        await saveSettingsSection(section, settings.settings, otherDrafts);
        c.notify("Alterações desta seção salvas.");
        return;
      }
      const response = await c.api<Row>(
        base + "/" + tab + (selected ? "/" + selected.id : ""),
        {
          method: selected ? "PUT" : "POST",
          body:
            tab === "grants"
              ? draft
              : {
                  value: draft,
                  ...(tab === "fields" && plan?.planId
                    ? { planId: plan.planId }
                    : {}),
                },
          version: selected?.version,
        },
      );
      c.notify("Alterações salvas.");
      if (tab === "pages") {
        const page = { ...response.data, publication: selected?.publication, capabilities: response.data.capabilities ?? selected?.capabilities };
        setSelected(page);
        setDraft(page.value);
        setRows(old => old.some(row => row.id === page.id) ? old.map(row => row.id === page.id ? page : row) : [...old, page]);
        setPreview(null);
      } else setStamp((x) => x + 1);
    });
  };
  const value = (key: string, v: any) => {
    setPlan(null);
    setDraft((d: any) => ({ ...d, [key]: v }));
  };
  const input = (label: string, key: string, type = "text") => (
    <Field label={label} name={key}>
      <input
        type={type}
        required
        value={draft[key] ?? ""}
        onChange={(e) =>
          value(
            key,
            type === "number" ? Number(e.target.value) : e.target.value,
          )
        }
      />
    </Field>
  );
  const check = (label: string, key: string) => (
    <label className="admin-check">
      <input
        type="checkbox"
        checked={draft[key] === true}
        onChange={(e) => value(key, e.target.checked)}
      />
      {label}
    </label>
  );
  const memberSelect = (label: string, key: string, optional = false) => (
    <Field label={label} name={key}>
      <select
        disabled={Boolean(selected && key === "memberId")}
        required={!optional}
        value={draft[key] ?? ""}
        onChange={(e) => value(key, e.target.value || null)}
      >
        <option value="">
          {optional ? "Nenhuma pessoa" : "Selecione uma pessoa"}
        </option>
        {c.members
          .filter((m) => m.status === "ACTIVE")
          .map((m) => (
            <option key={m.id} value={m.id}>
              {m.displayName}
            </option>
          ))}
      </select>
    </Field>
  );
  const operationalPolicy =
    draft?.key === "governance.method"
      ? cap.governancePolicy === true
      : draft?.key === "structure.collectiveManagement" &&
        cap.collectivePolicy === true;
  const mayEdit =
    (selected ? (selected.capabilities?.update ?? cap.manage) : cap.create) &&
    !(tab === "policies" && !operationalPolicy);
  const visibleRows = rows.filter((row) =>
    JSON.stringify(row.value ?? row)
      .toLocaleLowerCase(locale)
      .includes(search.toLocaleLowerCase(locale)),
  );
  const pageDirty = tab === "pages" && editorDirty;
  const showPublicationReview = Boolean(preview && !pageDirty);
  const collectionIcon = emptyCopy[tab]?.Icon;
  const RowIcon = collectionIcon ?? FileText;
  const currentWelcome = settings?.settings.onboarding;
  const vocabulary = governanceVocabulary(c.bootstrap);
  const structureLabel = vocabulary.circle === "Círculo" && vocabulary.role === "Papel" ? entryPage().label : vocabulary.directory;
  const welcomeDestination = entryPage(currentWelcome?.destination);
  const welcomeUnavailable = welcomeDestination.module && !settings?.settings.modules[welcomeDestination.module];
  const welcomeAudience = welcomeAudiences[currentWelcome?.audience as keyof typeof welcomeAudiences] ?? welcomeAudiences.MEMBER;
  const description = tab === "settings" ? sectionDescriptions[section]?.[locale === "pt-BR" ? 0 : 1]
    : tab === "pages" ? (locale === "pt-BR" ? "Crie páginas e controle as versões acessíveis por link público." : "Create pages and manage the versions people can access by public link.")
    : emptyCopy[tab] ? ts(emptyCopy[tab].body) : undefined;
  const sectionOwnsHeading = tab === "settings" && !loading && Boolean(settings) &&
    (section === "security" || section === "uploads" || (section === "closure" && owner));
  return (
    <SettingsFrame context={c}><section className="admin-surface" aria-busy={loading || busy}>
      {!sectionOwnsHeading && !(tab === "pages" && draft) && (
        <header className="admin-heading">
          <div className="admin-heading-copy">
            <h2>{tab === "settings" ? sectionTitle ?? translate(tab) : translate(tab)}</h2>
            {description && <p>{description}</p>}
          </div>
          {tab === "pages" && !draft && !loading && rows.length > 0 && (
        <div className="admin-search">
          {searchOpen && (
            <input
              aria-label="Pesquisar páginas"
              placeholder="Pesquisar páginas"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          )}
          <Button
            title="Pesquisar páginas"
            onClick={() => setSearchOpen((v) => !v)}
          >
            <Search size={16} />
          </Button>
        </div>
          )}
          {tab !== "settings" && !draft && !loading && cap.create && rows.length > 0 && (
            <Button className="primary" onClick={() => edit()}>
              <Plus size={16} />
              {tab === "pages" ? ts("newPage") : emptyCopy[tab] ? ts(emptyCopy[tab].action) : "Adicionar"}
            </Button>
          )}
        </header>
      )}
      {error && <Notice>{error}</Notice>}
      {loading ? (
        <div className="mare-loading admin-loading" role="status" aria-label={translate("loading")}>
          <i />
          <i />
          <i />
          <i />
          <i />
        </div>
      ) : tab === "settings" && settings ? (
        <>
          {!cap.manage && showSettingsForm && !appearanceMode && <p className="admin-readonly-note">Você está consultando as configurações. A edição está disponível para quem administra esta organização.</p>}
          {otherDrafts.length > 0 && <div className="admin-other-drafts">
            <span>{locale === "pt-BR" ? "Rascunhos em outras seções" : "Drafts in other sections"}</span>
            {otherDrafts.map(item => {
              const path = "/administration/settings" + (item === "organization" ? "" : "#" + item);
              const title = settingsAreas.flatMap(area => area.pages).find(page => page.path === path)?.title[locale === "pt-BR" ? 0 : 1];
              return <Button key={item} onClick={() => c.navigate(path)}>{title}</Button>;
            })}
          </div>}
          {section === "modules" && <>
            {contentConflict && <Button disabled={busy} onClick={() => void run(async () => {
              const current = await c.api<any>(base + "/settings");
              savedSettings.current = structuredClone(current.data.settings);
              setSettings({ ...current.data, settings: settingsWithSections(current.data.settings, settings.settings, otherDrafts) });
              setCap(current.data.capabilities);
              setContentConflict(false);
            })}>Recarregar a configuração</Button>}
            <CollaborationPluginSettings key={c.organizationId + c.bootstrap.membership.id} context={c} busy={busy}>
              {pluginsBusy => <><ModuleCards entryModule={entryPage(savedSettings.current?.onboarding?.destination).module} values={settings.settings.modules} canManage={cap.manage === true}
                busy={busy || contentConflict || pluginsBusy} language={locale === "pt-BR" ? "pt" : "en"}
                navigate={c.navigate} change={changeModule} error={error} />
                <DeliberationPluginCard context={c} settingsBusy={busy || contentConflict || pluginsBusy} />
              </>}
            </CollaborationPluginSettings>
          </>}
          <form hidden={!showSettingsForm} className="admin-settings" onSubmit={save} onInvalidCapture={event=>{let parent=(event.target as HTMLElement).parentElement;while(parent && parent!==event.currentTarget){if(parent.tagName === "DETAILS")(parent as HTMLDetailsElement).open=true;parent=parent.parentElement;}}}>
            <fieldset className="admin-settings-group" hidden={section !== "organization"} disabled={busy || section !== "organization"}>
            <section className="admin-form-section" aria-labelledby="admin-org-data-title">
            <header><h3 id="admin-org-data-title">Dados da organização</h3><p>{ts("orgDataHint")}</p></header>
            <div className="admin-form-grid">
            <div className="wide">
            <Field label="Nome da organização" name="name">
              <input
                required
                value={settings.settings.name}
                disabled={!cap.manage}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    settings: { ...settings.settings, name: e.target.value },
                  })
                }
              />
            </Field>
            </div>
            <Field label="Idioma" name="locale">
              <select
                required
                value={settings.settings.locale}
                disabled={!cap.manage}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    settings: { ...settings.settings, locale: e.target.value },
                  })
                }
              >
                {localeChoices.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Fuso horário" name="timezone">
              <select
                required
                value={settings.settings.timezone}
                disabled={!cap.manage}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    settings: { ...settings.settings, timezone: e.target.value },
                  })
                }
              >
                {timeZoneChoices.map((group) => (
                  <optgroup key={group.label} label={group.label}>
                    {group.options.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </Field>
            </div>
            </section>
            <section className="admin-form-section" aria-labelledby="admin-vocabulary-title">
            <header><h3 id="admin-vocabulary-title">Vocabulário da organização</h3><p>Use os nomes que a equipe conhece, no singular. Mudar um nome preserva as pessoas, os vínculos e quem pode decidir.</p></header>
            <div className="admin-form-grid three">
            {(Object.keys(structureTerms) as (keyof typeof structureTerms)[]).map(key => (
              <Field
                key={key}
                label={structureTerms[key]}
                name={key}
              >
                <input
                  required
                  disabled={!cap.manage}
                  maxLength={80}
                  value={settings.settings.vocabulary[key] ?? structureTerms[key]}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      settings: {
                        ...settings.settings,
                        vocabulary: {
                          ...settings.settings.vocabulary,
                          [key]: e.target.value,
                        },
                      },
                    })
                  }
                />
              </Field>
            ))}
            </div>
            <div className="admin-vocabulary-sample">
              <strong>Como aparece ao escolher quem decide</strong>
              <ul>{Object.entries({unit:"Comercial",position:"Direção comercial",circle:"Qualidade",role:"Revisar pedidos"}).map(([key,example]) =>
                <li key={key}><span>{settings.settings.vocabulary[key]?.trim() || structureTerms[key as keyof typeof structureTerms]}</span>{example}</li>)}</ul>
              <small>Exemplos ilustrativos. Para mudar quem ocupa uma função, abra a ficha no mapa.</small>
            </div>
            </section>
            </fieldset>
            <fieldset id="settings-appearance" className="admin-settings-group" hidden={!appearanceMode} disabled={busy || !appearanceMode}>
            <p className="muted">Cores compartilhadas pela organização, com a mesma tipografia e os mesmos componentes.</p>
            <OrganizationColorTheme preview={!!previewColorTheme} onCancelPreview={cancelThemePreview} value={settings.settings.branding.colorTheme ?? "mare"} disabled={cap.manageTheme !== true} onChange={colorTheme=>setSettings({...settings,settings:{...settings.settings,branding:{...settings.settings.branding,colorTheme}}})}/>
            <OrganizationMapStyleCard context={c} disabled={!cap.manage} onEdit={()=>c.navigate("/structure?view=pack&personalizar=organizacao")}/>
            <details className="admin-brand-identity mare-disclosure"><summary>Identidade e logotipo</summary>
            <Field label="Cor da identidade" name="color">
              <input
                type="color"
                disabled={!cap.manage}
                value={settings.settings.branding.color}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    settings: {
                      ...settings.settings,
                      branding: {
                        ...settings.settings.branding,
                        color: e.target.value,
                      },
                    },
                  })
                }
              />
            </Field>
            <Field label="Endereço HTTPS do logotipo" name="logoUrl">
              <input
                type="url"
                disabled={!cap.manage}
                value={settings.settings.branding.logoUrl ?? ""}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    settings: {
                      ...settings.settings,
                      branding: {
                        ...settings.settings.branding,
                        logoUrl: e.target.value || null,
                      },
                    },
                  })
                }
              />
            </Field>
            <label className="admin-check">
              <input
                type="checkbox"
                disabled={!cap.manage}
                checked={
                  settings.settings.branding.showOrganizationName !== false
                }
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    settings: {
                      ...settings.settings,
                      branding: {
                        ...settings.settings.branding,
                        showOrganizationName: e.target.checked,
                      },
                    },
                  })
                }
              />
              Exibir o nome da organização ao lado do logotipo
            </label>
            </details>
            </fieldset>
            <fieldset className="admin-settings-group" hidden={section !== "welcome"} disabled={busy || section !== "welcome"}>
            <EntryChoice structureLabel={structureLabel} value={currentWelcome.destination} modules={settings.settings.modules}
              disabled={!cap.manage || busy || contentConflict} canActivate={!!cap.manage} canImport={owner}
              navigate={c.navigate} activate={changeModule} dirty={hasSettingsDraft}
              onChange={destination => setSettings({
                ...settings,
                settings: { ...settings.settings, onboarding: { ...currentWelcome, destination } },
              })} />
            <div className="admin-preview-layout">
            <div className="admin-welcome-options">
            <h3>Mensagem de boas-vindas</h3>
            <label className="admin-check">
              <input
                type="checkbox"
                disabled={!cap.manage}
                checked={settings.settings.onboarding.enabled}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    settings: {
                      ...settings.settings,
                      onboarding: {
                        ...settings.settings.onboarding,
                        enabled: e.target.checked,
                      },
                    },
                  })
                }
              />
              Mostrar mensagem de boas-vindas
            </label>
            {["title", "body"].map((key, i) => (
              <Field
                key={key}
                label={i === 0 ? "Título de boas-vindas" : ""}
                name={"welcome-" + key}
              >
                {key === "body" ? (
                  <RichTextEditor
                    key={c.bootstrap.organization.id + "-onboarding"}
                    label="Mensagem de boas-vindas"
                    value={settings.settings.onboarding.body}
                    readOnly={!cap.manage}
                    pending={busy}
                    conflict={contentConflict}
                    onChange={(body) =>
                      setSettings({
                        ...settings,
                        settings: {
                          ...settings.settings,
                          onboarding: { ...settings.settings.onboarding, body },
                        },
                      })
                    }
                  />
                ) : (
                  <textarea
                    disabled={!cap.manage}
                    required={key === "title"}
                    value={settings.settings.onboarding[key]}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        settings: {
                          ...settings.settings,
                          onboarding: {
                            ...settings.settings.onboarding,
                            [key]: e.target.value,
                          },
                        },
                      })
                    }
                  />
                )}
              </Field>
            ))}
            <Field label="Exibir mensagem para" name="entry-audience">
              <select
                disabled={!cap.manage}
                value={settings.settings.onboarding.audience ?? "MEMBER"}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    settings: {
                      ...settings.settings,
                      onboarding: {
                        ...settings.settings.onboarding,
                        audience: e.target.value,
                      },
                    },
                  })
                }
              >
                <option value="MEMBER">Somente membros</option>
                <option value="GUEST">Somente convidados</option>
                <option value="ALL">Membros e convidados</option>
              </select>
            </Field>
            <details className="mare-disclosure"><summary>Vídeo e material de apoio</summary>
            {["videoUrl", "attachmentUrl"].map((key) => (
              <Field
                key={key}
                label={
                  key === "videoUrl"
                    ? "Vídeo de apresentação (MP4 por HTTPS)"
                    : "Anexo (link HTTPS)"
                }
                name={key}
              >
                <input
                  type="url"
                  disabled={!cap.manage}
                  value={settings.settings.onboarding[key] ?? ""}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      settings: {
                        ...settings.settings,
                        onboarding: {
                          ...settings.settings.onboarding,
                          [key]: e.target.value || null,
                        },
                      },
                    })
                  }
                />
              </Field>
            ))}
            </details>
            <p>
              Sem mensagem personalizada, a entrada usa as boas-vindas padrão.
              Convidados entram nos recursos compartilhados. Links externos são
              abertos somente por ação da pessoa.
            </p>
            </div>
            <aside className="admin-preview-pane" aria-label="Prévia das boas-vindas">
              <span className="admin-feature-icon"><PanelTop size={22} aria-hidden="true" /></span>
              <p className="admin-preview-caption">Prévia das boas-vindas</p>
              <div className="admin-welcome-sample">
                <small>{settings.settings.name}</small>
                <h3>{currentWelcome.enabled && currentWelcome.title.trim() ? currentWelcome.title : "Boas-vindas"}</h3>
                {currentWelcome.enabled ? <RichTextView value={currentWelcome.body} /> : <p>A entrada usa a mensagem padrão do OrgMap.</p>}
                {currentWelcome.enabled && currentWelcome.videoUrl && <p>Vídeo de apresentação</p>}
                {currentWelcome.enabled && currentWelcome.attachmentUrl && <p>Material de apoio</p>}
                <small>{currentWelcome.enabled ? "Mensagem para " + welcomeAudience.toLocaleLowerCase(locale) + ". " : ""}
                  Depois do login, membros vão para {welcomeUnavailable || welcomeDestination.value === "STRUCTURE" ? structureLabel : welcomeDestination.label}.</small>
              </div>
            </aside>
            </div>
            </fieldset>
            <fieldset className="admin-settings-group" hidden={section !== "organization"} disabled={busy || section !== "organization"}>
            <h3>Informações legais</h3>
            {[
              "name",
              "address",
              "termsUrl",
              "privacyUrl",
              "contactName",
              "contactEmail",
              "contactPhone",
            ].map((key, i) => (
              <Field
                key={key}
                label={
                  [
                    "Nome legal",
                    "Endereço",
                    "Termos de uso (HTTPS)",
                    "Política de privacidade (HTTPS)",
                    "Responsável pela proteção de dados",
                    "E-mail de contato",
                    "Telefone de contato",
                  ][i]
                }
                name={"legal-" + key}
              >
                <input
                  disabled={!cap.manage}
                  type={
                    key.endsWith("Url")
                      ? "url"
                      : key === "contactEmail"
                        ? "email"
                        : key === "contactPhone"
                          ? "tel"
                          : "text"
                  }
                  value={settings.settings.legal[key] ?? ""}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      settings: {
                        ...settings.settings,
                        legal: {
                          ...settings.settings.legal,
                          [key]:
                            e.target.value || (key.endsWith("Url") ? null : ""),
                        },
                      },
                    })
                  }
                />
              </Field>
            ))}
            </fieldset>
            <fieldset className="admin-settings-group" hidden={section !== "profile-display"} disabled={busy || section !== "profile-display"}>
            <legend className="mare-sr-only">Campos visíveis</legend>
            <div className="admin-directory-grid">
              {directorySurfaces.map(({ key, title, limit }) => {
                const visibleFields = fields.filter(field => field.value.visibility === "organization");
                const current: string[] = settings.settings.display[key];
                const selectedFields = current.flatMap(key => visibleFields.find(field => field.value.key === key) ?? []);
                return <section className="admin-directory-card" key={key} aria-labelledby={key + "-title"}>
                  <h3 id={key + "-title"}>{title}</h3>
                  <div className="admin-directory-preview" aria-label={"Prévia " + title.toLowerCase()}>
                    <span className="admin-sample-avatar" aria-hidden="true">AP</span>
                    <div><strong>Alex Pereira</strong>
                      {selectedFields.length ? key === "directoryFields"
                        ? <ul className="admin-directory-tags">{selectedFields.map(field => <li key={field.id}>{field.value.label}</li>)}</ul>
                        : <dl>{selectedFields.map(field => <div key={field.id}><dt>{field.value.label}</dt><dd>Valor de exemplo</dd></div>)}</dl>
                      : <p>Apenas o nome</p>}
                    </div>
                  </div>
                  <p>{current.length} de {limit} campos selecionados</p>
                  {visibleFields.map(field => {
                    const fieldKey = field.value.key;
                    const checked = current.includes(fieldKey);
                    return <label className="admin-check admin-field-choice" key={field.id}><input type="checkbox"
                      disabled={!cap.manage || (!checked && current.length >= limit)} checked={checked}
                      onChange={event => setSettings({ ...settings, settings: { ...settings.settings,
                        display: { ...settings.settings.display, [key]: event.target.checked ? [...current, fieldKey] : current.filter(item => item !== fieldKey) },
                      } })} /><span>{field.value.label}</span></label>;
                  })}
                  {!visibleFields.length && <Button onClick={() => c.navigate("/administration/fields")}>Ver campos de perfil</Button>}
                </section>;
              })}
            </div>
            <p className="muted">Você pode escolher apenas campos visíveis na organização.</p>
            </fieldset>
            <fieldset className="admin-settings-group" hidden={section !== "notifications"} disabled={busy || section !== "notifications"}>
            <div className="admin-setting-feature">
              <span className="admin-feature-icon"><Bell size={22} aria-hidden="true" /></span>
              <div>
                <h3>E-mails de atividade</h3>
                <p>Defina se o OrgMap pode enviar notificações de atividade por e-mail para integrantes da organização.</p>
                <p className="muted">Convites, recuperação de acesso e confirmações de e-mail continuam funcionando.</p>
                <label className="admin-check admin-field-choice">
                  <input type="checkbox" disabled={!cap.manage}
                    checked={settings.settings.notifications?.emailEnabled !== false}
                    onChange={(e) => setSettings({ ...settings, settings: { ...settings.settings,
                      notifications: { ...settings.settings.notifications, emailEnabled: e.target.checked } } })} />
                  Enviar notificações por e-mail
                </label>
              </div>
            </div>
            <div className="admin-related-link">
              <div><strong>Só para você</strong><p>Escolha quais avisos quer receber na sua conta.</p></div>
              <Button onClick={() => c.navigate("/platform/preferences")}>{locale === "pt-BR" ? "Minhas preferências de notificações" : "My notification preferences"} <ArrowUpRight size={14} aria-hidden="true" /></Button>
            </div>
            </fieldset>
            <fieldset className="admin-settings-group" hidden={section !== "privacy"} disabled={busy || section !== "privacy"}>
            <div className="admin-setting-feature">
            <span className="admin-feature-icon"><ShieldCheck size={22} aria-hidden="true" /></span>
            <div><h3>Acesso excepcional</h3><p className="muted">
              A supervisão permite leitura explícita de conteúdo privado. Ela
              não permite edição e não substitui restrições do recurso. A
              alteração fica registrada no histórico de auditoria.
            </p></div></div>
            {Object.entries(settings.settings.oversight).map(([key, val]) => (
              <label className="admin-check admin-field-choice" key={key}>
                <input
                  type="checkbox"
                  disabled={!cap.manage}
                  checked={val as boolean}
                  onChange={(e) => {
                    setOversightConfirmed(false);
                    setSettings({
                      ...settings,
                      settings: {
                        ...settings.settings,
                        oversight: {
                          ...settings.settings.oversight,
                          [key]: e.target.checked,
                        },
                      },
                    });
                  }}
                />
                {key === "readMeeting"
                  ? "Permitir supervisão de reuniões"
                  : "Permitir exportação operacional privada"}
              </label>
            ))}
            {section === "privacy" && settingsDirty && <label className="admin-check">
              <input type="checkbox" checked={oversightConfirmed} onChange={event => setOversightConfirmed(event.target.checked)} />
              {locale === "pt-BR" ? "Revisei o efeito desta alteração na supervisão de conteúdo privado." : "I reviewed how this change affects oversight of private content."}
            </label>}
            <div className="admin-related-link">
              <div><strong>Só para você</strong><p>Consulte quem pode acessar seus indicadores.</p></div>
              <Button onClick={() => c.navigate("/my-indicator-permissions")}>{locale === "pt-BR" ? "Permissões dos meus indicadores" : "My indicator permissions"} <ArrowUpRight size={14} aria-hidden="true" /></Button>
            </div>
            </fieldset>
            {cap.manage && <div className={"admin-settings-actions" + (settingsDirty ? " dirty" : "")}>
              <span role="status">{settingsDirty ? ts("unsaved") : ts("noChanges")}</span>
              <Button disabled={busy || !settingsDirty} onClick={() => {
                setSettings({ ...settings, settings: settingsWithSections(settings.settings, savedSettings.current, [section]) });
                if (section === "privacy") setOversightConfirmed(false);
                setContentConflict(false);
                setError("");
              }}>{locale === "pt-BR" ? "Descartar nesta seção" : "Discard in this section"}</Button>
              <button className="primary" disabled={busy || contentConflict || !settingsDirty || (section === "privacy" && !oversightConfirmed)}>
                {busy ? translate("saving") : locale === "pt-BR" ? "Salvar esta seção" : "Save this section"}
              </button>
            </div>}

          </form>
          {opened("appearance") && cap.manage && <div hidden={!appearanceMode} className="admin-appearance-assets">
            <BrandingSettings key={c.organizationId} organizationId={c.organizationId} transport={brandingTransport} locale={locale} />
          </div>}
          <div className="admin-progressive-settings" hidden={showSettingsForm}>
            {opened("invitations") && <div hidden={section !== "invitations"}>
              {cap.manage && <InvitationManagement key={c.organizationId + ":" + c.bootstrap.membership.id} context={c} onReviewAdmission={focusAdmission} updatedAdmission={updatedAdmission} />}
              <AdmissionPolicySettings context={c} onSaved={setUpdatedAdmission}
                onReturnToLink={returnToLink ? focusRegistrationLink : undefined} />
            </div>}
            {opened("security") && <div hidden={section !== "security"}><CredentialPolicySettings key={c.organizationId} context={c} /></div>}
            {opened("uploads") && <div hidden={section !== "uploads"}><UploadPolicySettings key={c.organizationId} context={c} /></div>}
            {section === "closure" && (owner
              ? <CloseOrganization key={c.organizationId} context={c} />
              : <Notice>{locale === "pt-BR" ? "Somente pessoas proprietárias podem solicitar o encerramento." : "Only organization owners can request closure."}</Notice>)}
          </div>
        </>
      ) : draft ? (
        <form
          className={
            "admin-editor " + (tab === "pages" ? "admin-page-editor" : "")
          }
          onSubmit={save}
        >
          <Button
            className="admin-back"
            disabled={busy}
            onClick={() => editorDirty ? setConfirmDiscard(true) : closeEditor()}
          >
            <ArrowLeft size={16} />
            Voltar
          </Button>
          {confirmDiscard && <Dialog title="Descartar alterações?" onClose={() => setConfirmDiscard(false)}>
            <p>O que foi alterado desde o último salvamento será perdido.</p>
            <div className="form-actions">
              <Button className="danger" onClick={closeEditor}>Descartar alterações</Button>
              <Button className="primary" onClick={() => setConfirmDiscard(false)}>Continuar editando</Button>
            </div>
          </Dialog>}
          {selected && !mayEdit && (
            <Notice>Somente leitura para sua conta.</Notice>
          )}
          {tab === "pages" ? (
            <>
              {selected && <section className="admin-publication-status" aria-labelledby="admin-publication-title">
                <div className="admin-setting-feature">
                  <span className="admin-feature-icon"><Globe2 size={22} aria-hidden="true" /></span>
                  <div>
                    <h2 id="admin-publication-title">Publicação na web</h2>
                    <span className="admin-state-label" data-tone={publicUrl ? "success" : "neutral"}>{publicUrl ? "Publicada" : "Rascunho privado"}</span>
                    <p>{showPublicationReview ? "Confira a prévia antes de publicar esta versão." : pageDirty
                      ? "Salve as alterações para revisar a nova versão."
                      : publicUrl ? "Uma nova revisão pode manter o link público já divulgado." : "Revise a versão salva antes de gerar um link público."}</p>
                    {publicUrl && <div className="admin-publication-link">
                      <a href={publicUrl} target="_blank" rel="noreferrer">Abrir página pública <ArrowUpRight size={14} aria-hidden="true" /></a>
                      {selected.publication && <small>Versão {formatNumber(selected.publication.revision)}</small>}
                    </div>}
                  </div>
                </div>
              </section>}
              <div className="admin-page-title">
                <input
                  autoFocus={!selected}
                  disabled={!mayEdit || busy}
                  aria-label="Título da página"
                  required
                  placeholder="Digite um título"
                  value={draft.title}
                  onChange={(e) => value("title", e.target.value)}
                />
                <span>/</span>
                <input
                  disabled={!mayEdit || busy}
                  aria-label="Endereço da página"
                  required
                  placeholder="url-da-página"
                  value={draft.slug}
                  onChange={(e) => value("slug", e.target.value)}
                />
                {!selected && (
                  <button
                    className="admin-create-page"
                    disabled={busy || !draft.title.trim() || !draft.slug.trim()}
                  >
                    Criar uma página
                  </button>
                )}
              </div>
              {publicUrl && selected?.publication && draft.slug !== selected.publication.slug &&
                <p>Endereço no ar: <strong>{selected.publication.slug}</strong>. O novo endereço só será usado se for escolhido na revisão.</p>}
              {!selected && draft.sections.length === 0 ? (
                <div className="admin-models">
                  <h2>Começar com um modelo</h2>
                  <p>
                    Escolha um layout para começar ou inicie com uma página em
                    branco.
                  </p>
                  <div className="admin-model-grid">
                    {presets.map(({ name, description, Icon, headings }) => (
                      <Button
                        key={name}
                        onClick={() =>
                          value("sections", headings.map(heading => ({ heading, text: "", link: null })))
                        }
                      >
                        <Icon size={21} />
                        <span>
                          <strong>{name}</strong>
                          <small>{description}</small>
                        </span>
                      </Button>
                    ))}
                  </div>
                </div>
              ) : (
                <>
                  {draft.sections.map((s: any, i: number) => (
                    <fieldset key={i} className="admin-section">
                      <legend>Seção {i + 1}</legend>
                      {["heading", "text", "link"].map((key, j) => (
                        <Field
                          key={key}
                          label={["Título", "", "Link HTTPS (opcional)"][j]}
                          name={key + i}
                        >
                          {key === "text" ? (
                            <RichTextEditor
                              key={(selected?.id ?? "new") + "-section-" + i}
                              label="Conteúdo da seção"
                              required
                              readOnly={!mayEdit}
                              pending={busy}
                              conflict={contentConflict}
                              value={s[key]}
                              onChange={(doc) =>
                                value(
                                  "sections",
                                  draft.sections.map((v: any, n: number) =>
                                    n === i ? { ...v, [key]: doc } : v,
                                  ),
                                )
                              }
                            />
                          ) : (
                            <input
                              disabled={busy || !mayEdit}
                              required={key === "heading"}
                              type={key === "link" ? "url" : "text"}
                              value={s[key] ?? ""}
                              onChange={(e) =>
                                value(
                                  "sections",
                                  draft.sections.map((v: any, n: number) =>
                                    n === i
                                      ? { ...v, [key]: e.target.value || null }
                                      : v,
                                  ),
                                )
                              }
                            />
                          )}
                        </Field>
                      ))}
                      <Button
                        disabled={busy || !mayEdit}
                        onClick={() =>
                          value(
                            "sections",
                            draft.sections.filter(
                              (_: any, n: number) => n !== i,
                            ),
                          )
                        }
                      >
                        Remover seção
                      </Button>
                    </fieldset>
                  ))}
                  <Button
                    disabled={busy || !mayEdit}
                    onClick={() =>
                      value("sections", [
                        ...draft.sections,
                        { heading: "", text: "", link: null },
                      ])
                    }
                  >
                    Adicionar seção
                  </Button>
                </>
              )}
            </>
          ) : tab === "fields" ? (
            <>
              {input("Nome do campo", "label")}
              {input("Chave estável", "key")}
              <Field label="Tipo" name="type">
                <select
                  value={draft.type}
                  onChange={(e) => value("type", e.target.value)}
                >
                  {Object.entries({
                    text: "Texto",
                    number: "Número",
                    boolean: "Sim / não",
                    date: "Data",
                    select: "Seleção única",
                    multi: "Seleção múltipla",
                  }).map(([k, v]) => (
                    <option value={k} key={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </Field>
              {["select", "multi"].includes(draft.type) && (
                <Field label="Opções (uma por linha)" name="options">
                  <textarea
                    value={draft.options.join("\n")}
                    onChange={(e) =>
                      value("options", e.target.value.split("\n"))
                    }
                  />
                </Field>
              )}
              {check("Obrigatório", "required")}
              {check("Valor bloqueado para edição", "locked")}
            </>
          ) : tab === "groups" ? (
            <>
              {input("Nome do grupo", "name")}
              <Field label="Grupo superior" name="parentId">
                <select
                  value={draft.parentId ?? ""}
                  onChange={(e) => value("parentId", e.target.value || null)}
                >
                  <option value="">Sem grupo superior</option>
                  {rows
                    .filter((r) => r.id !== selected?.id)
                    .map((r) => (
                      <option value={r.id} key={r.id}>
                        {r.value.name}
                      </option>
                    ))}
                </select>
              </Field>
              <fieldset>
                <legend>Pessoas do grupo</legend>
                <Field label="Buscar pessoas para o grupo" name="group-person-query">
                  <input type="search" value={groupPersonQuery} onChange={event => setGroupPersonQuery(event.target.value)} />
                </Field>
                <p role="status">{formatNumber(draft.memberIds.length)} selecionadas</p>
                {c.members.filter(member => member.displayName.toLocaleLowerCase(locale).includes(groupPersonQuery.trim().toLocaleLowerCase(locale))).map((m) => (
                  <label className="admin-check" key={m.id}>
                    <input
                      type="checkbox"
                      checked={draft.memberIds.includes(m.id)}
                      onChange={(e) =>
                        value(
                          "memberIds",
                          e.target.checked
                            ? [...draft.memberIds, m.id]
                            : draft.memberIds.filter(
                                (id: string) => id !== m.id,
                              ),
                        )
                      }
                    />
                    {m.displayName}
                  </label>
                ))}
              </fieldset>
            </>
          ) : tab === "profiles" ? (
            <>
              {memberSelect("Pessoa", "memberId")}
              {memberSelect("Pessoa gestora", "managerId", true)}
              {fields
                .filter(
                  (f) =>
                    f.value.visibility !== "private" ||
                    draft.memberId === c.bootstrap.membership.id,
                )
                .map((f) => (
                  <Field key={f.id} label={f.value.label} name={f.value.key}>
                    {f.value.type === "boolean" ? (
                      <input
                        type="checkbox"
                        disabled={f.value.locked}
                        checked={draft.values[f.value.key] === true}
                        onChange={(e) =>
                          value("values", {
                            ...draft.values,
                            [f.value.key]: e.target.checked,
                          })
                        }
                      />
                    ) : ["select", "multi"].includes(f.value.type) ? (
                      <select
                        multiple={f.value.type === "multi"}
                        disabled={f.value.locked}
                        value={
                          draft.values[f.value.key] ??
                          (f.value.type === "multi" ? [] : "")
                        }
                        onChange={(e) =>
                          value("values", {
                            ...draft.values,
                            [f.value.key]:
                              f.value.type === "multi"
                                ? Array.from(
                                    e.target.selectedOptions,
                                    (x) => x.value,
                                  )
                                : e.target.value,
                          })
                        }
                      >
                        {f.value.type === "select" && (
                          <option value="">Selecione</option>
                        )}
                        {f.value.options.map((o: string) => (
                          <option key={o}>{o}</option>
                        ))}
                      </select>
                    ) : (
                      <input
                        disabled={f.value.locked}
                        required={f.value.required}
                        type={
                          f.value.type === "number"
                            ? "number"
                            : f.value.type === "date"
                              ? "date"
                              : "text"
                        }
                        value={draft.values[f.value.key] ?? ""}
                        onChange={(e) =>
                          value("values", {
                            ...draft.values,
                            [f.value.key]:
                              f.value.type === "number" && e.target.value !== ""
                                ? Number(e.target.value)
                                : e.target.value,
                          })
                        }
                      />
                    )}
                  </Field>
                ))}
            </>
          ) : tab === "templates" ? (
            <>
              {input("Nome do modelo", "name")}
              {fields.map((f) => (
                <label className="admin-check" key={f.id}>
                  <input
                    type="checkbox"
                    checked={draft.fields.includes(f.id)}
                    onChange={(e) =>
                      value(
                        "fields",
                        e.target.checked
                          ? [...draft.fields, f.id]
                          : draft.fields.filter((id: string) => id !== f.id),
                      )
                    }
                  />
                  {f.value.label}
                </label>
              ))}
            </>
          ) : tab === "policies" ? (
            <>
              <Field label="Política" name="key">
                <select
                  disabled={!!selected}
                  value={draft.key}
                  onChange={(e) => {
                    const next = {
                      ...draft,
                      key: e.target.value,
                      value:
                        e.target.value === "governance.method"
                          ? "MANUAL_FACILITATED"
                          : false,
                    };
                    if (e.target.value === "governance.method")
                      next.reviewDurationHours = next.reviewDurationHours ?? 168;
                    else delete next.reviewDurationHours;
                    setDraft(next);
                  }}
                >
                  {Object.entries(policyLabels)
                    .filter(
                      ([key]) =>
                        (key === "governance.method" && cap.governancePolicy) ||
                        (key === "structure.collectiveManagement" &&
                          cap.collectivePolicy) ||
                        key === draft.key,
                    )
                    .map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                </select>
              </Field>
              {!operationalPolicy ? (
                <Notice>
                  Política não operacional. O registro e suas revisões foram
                  preservados para consulta.
                </Notice>
              ) : (
                <>
                  {draft.key === "governance.method" ? (
                    <>
                      <Field label="Método" name="value">
                        <select
                          value={draft.value}
                          onChange={(e) => value("value", e.target.value)}
                        >
                          {Object.entries(methodLabels).map(([key, label]) => (
                            <option key={key} value={key}>
                              {label}
                            </option>
                          ))}
                        </select>
                      </Field>
                      <Field
                        label="Período de objeção (horas)"
                        name="reviewDurationHours"
                      >
                        <input
                          type="number"
                          min={1}
                          max={8760}
                          required
                          value={draft.reviewDurationHours ?? 168}
                          onChange={(e) =>
                            value(
                              "reviewDurationHours",
                              Number(e.target.value),
                            )
                          }
                        />
                      </Field>
                    </>
                  ) : (
                    check("Habilitar gestão coletiva", "value")
                  )}
                  {check(
                    "Permitir ajustes locais nos círculos",
                    "allowOverride",
                  )}
                </>
              )}
            </>
          ) : (
            <>
              {memberSelect("Pessoa", "memberId")}
              <Field label="Permissão" name="action">
                <select
                  value={draft.action}
                  onChange={(e) => value("action", e.target.value)}
                >
                  {[
                    "settings",
                    "policy",
                    "field",
                    "template",
                    "group",
                    "profile",
                    "page",
                  ].map((k) => (
                    <option key={k} value={k + ".manage"}>
                      {ts(permissionKeys[k])}
                    </option>
                  ))}
                  <option value="organogram.manage">Manter o organograma</option>
                  <option value="organogram.import">Conciliar importações do organograma</option>
                  <option value="positions.manage">Manter fichas de cargo</option>
                  <option value="positions.salary">Acessar faixas salariais</option>
                  <option value="positions.practice">Conduzir escuta de prática</option>
                </select>
              </Field>
            </>
          )}
          {["fields", "profiles"].includes(tab) && (
            <Field label="Visibilidade" name="visibility">
              <select
                value={draft.visibility}
                onChange={(e) => value("visibility", e.target.value)}
              >
                <option value="organization">Organização</option>
                <option value="private">
                  Privado — somente a própria pessoa
                </option>
              </select>
            </Field>
          )}
          <div className={"form-actions" + (tab === "pages" ? " admin-publication-actions" : "")}>
            {(tab !== "pages" || (selected && pageDirty)) && (
              <button
                className={tab !== "pages" || pageDirty ? "primary" : undefined}
                disabled={busy || contentConflict || !mayEdit || (tab === "pages" && !pageDirty)}
              >
                {busy
                  ? translate("saving")
                  : tab === "pages" && !selected
                    ? "Criar uma página"
                    : translate("save")}
              </button>
            )}
            {selected && tab === "fields" && (
              <Button
                disabled={busy || contentConflict || !mayEdit}
                onClick={() =>
                  void run(async () =>
                    setPlan(
                      (
                        await c.api<any>(
                          base + "/fields/" + selected.id + "/plan",
                          {
                            method: "POST",
                            body: { value: draft },
                            version: selected.version,
                          },
                        )
                      ).data,
                    ),
                  )
                }
              >
                Verificar alteração de schema
              </Button>
            )}
            {selected && tab === "pages" && !showPublicationReview && (
              <Button className={pageDirty ? undefined : "primary"} disabled={busy || contentConflict || !mayEdit || pageDirty}
                onClick={() => void run(async () => {
                  const res = await c.api<any>(base + "/pages/" + selected.id + "/preview", {
                    method: "POST", body: {}, version: selected.version,
                  });
                  setChangePublicAddress(false);
                  setPreview(res.data);
                })}>Pré-visualizar versão salva</Button>
            )}
          </div>
          {plan && (
            <Notice>
              {plan.canApply
                ? "Alteração compatível. Os valores existentes serão preservados."
                : `Alteração bloqueada: ${plan.incompatible.length} perfis incompatíveis. Corrija os valores antes de alterar o tipo.`}
            </Notice>
          )}
          {showPublicationReview && (
            <article className="admin-preview">
              <p className="muted">Prévia da versão {preview.revision}</p>
              <h2 tabIndex={-1} ref={previewTitle}>{preview.snapshot.title}</h2>
              {preview.snapshot.sections.map((s: any, i: number) => (
                <section key={i}>
                  <h2>{s.heading}</h2>
                  <RichTextView value={s.text} />
                  {s.link && (
                    <a href={s.link} rel="noreferrer" target="_blank">
                      Saiba mais
                    </a>
                  )}
                </section>
              ))}
              {publicUrl && selected?.publication && (
                <div className="admin-publication-address">
                  <p>O endereço atual continua funcionando após publicar esta revisão.</p>
                  {preview.snapshot.slug !== selected.publication.slug && <label className="admin-check">
                    <input type="checkbox" checked={changePublicAddress} disabled={busy}
                      onChange={event => setChangePublicAddress(event.target.checked)} />
                    Usar o novo endereço e invalidar o link anterior
                  </label>}
                  {changePublicAddress && <p>Novo endereço da página: <strong>{preview.snapshot.slug}</strong></p>}
                </div>
              )}
              {selected && <div className="admin-publication-review-actions">
                <Button disabled={busy} onClick={() => setPreview(null)}>Voltar à edição</Button>
                <Button className="primary" disabled={busy || contentConflict || !mayEdit}
                  onClick={() => void run(async () => {
                    const res = await c.api<any>(base + "/pages/" + selected.id + "/publish", {
                      method: "POST",
                      body: { approvedRevision: preview.revision, reusePublishedAddress: Boolean(publicUrl && !changePublicAddress) },
                      version: selected.version,
                    });
                    setPublicUrl(res.data.url);
                    const page: Row = {
                      ...res.data.page,
                      capabilities: selected.capabilities,
                      publication: { active: true, revision: res.data.revision, slug: res.data.url.split("/").at(-1), token: res.data.apiUrl.split("/").at(-1) },
                    };
                    setSelected(page);
                    setRows(old => old.map(row => row.id === page.id ? page : row));
                    setPreview(null);
                    setConfirmRevoke(false);
                    c.notify("Versão publicada.");
                  })}>Publicar versão revisada</Button>
              </div>}
            </article>
          )}
          {tab === "pages" && publicUrl && selected && mayEdit && <div className="admin-publication-revoke">
            {!confirmRevoke ? <Button disabled={busy || contentConflict} onClick={() => setConfirmRevoke(true)}>Revogar publicação</Button> :
              <div role="group" aria-label="Confirmar revogação da publicação">
                <p>O link atual deixará de funcionar. O conteúdo continuará disponível para edição.</p>
                <Button disabled={busy} onClick={() => setConfirmRevoke(false)}>Manter publicada</Button>
                <Button className="danger" disabled={busy || contentConflict} onClick={() => void run(async () => {
                  const res = await c.api<any>(base + "/pages/" + selected.id + "/unpublish", {
                    method: "POST", body: {}, version: selected.version,
                  });
                  const page = { ...res.data.page, capabilities: selected.capabilities };
                  setPublicUrl("");
                  setSelected(page);
                  setRows(old => old.map(row => row.id === page.id ? page : row));
                  setPreview(null);
                  setConfirmRevoke(false);
                  c.notify("Publicação revogada.");
                })}>Confirmar revogação</Button>
              </div>}
          </div>}
          {selected && (selected.capabilities?.history ?? cap.manage) && (
            <>
              <Button
                onClick={() =>
                  void run(async () =>
                    setHistory(
                      (
                        await c.api<any>(
                          base + "/" + tab + "/" + selected.id + "/history",
                        )
                      ).data.items,
                    ),
                  )
                }
              >
                Ver histórico
              </Button>
              {history.map((h) => (
                <details key={h.version}>
                  <summary>
                    {translate("version", { version: formatNumber(h.version) })}{" "}
                    · {formatInstant(h.created_at)}
                  </summary>
                  <HistoryValue
                    data={h.value}
                    reference={(id) =>
                      c.members.find((m) => m.id === id)?.displayName ??
                      fields.find((f) => f.id === id || f.value.key === id)
                        ?.value.label ??
                      rows.find((r) => r.id === id)?.value.name ??
                      "Referência indisponível"
                    }
                  />
                </details>
              ))}
            </>
          )}
        </form>
      ) : visibleRows.length === 0 ? (
        search || !emptyCopy[tab] ? (
          <div className="admin-empty" role="status">
            <span className="admin-empty-icon"><Search size={22} /></span>
            <h2>{search ? translate("noResults") : translate("noRecords")}</h2>
          </div>
        ) : (
          <div className="admin-empty">
            {(() => {
              const Icon = emptyCopy[tab].Icon;
              return <span className="admin-empty-icon" aria-hidden="true"><Icon size={24} strokeWidth={1.75} /></span>;
            })()}
            <h2>{ts(emptyCopy[tab].title)}</h2>
            <p>{ts(emptyCopy[tab].body)}</p>
            {tab === "templates" && fields.length === 0 && (
              <p className="admin-empty-note">{ts("templatesNeedFields")}</p>
            )}
            {tab === "templates" && fields.length === 0 ? (
              <Button className="primary" onClick={() => c.navigate("/administration/fields")}>
                {ts("permField")}
                <ArrowRight size={16} />
              </Button>
            ) : cap.create && (
              <Button className="primary" onClick={() => edit()}>
                <Plus size={16} />
                {ts(emptyCopy[tab].action)}
              </Button>
            )}
          </div>
        )
      ) : (
        <div className="admin-list">
          {visibleRows.map((row) => (
            <div className="admin-row admin-collection-row" key={row.id}>
              <span className="admin-feature-icon"><RowIcon size={17} aria-hidden="true" /></span>
              <div>
                <strong>
                  {tab === "grants" ? c.members.find((m) => m.id === (row as any).member_id)?.displayName ?? ts("unknownPerson") : row.value?.title ??
                    row.value?.name ??
                    row.value?.label ??
                    policyLabels[row.value?.key] ??
                    row.value?.key ??
                    c.members.find((m) => m.id === row.value?.memberId)
                      ?.displayName ??
                    (row as any).action}
                </strong>
                <div className="admin-collection-meta">
                  {tab === "pages" ? <>
                    <span className="admin-state-label" data-tone={row.publication?.active ? "success" : "neutral"}>
                      {row.publication?.active ? "Publicado" : "Rascunho"}
                    </span>
                    <small>{row.publication?.active ? "Versão pública " + formatNumber(row.publication.revision) : "Versão " + formatNumber(row.version)}</small>
                  </> : tab === "grants" ? <>
                    <span className="admin-state-label" data-tone={(row as any).active ? "success" : "neutral"}>{(row as any).active ? "Ativa" : ts("grantRevoked")}</span>
                    <small>{permissionKeys[String((row as any).action).split(".")[0]]
                      ? ts(permissionKeys[String((row as any).action).split(".")[0]]) : String((row as any).action)}</small>
                  </> : <small>{
                    tab === "groups" ? formatNumber(row.value?.memberIds?.length ?? 0) + " integrantes"
                    : tab === "templates" ? formatNumber(row.value?.fields?.length ?? 0) + " campos"
                    : tab === "fields" ? [readableValue(row.value?.type), row.value?.visibility === "private" ? "Privado" : "Organização", row.value?.required ? "Obrigatório" : "Opcional"].join(" · ")
                    : row.value?.visibility === "private" ? "Privado"
                    : row.value?.managerId ? "Gestão: " + (c.members.find(m => m.id === row.value.managerId)?.displayName ?? "Pessoa indisponível")
                    : translate("version", { version: formatNumber(row.version) })
                  }</small>}
                </div>
              </div>
              {tab === "grants" ? (
                <Button
                  disabled={busy || !(row as any).active}
                  onClick={() => { setError(""); setGrantToRevoke(row); }}
                >
                  {(row as any).active ? "Revogar" : "Revogado"}
                </Button>
              ) : (
                <Button onClick={() => edit(row)}>Abrir</Button>
              )}
            </div>
          ))}
        </div>
      )}
      {grantToRevoke && <Dialog title="Revogar permissão administrativa?" hideClose={busy}
        onClose={() => { if (!busy) setGrantToRevoke(null); }}>
        <p><strong>{c.members.find(member => member.id === (grantToRevoke as any).member_id)?.displayName ?? ts("unknownPerson")}</strong></p>
        <p>A concessão de <strong>{permissionKeys[String((grantToRevoke as any).action).split(".")[0]]
          ? ts(permissionKeys[String((grantToRevoke as any).action).split(".")[0]]) : String((grantToRevoke as any).action)}</strong> será revogada. Outras autorizações da pessoa continuam valendo.</p>
        {error && <Notice>{error}</Notice>}
        <div className="form-actions">
          <Button className="danger" disabled={busy} onClick={() => void run(async () => {
            await c.api(base + "/grants/" + grantToRevoke.id + "/revoke", {
              method: "POST", body: {}, version: grantToRevoke.version,
            });
            setGrantToRevoke(null);
            setStamp(value => value + 1);
          })}>Confirmar revogação</Button>
          <Button className="primary" disabled={busy} onClick={() => setGrantToRevoke(null)}>Manter permissão</Button>
        </div>
      </Dialog>}
    </section></SettingsFrame>
  );
}
export const feature: FeatureDefinition = {
  ...administrationMetadata,
  Component: ({ context }) => context.path.split(/[?#]/, 1)[0].replace(/\/$/, "") === settingsHome
    ? <SettingsFrame context={context} />
    : <Administration context={context} />,
  sidebar: Navigation,
};
