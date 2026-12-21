// Apply only to the isolated checkout. Keep the local source available for review.
import { existsSync, readFileSync, writeFileSync, copyFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { addDeliberationMenu, addGovernanceCommands, governanceComposer, governanceMenus } from "./governance-composer.mjs";
import { friendSelector, friendSelectorStyle, showFriendHandles, styleFriendHandles } from "./friend-identities.mjs";
import { localOrigins, bindOrigins, forkRoot, standalone } from "./local-origins.mjs";
import { patchSpaceDialog } from "./space-dialog.mjs";
import { patchVisualIcons } from "./visual-icons.mjs";
import { patchNavigation } from "./navigation.mjs";
import { patchPreLogin } from "./pre-login.mjs";
import { patchConversationStart } from "./conversation-start.mjs";
import { patchEmbeddedBoot } from "./embedded-boot.mjs";
// ORGMAP_FLUXER_SHELL_ORIGIN optionally pins the production shell origin;
// without it, QA keeps the legacy local coordinates.
const coordinates = localOrigins(process.env);
const root = forkRoot();
const previousFile = new URL(coordinates.legacy ? "../last-origins.json" : ".orgmap-last-origins.json", root);
const previous = existsSync(previousFile)
  ? localOrigins(JSON.parse(readFileSync(previousFile, "utf8")))
  : localOrigins({});

const revision = execFileSync("git", ["rev-parse", "HEAD"], {
  cwd: fileURLToPath(root),
  encoding: "utf8",
}).trim();
if (revision !== "73f52a332d410bdb102bb266075560c2af54d987")
  throw Error("Revise a versão do upstream antes de aplicar o adaptador.");
function amend(path, match, replacement) {
  const file = new URL(path, root),
    text = readFileSync(file, "utf8");
  const existing = bindOrigins(replacement, previous);
  replacement = bindOrigins(replacement, coordinates);
  if (text.includes(replacement)) return;
  if (existing !== replacement && text.split(existing).length === 2) {
    writeFileSync(file, text.replace(existing, () => replacement));
    return;
  }
  if (text.split(match).length !== 2)
    throw Error("Revisar ponto de integração em " + path);
  writeFileSync(file, text.replace(match, () => replacement));
}
const composerFile = new URL(governanceComposer, root);
const composerSource = readFileSync(composerFile, "utf8");
const composerWithCommands = addDeliberationMenu(addGovernanceCommands(composerSource));
if (composerSource !== composerWithCommands) writeFileSync(composerFile, composerWithCommands);
const mobilePager = "fluxer_app/src/features/app/components/layout/MobileChatPager.tsx";
const settledOnList = "if (Math.abs(pager.scrollLeft) > 1) return;";
amend(mobilePager, settledOnList, [
  settledOnList,
  "if (document.documentElement.hasAttribute('data-orgmap-deliberation-panel')) {",
  "\tpager.scrollLeft = chatRestLeft(pager);",
  "\treturn;",
  "}",
].join("\n\t\t\t"));
for (const [path, patch] of [...governanceMenus, [friendSelector, showFriendHandles], [friendSelectorStyle, styleFriendHandles]]) {
  const file = new URL(path, root);
  const original = readFileSync(file, "utf8");
  const updated = patch(original);
  if (updated !== original) writeFileSync(file, updated);
}
const modal = "fluxer_app/src/features/channel/components/modals/ChannelCreateModal.tsx";
const sidebar = "fluxer_app/src/features/app/components/layout/ChannelListContent.tsx";
const links = "fluxer_app/src/features/channel/commands/LinkChannelCommands.ts";
const licenseHeader = "// SPDX-License-Identifier: AGPL-3.0-or-later";
// The deferred boot remains experimental until paired first-editor timings improve.
if (process.env.ORGMAP_FLUXER_DEFER_BOOT === "1") {
  patchEmbeddedBoot(amend, standalone);
} else if (readFileSync(new URL("fluxer_app/src/app/AppBootstrap.tsx", root), "utf8").includes("function loadMessagingAndVoice()")) {
  throw Error("Use um checkout limpo do Fluxer para desativar ORGMAP_FLUXER_DEFER_BOOT.");
}
patchPreLogin(amend, standalone);
patchConversationStart(amend, standalone);
copyFileSync(
  new URL("../../packages/contracts/fluxer-bridge.ts", import.meta.url),
  new URL("fluxer_app/src/orgmap-bridge.ts", root),
);
const receiveResource = `			const data = fromOrgMap(e, window.parent, shell);
			if(data?.type !== 'orgmap:resource' || !pendingObject.current || data.request !== pendingObject.current)return;
			pendingObject.current = '';
			const {kind,id,title}=data;
			if((kind !== 'page' && kind !== 'board') || title === undefined || !id)return;
`;
for (const path of [modal, sidebar, links]) {
  // Upgrade a previously patched checkout before matching the current snippets.
  const file = new URL(path, root);
  const source = readFileSync(file, "utf8");
  let upgraded = source.replaceAll(/window\.parent\.postMessage\(\{type:(?= ?'orgmap:)/g, "toOrgMap({type:")
    .replace(`			if(e.source !== window.parent || e.origin !== shell || e.data?.type !== 'orgmap:resource' || !pendingObject.current || e.data.request !== pendingObject.current)return;
			pendingObject.current = '';
			const {kind,id,title}=e.data;
			if(!['page','board'].includes(kind) || typeof title!=='string' || typeof id!=='string' || !/^[a-f0-9-]{36}$/i.test(id))return;
`, receiveResource);
  if (path === sidebar) {
    // Earlier forks opened the native modal directly from this same button.
    upgraded = upgraded
      .replace("import {ChannelCreateModal} from '@app/features/channel/components/modals/ChannelCreateModal';\n", "")
      .replace("ModalCommands.push(ModalCommands.modal(()=><ChannelCreateModal guildId={guild.id}/>));",
        bindOrigins("toOrgMap({type:'orgmap:open-space-modal',guildId:guild.id},'http://qa.orgmap.localhost:5289');", previous));
  }
  if (upgraded !== source) writeFileSync(file, upgraded);
  const names = path === modal ? "fromOrgMap, toOrgMap" : "toOrgMap";
  amend(path, licenseHeader, licenseHeader + "\nimport {" + names + "} from '@app/orgmap-bridge';");
}
patchSpaceDialog(amend, modal);
const marker = "openingLinkChannelIds.add(channel.id);";
amend(
  links,
  marker,
  `// OrgMap QA: a linked page belongs to the parent shell. The parent verifies its catalog.
	const orgmapOrigin = 'http://qa.orgmap.localhost:5289';
	if (window.parent !== window && channel.url.startsWith(orgmapOrigin + '/channels/')) {
		const pageId = channel.url.slice(orgmapOrigin.length + '/channels/'.length);
		if (/^[a-f0-9-]{36}$/i.test(pageId)) {
			toOrgMap({type: 'orgmap:open-channel-page', pageId}, orgmapOrigin);
			return true;
		}
	}
    if (window.parent !== window && channel.url.startsWith(orgmapOrigin + '/boards/')) {
         const boardId = channel.url.slice(orgmapOrigin.length + '/boards/'.length);
         if (/^[a-f0-9-]{36}$/i.test(boardId)) {
             toOrgMap({type:'orgmap:open-board', boardId}, orgmapOrigin);
             return true;
         }
    }
    ` + marker,
);
const manrope = readFileSync(
  new URL("../../web/public/landing/manrope.woff2", import.meta.url),
).toString("base64");
writeFileSync(
  new URL("fluxer_app/src/orgmap-mare.css", root),
  `@font-face{font-family:Manrope;src:url(data:font/woff2;base64,${manrope}) format('woff2');font-weight:200 800;font-display:swap}\n` +
    readFileSync(new URL("./mare.css", import.meta.url), "utf8") + "\n" +
    readFileSync(new URL("./navigation.css", import.meta.url), "utf8"),
);
amend(
  "fluxer_app/src/index.tsx",
  "// SPDX-License-Identifier: AGPL-3.0-or-later",
  "// SPDX-License-Identifier: AGPL-3.0-or-later\nimport './orgmap-mare.css';",
);
writeFileSync(
  new URL("fluxer_app/src/orgmap-embedded.ts", root),
  bindOrigins(readFileSync(new URL("./embedded-client.ts", import.meta.url), "utf8"), coordinates)
    .replace('"../../packages/contracts/fluxer-bridge"', '"./orgmap-bridge"'),
);
amend(
  "fluxer_app/src/index.tsx",
  "import './orgmap-mare.css';",
  "import './orgmap-mare.css';\nimport {connectOrgMap} from './orgmap-embedded';\nconnectOrgMap();",
);
const icons = "fluxer_app/src/features/channel/components/ChannelIcon.tsx";
amend(
  icons,
  "import {AtIcon, CaretDownIcon,",
  "import {FileTextIcon, SquaresFourIcon, AtIcon, CaretDownIcon,",
);
amend(
  icons,
  "export interface ChannelIconSource {",
  "export interface ChannelIconSource {\n url?: string | null;",
);
amend(
  icons,
  "return pick(channel, LinkChannelIcon, LockedLinkChannelIcon, MatureLinkChannelIcon);",
  `const src=channel.url;
            const glyph=src?.startsWith('http://qa.orgmap.localhost:5289/channels/')?FileTextIcon:src?.startsWith('http://qa.orgmap.localhost:5289/boards/')?SquaresFourIcon:LinkChannelIcon;
            return pick(channel, glyph, LockedLinkChannelIcon, MatureLinkChannelIcon);`,
);
for (const file of ["rspack.config.mjs", "scripts/build/Config.tsx"]) {
  amend(
    "fluxer_app/" + file,
    "const DIST_DIR = path.join(ROOT_DIR, 'dist');",
    "const DIST_DIR = path.join(ROOT_DIR, process.env.ORGMAP_NEXT === '1' ? 'dist-orgmap' : 'dist');",
  );
}
amend(
  "fluxer_app/src/features/auth/flow/AuthLoginLayout.tsx",
  "ssoEnforced: isSsoEnforced,",
  "ssoEnforced: isSsoEnforced || (window.parent !== window && location.origin === 'http://localhost:18780'),",
);
amend(
  "fluxer_app/src/features/auth/flow/AuthLoginLayout.tsx",
  "const isSsoEnforced = isSsoLoginEnforced(ssoConfig);",
  "const isSsoEnforced = isSsoLoginEnforced(ssoConfig) || (window.parent !== window && location.origin === 'http://localhost:18780' && isInstanceSsoAvailable(ssoConfig));",
);
amend(
  modal,
  "import {useRef, useState} from 'react';",
  "import {useEffect, useRef, useState} from 'react';",
);
amend(
  modal,
  "const submitting = form.formState.isSubmitting;",
  `const submitting = form.formState.isSubmitting;
	const pendingObject = useRef('');
    const [resource,setResource]=useState<{kind:string;title:string}|null>(null);
	const embedded = window.parent !== window && location.origin === 'http://localhost:18780';
	const shell = 'http://qa.orgmap.localhost:5289';
	useEffect(() => {
		if (!embedded) return;
		const receive = (e: MessageEvent) => {
${receiveResource}			setResource({kind,title});
            form.setValue('type',String(ChannelTypes.GUILD_LINK));
			form.setValue('url',shell+(kind==='page'?'/channels/':'/boards/')+id);
			form.setValue('name',title.slice(0,100),{shouldValidate:true});
		};
		window.addEventListener('message',receive);
		return ()=>window.removeEventListener('message',receive);
	},[embedded,form]);`,
);
amend(
  modal,
  '<section className={styles.section} data-flx="channel.channel-create-modal.channel-type-section">',
  `{embedded && <button type="button" data-orgmap-add="" onClick={()=>{
    pendingObject.current=crypto.randomUUID();
    toOrgMap({type:'orgmap:pick',guildId,request:pendingObject.current},shell)
  }}>{resource ? <span><small>{resource.kind==='page'?'Página da Base':'Quadro'}</small>{resource.title}</span> : 'Adicionar página ou quadro'} <span aria-hidden="true">{resource?'Trocar':'↗'}</span></button>}
  {resource && <p data-orgmap-caption="">O atalho será visível na comunidade. Cada pessoa mantém seu acesso original ao conteúdo.</p>}
  {!resource &&
  <section className={styles.section} data-flx="channel.channel-create-modal.channel-type-section">`,
);
amend(modal, "</section>", "</section>}");
amend(
  modal,
  "{channelType === ChannelTypes.GUILD_LINK && (",
  '{resource && <input type="hidden" {...form.register("url")} />}\n{!resource && channelType === ChannelTypes.GUILD_LINK && (',
);
amend(
  modal,
  "label={i18n._(CHANNEL_NAME_DESCRIPTOR)}",
  'label={resource?"Nome na barra lateral":i18n._(CHANNEL_NAME_DESCRIPTOR)}',
);
amend(
  modal,
  "title={i18n._(step === 'access' ? ADD_MEMBERS_OR_ROLES_DESCRIPTOR : CREATE_CHANNEL_DESCRIPTOR)}",
  'title={embedded && step === "details" ? (resource ? "Adicionar atalho" : "Criar espaço") : i18n._(step === \'access\' ? ADD_MEMBERS_OR_ROLES_DESCRIPTOR : CREATE_CHANNEL_DESCRIPTOR)}',
);
amend(
  modal,
  "{i18n._(privateSelected ? NEXT_DESCRIPTOR : CREATE_CHANNEL_DESCRIPTOR)}",
  '{resource ? "Adicionar atalho" : i18n._(privateSelected ? NEXT_DESCRIPTOR : CREATE_CHANNEL_DESCRIPTOR)}',
);
amend(
  sidebar,
  "import Permission from '@app/features/permissions/state/Permission';",
  "import Permission from '@app/features/permissions/state/Permission';\nimport {PlusIcon as AddSpaceIcon} from '@phosphor-icons/react';",
);
amend(
  sidebar,
  "{showTrailingDropZone && (",
  `{window.parent !== window && ((Permission.getGuildPermissions(guild.id) ?? 0n) & Permissions.MANAGE_CHANNELS) !== 0n && (
 <button type="button" data-orgmap-create="" onClick={()=>{
    toOrgMap({type:'orgmap:resume'},'http://qa.orgmap.localhost:5289');
    toOrgMap({type:'orgmap:open-space-modal',guildId:guild.id},'http://qa.orgmap.localhost:5289');
 }}>
   <AddSpaceIcon size={18} weight="bold" aria-hidden/>Adicionar espaço
 </button>
)}
{showTrailingDropZone && (`,
);
const guildsLayout =
  "fluxer_app/src/features/app/components/layout/GuildsLayout.tsx";
amend(
  guildsLayout,
  "{!isVoiceCallFullscreenActive && (!mobileLayout.enabled || showGuildListOnMobile) && (",
  "{window.parent === window && !isVoiceCallFullscreenActive && (!mobileLayout.enabled || showGuildListOnMobile) && (",
);
const theme = "fluxer_app/src/features/theme/state/Theme.ts";
amend(
  theme,
  "class Theme {",
  `class Theme {
  orgMapPreference: ExplicitTheme | null = null;
`,
);
amend(
  theme,
  "this.initSystemThemeDetection();",
  `this.initSystemThemeDetection();
        if (window.parent !== window) {
          const follow = () => runInAction(()=>{
            const mode = document.documentElement.dataset.orgmapTheme;
            this.orgMapPreference = mode==='dark' ? ThemeTypes.DARK : mode==='light' ? ThemeTypes.LIGHT : null;
          });
          window.addEventListener('orgmap:theme',follow);
          follow();
        }`,
);
amend(
  theme,
  "get effectiveTheme(): ExplicitTheme {",
  "get effectiveTheme(): ExplicitTheme {\n        if(this.orgMapPreference)return this.orgMapPreference;",
);
amend(
  theme,
  "if (theme !== null) {",
  "if (theme !== null && !this.orgMapPreference) {",
);
const { createRequire } = await import("node:module");
const lucide = createRequire(import.meta.url)("lucide-react");
const lineIcons = Object.fromEntries(
  [
    "Hash",
    "FileText",
    "LayoutGrid",
    "Volume2",
    "MessagesSquare",
    "Megaphone",
    "Users",
    "PanelRightClose",
    "PanelRightOpen",
    "Search",
    "Pin",
    "X",
    "Ellipsis",
    "Bell",
    "Star",
    "Inbox",
    "Maximize2",
    "Settings",
    "Plus",
    "ChevronDown",
    "Paperclip",
    "Smile",
    "Send",
    "MessageSquare",
    "Pencil",
    "Bookmark",
    "AtSign",
    "Image",
  ].map((name) => {
    const nodes = lucide[name]?.render?.({}, null)?.props?.iconNode;
    if (!Array.isArray(nodes) || nodes.length === 0) {
      throw Error("ORGMAP_ICONS_EXTRACTION_FAILED:" + name);
    }
    return [name, nodes];
  }),
);
const license = readFileSync(
  new URL("../../node_modules/lucide-react/LICENSE", import.meta.url),
  "utf8",
);
writeFileSync(
  new URL("fluxer_app/src/orgmap-icons.tsx", root),
  `/* Lucide • ${license} */
import React from 'react';
const icons:Record<string, Array<[string, Record<string,string>]>>=${JSON.stringify(lineIcons)};
export const glyph=(name:string)=>React.forwardRef<SVGSVGElement,any>(({weight,size='1em',mirrored,alt,...props},ref)=><svg ref={ref} width={size} height={size} viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" fill="none" {...props}>{icons[name].map(([tag,attrs])=>React.createElement(tag,attrs))}</svg>);
export const mare=Object.fromEntries(Object.keys(icons).map(k=>[k,glyph(k)]));
`,
);
amend(
  icons,
  "import React from 'react';",
  "import React from 'react';\nimport {mare} from '@app/orgmap-icons';",
);
amend(
  icons,
  "const Glyph = resolveChannelIcon(channel, resolvedState);",
  `const Original = resolveChannelIcon(channel, resolvedState);
  const Glyph = window.parent === window ? Original :
  Original===TextChannelIcon?mare.Hash:Original===VoiceChannelIcon?mare.Volume2:Original===ForumChannelIcon?mare.MessagesSquare:Original===FileTextIcon?mare.FileText:Original===SquaresFourIcon?mare.LayoutGrid:Original===AnnouncementChannelIcon?mare.Megaphone:Original;`,
);
const headerIcon =
  "fluxer_app/src/features/channel/components/channel_header_components/ChannelHeaderIcon.tsx";
amend(
  headerIcon,
  "import {useMergeRefs}",
  "import {mare} from '@app/orgmap-icons';\nimport {useMergeRefs}",
);
amend(headerIcon, "icon: Icon,", "icon: Original,");
amend(
  headerIcon,
  "const mobile = MobileLayout.enabled;",
  `const mobile = MobileLayout.enabled;
        const id=String((props as any)['data-flx']??'')+' '+String(keybindAction??'');
        const Icon = window.parent===window || Original===mare.PanelRightClose ? Original : /threads-button/.test(id)?mare.MessagesSquare:/toggle-members|toggle_member/.test(id)?mare.Users:/\\.close /.test(id)?mare.X:/\\.more |overflow-more/.test(id)?mare.Ellipsis:/search-compact/.test(id)?mare.Search:/full-view/.test(id)?mare.Maximize2:/pins/.test(id)?mare.Pin:/notification/.test(id)?mare.Bell:/favorite/.test(id)?mare.Star:/inbox/.test(id)?mare.Inbox:Original;`,
);

// Empty states must explain the difference between personal contacts and
// membership in the organization. Keep all native invitation checks.
const friends =
  "fluxer_app/src/features/channel/components/friends/views/FriendsList.tsx";
amend(
  friends,
  "if (friendIds.length === 0) {",
  `if (friendIds.length === 0) {
    if (window.parent !== window && i18n.locale.startsWith('pt')) {
      return <div data-orgmap-contacts="">
        <EmptyStateView title="Sua lista de amigos está vazia" subtitle="Esta lista é pessoal. Participar da organização não adiciona pessoas aqui automaticamente."/>
        <button type="button" onClick={()=>{
          const target=document.getElementById('dm-friends-tab-add');
          target?.click();
          target?.focus();
        }}>Adicionar amigo</button>
      </div>;
    }`,
);
const dmComponents =
  "fluxer_app/src/features/channel/components/direct_message/";
amend(
  dmComponents + "AddFriendForm.tsx",
  "const productName = RuntimeConfig.productName;",
  "const productName = window.parent !== window && i18n.locale.startsWith('pt') ? 'nome.usuario' : RuntimeConfig.productName;",
);
amend(
  dmComponents + "AddFriendView.tsx",
  "<Trans>You can add friends with their username.</Trans>",
  "{window.parent !== window && i18n.locale.startsWith('pt') ? 'Use o nome de usuário de Canais que aparece no perfil da pessoa.' : <Trans>You can add friends with their username.</Trans>}",
);
const activity =
  "fluxer_app/src/features/channel/components/active_now/ActiveNowSidebar.tsx";
for (const [key, label] of [
  ["IT_S_QUIET_FOR_NOW_DESCRIPTOR", "Nenhuma conversa de voz agora"],
  [
    "WHEN_FRIENDS_ARE_ACTIVE_IN_VOICE_CHANNELS_THEIR_DESCRIPTOR",
    "Aqui você vê quais amigos estão em canais de voz disponíveis para você.",
  ],
]) {
  const original = "i18n._(" + key + ")";
  amend(
    activity,
    original,
    "window.parent !== window && i18n.locale.startsWith('pt') ? " +
      JSON.stringify(label) +
      " : " +
      original,
  );
}
amend(
  friends,
  "}, [hasSearch, reportedTab, visibleFriends.length]);",
  `}, [hasSearch, reportedTab, visibleFriends.length]);
  if (window.parent!==window && hasSearch && friendIds.length===0 && i18n.locale.startsWith('pt')) {
    return <EmptyStateView title="Nenhum amigo encontrado" subtitle="Esta busca consulta apenas sua lista de amigos. Para incluir alguém, use Adicionar amigo." />;
  }`,
);
const pending =
  "fluxer_app/src/features/channel/components/friends/views/PendingFriendsView.tsx";
amend(
  pending,
  "if (pendingCount === 0) {",
  "if (pendingCount === 0 && (window.parent === window || !hasSearch)) {",
);
const contactsView = dmComponents + "DMFriendsView.tsx";
amend(
  contactsView,
  "const [searchQuery, setSearchQuery] = useState('');",
  `const [queries, setQueries] = useState<Record<string,string>>({});
  const scope = window.parent === window ? 'shared' : activeTab;
  const searchQuery = queries[scope] ?? '';
  const setSearchQuery = (value:string) => setQueries(current=>({...current,[scope]:value}));`,
);
amend(
  contactsView,
  '<div className={styles.searchWrapper} data-flx="channel.direct-message.dm-friends-view.search-wrapper">',
  `<div className={styles.searchWrapper} data-flx="channel.direct-message.dm-friends-view.search-wrapper"
 onKeyDownCapture={event=>{
   if(window.parent!==window && event.key==="Escape" && searchQuery && !event.nativeEvent.isComposing){
     event.preventDefault();event.stopPropagation();setSearchQuery("");
     event.currentTarget.querySelector("input")?.focus();
   }
 }}>`,
);
amend(
  contactsView,
  'data-flx="channel.direct-message.dm-friends-view.input.set-search-query"\n\t\t\t\t\t\t\t/>',
  `data-flx="channel.direct-message.dm-friends-view.input.set-search-query"
       />
       {window.parent!==window && searchQuery && i18n.locale.startsWith('pt') && <button type="button" data-orgmap-clear-search="" onClick={event=>{
         setSearchQuery("");event.currentTarget.parentElement?.querySelector("input")?.focus();
       }}>Limpar</button>}`,
);
const forumComponents = "fluxer_app/src/features/forum/components/";
const composer = forumComponents + "ForumPostComposer.tsx";
const toolbar = forumComponents + "ForumToolbar.tsx";
amend(
  composer,
  "placeholder={i18n._(D.POST_TITLE_PLACEHOLDER_DESCRIPTOR)}",
  `placeholder={window.parent!==window && i18n.locale.startsWith('pt') ? 'Título do tópico' : i18n._(D.POST_TITLE_PLACEHOLDER_DESCRIPTOR)}
          required={window.parent!==window}
          aria-describedby={window.parent!==window && i18n.locale.startsWith('pt')?'om-title-limit':undefined}`,
);
amend(
  composer,
  '<FocusRing offset={-2} data-flx="forum.forum-post-composer.focus-ring">',
  `{window.parent!==window && i18n.locale.startsWith('pt') && <small data-orgmap-title-limit="" id="om-title-limit">{title.trim()?title.length+'/'+THREAD_NAME_MAX_LENGTH:'Obrigatório'}</small>}
        <FocusRing offset={-2} data-flx="forum.forum-post-composer.focus-ring">`,
);
amend(
  composer,
  "if (event.key !== 'Enter') return;",
  `if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
          if(window.parent!==window && !title.trim()){event.preventDefault();setError(i18n._(D.POST_TITLE_REQUIRED_DESCRIPTOR));return;}`,
);
const panelFile =
  "fluxer_app/src/features/threads/components/ThreadSidePanel.tsx";
amend(
  panelFile,
  "title={thread?.name ?? i18n._(D.NEW_THREAD_DESCRIPTOR)}",
  `title={window.parent!==window && thread && getPostForum(thread) && i18n.locale.startsWith('pt') ? 'Fórum · '+parent.name : thread?.name ?? i18n._(D.NEW_THREAD_DESCRIPTOR)}`,
);
amend(
  forumComponents + "ForumPostActions.tsx",
  "{i18n._(D.REACT_TO_POST_DESCRIPTOR)}",
  "{window.parent!==window && i18n.locale.startsWith('pt')?'Reagir':i18n._(D.REACT_TO_POST_DESCRIPTOR)}",
);
copyFileSync(
  new URL("./OrgMapTopicTitle.tsx", import.meta.url),
  new URL("fluxer_app/src/OrgMapTopicTitle.tsx", root),
);
const welcome =
  "fluxer_app/src/features/threads/components/ThreadWelcomeSection.tsx";
amend(
  welcome,
  "import {ChannelIcon}",
  "import {OrgMapTopicTitle} from '@app/OrgMapTopicTitle';\nimport {ChannelIcon}",
);
amend(
  welcome,
  "{thread.name}",
  "{window.parent!==window && forum && i18n.locale.startsWith('pt')?<OrgMapTopicTitle key={thread.id} thread={thread}/>:thread.name}",
);
amend(
  toolbar,
  "if (event.key !== 'Enter' || !event.shiftKey || !canPost) return;",
  `if (event.nativeEvent.isComposing) return;
    if(window.parent!==window && event.key==='Escape' && query) {
      event.preventDefault();
      event.stopPropagation();
      ForumPosts.setQuery(forum,'');
      return;
    }
    if (event.key !== 'Enter' || !event.shiftKey || !canPost) return;`,
);
amend(
  toolbar,
  "{i18n._(D.NEW_POST_DESCRIPTOR)}",
  "{window.parent!==window && i18n.locale.startsWith('pt')?'Novo tópico':i18n._(D.NEW_POST_DESCRIPTOR)}",
);
amend(
  toolbar,
  "placeholder={i18n._(canPost ? D.SEARCH_FOR_POSTS_DESCRIPTOR : D.SEARCH_POSTS_DESCRIPTOR)}",
  `placeholder={window.parent!==window && i18n.locale.startsWith('pt')?'Buscar tópicos':i18n._(canPost ? D.SEARCH_FOR_POSTS_DESCRIPTOR : D.SEARCH_POSTS_DESCRIPTOR)}`,
);
const renameEvent =
  "fluxer_app/src/features/channel/components/ChannelNameChangeMessage.tsx";
amend(
  renameEvent,
  "import {Trans} from '@lingui/react/macro';",
  "import {Trans,useLingui} from '@lingui/react/macro';\nimport {getPostForum} from '@app/features/forum/utils/ForumChannelUtils';",
);
amend(
  renameEvent,
  "const {author, channel, guild} = useSystemMessageData(message);",
  "const {i18n} = useLingui();\n  const {author, channel, guild} = useSystemMessageData(message);",
);
amend(
  renameEvent,
  "const messageContent = newName ? (",
  `const messageContent = window.parent!==window && i18n.locale.startsWith('pt') && channel.isThread() && getPostForum(channel) ?
    <><SystemMessageUsername key={author.id} author={author} guild={guild} message={message}/> alterou o título do tópico{newName ? <> para {nameComponent}</> : null}.</> : newName ? (`,
);
const bar = "fluxer_app/src/features/channel/components/MessageActionBar.tsx";
amend(
  bar,
  "const showFullActions = shouldListenForShift && shiftPressed;",
  `const showFullActions = shouldListenForShift && shiftPressed;
    const compact = window.parent !== window && !showFullActions;`,
);
amend(
  bar,
  "quickReactionEmojis.map((emoji) => (",
  "quickReactionEmojis.slice(0,compact?1:quickReactionEmojis.length).map((emoji) => (",
);
amend(bar, "{showsEditInTail && (", "{showsEditInTail && !compact && (");
amend(
  bar,
  "canSendMessages && !showsEditInTail && (",
  "canSendMessages && (compact || !showsEditInTail) && (",
);
amend(
  bar,
  "supportsInteractiveActions && canForwardMessage && (",
  "supportsInteractiveActions && canForwardMessage && !compact && (",
);
const reply = "fluxer_app/src/features/channel/components/ChannelReplyBar.tsx";
amend(
  reply,
  "interface ReplyBarProps {",
  "import LocalUserSpamOverride from '@app/features/moderation/state/LocalUserSpamOverride';\ninterface ReplyBarProps {",
);
amend(
  reply,
  "const isOwnMessage = replyingMessageObject.author.id === currentUserId;",
  `const isOwnMessage = replyingMessageObject.author.id === currentUserId;
  const quote = window.parent!==window && channel.id===replyingMessageObject.channelId &&
     !replyingMessageObject.blocked && !LocalUserSpamOverride.isUserMarkedAsSpammer(replyingMessageObject.author.id,replyingMessageObject.author.flags)
     && !replyingMessageObject.content.includes('||') && !/<[@#]/.test(replyingMessageObject.content)
     ? replyingMessageObject.content.split('\\n')[0].slice(0,160) : '';`,
);
amend(
  reply,
  '<span id={descriptionId} data-flx="channel.reply-bar.description">',
  `<span id={descriptionId} data-flx="channel.reply-bar.description">
              {quote && <span data-orgmap-quote="">{quote}</span>}`,
);
const msgActions =
  "fluxer_app/src/features/channel/components/MessageActionUtils.tsx";
for (const path of [msgActions, forumComponents + "ForumPostActions.tsx"])
  amend(
    path,
    "import * as TextCopyCommands",
    "import {orgMapJump} from '@app/orgmap-embedded';\nimport * as TextCopyCommands",
  );
amend(
  msgActions,
  "void TextCopyCommands.copy(i18n, jumpLink);",
  "void TextCopyCommands.copy(i18n, orgMapJump(channel,message.id) ?? jumpLink);",
);
amend(
  forumComponents + "ForumPostActions.tsx",
  `void TextCopyCommands.copy(i18n, buildChannelLink({guildId: post.guildId, channelId: post.id}), true);
		ToastCommands.createToast({type: 'success', children: i18n._(D.POST_LINK_COPIED_DESCRIPTOR)});`,
  `const href=orgMapJump(post) ?? buildChannelLink({guildId:post.guildId,channelId:post.id});
    void TextCopyCommands.copy(i18n,href);`,
);
const clipboard = "fluxer_app/src/features/ui/commands/TextCopyCommands.ts";
amend(
  clipboard,
  "import {showGenericErrorModal}",
  "import {createElement} from 'react';\nimport {showGenericErrorModal}",
);
amend(
  clipboard,
  "logger.error('Failed to copy text to clipboard:', error);",
  `logger.error('Failed to copy text to clipboard:', error);
    if(!suppressToast && window.parent!==window && i18n.locale.startsWith("pt") &&
       /^http:\\/\\/qa\\.orgmap\\.localhost:5289\\/channels\\/[a-f0-9-]{36}(?:\\?fluxer(?:Thread|Message)=\\d{16,20}(?:&fluxerMessage=\\d{16,20})?)?$/i.test(text)){
      showGenericErrorModal({title:"Copie o link manualmente",message:createElement('input',{
        value:text,readOnly:true,autoFocus:true,'aria-label':'Link da conversa',
        onFocus:(e: {currentTarget:HTMLInputElement})=>e.currentTarget.select(),
        onClick:(e: {currentTarget:HTMLInputElement})=>e.currentTarget.select(),
        style:{width:'100%',color:'var(--om-ink)',background:'var(--om-neutral)',border:'1px solid var(--om-line)',padding:'10px',borderRadius:'8px'}
      })});
      return false;
    }`,
);
const searchSheet =
  "fluxer_app/src/features/channel/components/bottomsheets/ChannelSearchBottomSheet.tsx";
amend(
  searchSheet,
  "const handleClear = useCallback(() => {",
  `const handleClear = useCallback(() => {
 if (window.parent!==window) inputRef.current?.focus();`,
);
amend(
  searchSheet,
  "<Trans>Try different filters or search terms.</Trans>\n\t\t\t\t\t\t\t\t\t\t</p>",
  `<Trans>Try different filters or search terms.</Trans>
                                        </p>
                                        {window.parent!==window && i18n.locale.startsWith("pt") && (contentQuery || hasActiveFilters) &&
                                          <button type="button" data-orgmap-reset-search="" onClick={handleClear}>Limpar busca e filtros</button>}`,
);
const headerFile =
  "fluxer_app/src/features/channel/components/ChannelHeader.tsx";
amend(
  headerFile,
  "const isDMNameOverflowing = useTextOverflow",
  `const forumOrigin = window.parent!==window && channel && i18n.locale.startsWith('pt') ? getPostForum(channel)?.name : undefined;
    const isDMNameOverflowing = useTextOverflow`,
);
amend(
  headerFile,
  'data-flx="channel.channel-header.channel-name--3"\n\t\t\t\t\t\t\t\t>\n\t\t\t\t\t\t\t\t\t{channelName}',
  `data-flx="channel.channel-header.channel-name--3"
                >
                  {forumOrigin ? 'Fórum · '+forumOrigin : channelName}`,
);
amend(
  toolbar,
  "if (pending) return <>{i18n._(D.SEARCHING_POSTS_DESCRIPTOR)}</>;",
  `if (window.parent!==window && i18n.locale.startsWith('pt')) {
      if (pending) return <>Buscando tópicos…</>;
      const count=view.posts.length;
      if (count===0) return <>Nenhum tópico encontrado</>;
      return <>{count===1 ? '1 tópico encontrado' : count+' tópicos encontrados'}</>;
    }
    if (pending) return <>{i18n._(D.SEARCHING_POSTS_DESCRIPTOR)}</>;`,
);
amend(
  toolbar,
  "aria-label={i18n._(D.SEARCH_POSTS_DESCRIPTOR)}",
  `aria-label={window.parent!==window && i18n.locale.startsWith('pt')?'Buscar tópicos':i18n._(D.SEARCH_POSTS_DESCRIPTOR)}`,
);
amend(
  toolbar,
  "{i18n._(D.CREATE_POST_SHORTCUT_HINT_DESCRIPTOR)}",
  `{window.parent!==window && i18n.locale.startsWith('pt')?'para criar um tópico':i18n._(D.CREATE_POST_SHORTCUT_HINT_DESCRIPTOR)}`,
);

// A cold start can ask for the latest page while the deep link is loading.
// Keep the explicit jump. Pagination and "jump to present" remain independent.
const requestGeneration =
  "const generation = Messages.cacheGeneration;\n\tconst jumpTicket = Messages.getMessages(channelId).jumpTicket;";
amend(
  "fluxer_app/src/features/messaging/commands/MessageCommands.tsx",
  requestGeneration,
  `if (typeof window !== 'undefined' && window.parent !== window && !before && !after && !jump && !options) {
		const anchor = /^\\/channels\\/\\d+\\/(\\d+)\\/(\\d+)$/.exec(window.location.pathname);
		if (anchor && anchor[1] === channelId) {
			const target = pendingFetchPromises.get(makeFetchKey(channelId, null, null, limit, {
				messageId: anchor[2] as MessageId, flash: true, jumpType: JumpTypes.INSTANT,
			}));
			if (target) return target;
		}
	}
	` + requestGeneration,
);
amend(
  "fluxer_app/src/features/messaging/commands/MessageCommands.tsx",
  "import modalI18n from '@app/app/I18n';",
  "import modalI18n from '@app/app/I18n';\nimport {JumpTypes} from '@fluxer/constants/src/JumpConstants';",
);

// A request from an invalidated session must never satisfy a fresh session.
amend(
  "fluxer_app/src/features/messaging/commands/MessageCommands.tsx",
  "const SEP = '\\x1f';",
  "const SEP = '\\x1f';\n\tchannelId = String(Messages.cacheGeneration) + SEP + channelId;",
);
const pendingRequest = "if (input.hasInFlightRequest) return 'inFlight';";
const accountGate =
  "if (input.accountTransitionActive) return 'accountTransition';\n\tif (input.shouldBlockForGate) return 'blocked';";
amend(
  "fluxer_app/src/features/messaging/commands/MessageFetchStateMachine.ts",
  pendingRequest + "\n\t" + accountGate,
  accountGate + "\n\t" + pendingRequest,
);

// Omit only standalone onboarding in a guild embedded by this installation.
// Keep manual recovery, account restrictions, MFA and service notices intact.
for (const condition of ["canShowMobileApp", "canShowDesktopDownload"]) {
  amend(
    "fluxer_app/src/features/app/components/layout/app_layout/AppLayoutHooks.ts",
    `visible: conditions.${condition},`,
    `visible: ${standalone} && conditions.${condition},`,
  );
}
amend(
  "fluxer_app/src/features/user/components/RecoveryKitReminderGate.tsx",
  "const eligible = RuntimeConfig.usesUsernameSignIn",
  `const eligible = ${standalone} && RuntimeConfig.usesUsernameSignIn`,
);

// Only the actual sign-in screen may request unauthenticated presentation.
amend(
  "fluxer_app/src/app/App.tsx",
  "import SessionManager from '@app/features/platform/state/AuthSession';",
  "import SessionManager from '@app/features/platform/state/AuthSession';\nimport {reportOrgMapViewer} from '@app/orgmap-embedded';",
);
amend(
  "fluxer_app/src/app/App.tsx",
  "export const AppWrapper = observer(({children}: AppWrapperProps) => {",
  `export const AppWrapper = observer(({children}: AppWrapperProps) => {
 useEffect(() => reaction(() => SessionManager.userId, (id) => {void reportOrgMapViewer(id);}, {fireImmediately: true}), []);`,
);
amend(
  "fluxer_app/src/features/auth/flow/AuthLoginLayout.tsx",
  "export const AuthLoginLayout = observer(function AuthLoginLayout({",
  "import {reportOrgMapLogin} from '@app/orgmap-embedded';\nexport const AuthLoginLayout = observer(function AuthLoginLayout({",
);
amend(
  "fluxer_app/src/features/auth/flow/AuthLoginLayout.tsx",
  "}: AuthLoginLayoutProps) {",
  "}: AuthLoginLayoutProps) {\n useEffect(reportOrgMapLogin, []);",
);

const loginLayout = "fluxer_app/src/features/auth/flow/AuthLoginLayout.tsx";
copyFileSync(new URL("./inline-sso.ts", import.meta.url), new URL("fluxer_app/src/orgmap-inline-sso.ts", root));
amend(loginLayout, licenseHeader, licenseHeader + "\nimport {inlineSso} from '@app/orgmap-inline-sso';");
amend(loginLayout, "const {authorizationUrl} = await startSsoLogin({",
  "const {authorizationUrl, state: orgMapState} = await startSsoLogin({");
amend(loginLayout, "await navigateToExternalURL(authorizationUrl);",
  `const orgMapHistory = RouterUtils.getHistory();
            if (orgMapHistory && await inlineSso(authorizationUrl, orgMapState, url => orgMapHistory.replace(url))) return;
            await navigateToExternalURL(authorizationUrl);`);

patchNavigation(root, amend);
patchVisualIcons(root);

writeFileSync(previousFile, JSON.stringify(coordinates.runtime ? {runtime: true} : {
  VITE_FLUXER_SHELL: coordinates.shell,
  VITE_FLUXER_URL: coordinates.client,
  ORGMAP_FLUXER_ISSUER: coordinates.issuer,
}), {mode: 0o600});
