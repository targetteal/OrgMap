import { copyFileSync } from "node:fs";

// These slots belong to the pinned upstream revision. Match each insertion
// exactly once. The same adapter may also run on a previously patched checkout.
export function patchNavigation(root, amend) {
  const prefix = "fluxer_app/src/features/";
  const license = "// SPDX-License-Identifier: AGPL-3.0-or-later";
  copyFileSync(new URL("./navigation.tsx", import.meta.url), new URL("fluxer_app/src/orgmap-navigation.tsx", root));
  function slot(path, bindings, inbox = false) {
    const file = prefix + path + ".tsx";
    const mark = path.endsWith("/ChannelListContent") ? "import {toOrgMap} from '@app/orgmap-bridge';" : license;
    amend(file, mark, mark + "\nimport {" + bindings + "} from '@app/orgmap-navigation';" +
      (inbox ? "\nimport {InboxButton} from '@app/features/channel/components/channel_header_components/UtilityButtons';" : ""));
    return (before, after) => amend(file, before, after);
  }
  // A resource opens in the host. Mark the whole row (including its padding)
  // so capture does not navigate back to chat ahead of the actual click.
  const generic = prefix + "app/components/layout/GenericChannelItem.tsx";
  amend(generic, "dataScrollId?: string;", "dataScrollId?: string; orgMapResource?: boolean;");
  amend(generic, "dataScrollId,\n", "dataScrollId, orgMapResource,\n");
  amend(generic, "data-scroll-id={dataScrollId}", "data-scroll-id={dataScrollId} data-om-resource={orgMapResource || undefined}");
  const item = prefix + "app/components/layout/ChannelItem.tsx";
  const scrollId = "dataScrollId={scrollIndicatorId}";
  amend(item, scrollId, scrollId + `
      orgMapResource={channelType === ChannelTypes.GUILD_LINK && !!channel.url &&
        (channel.url.startsWith('http://qa.orgmap.localhost:5289/channels/') ||
         channel.url.startsWith('http://qa.orgmap.localhost:5289/boards/'))}`);
  const bottom = slot("app/components/layout/MobileBottomNav", "WorkspaceTab");
  bottom("</nav>", "<WorkspaceTab/></nav>");
  const sidebar = slot("app/components/layout/ChannelListContent", "ConversationNavigation", true);
  const dm = slot("channel/components/direct_message/DirectMessageList", "ConversationNavigation", true);
  const guild = slot("app/components/layout/GuildHeader", "useOrgMapNavigation");
  const header = slot("channel/components/ChannelHeader", "ChannelMenu, MobileTools, useOrgMapNavigation");
  const members = slot("channel/components/MemberListContainer", "FoldPanel");
  const thread = slot("threads/components/ThreadSidePanel", "FoldPanel, useOrgMapNavigation, ForumCloseIcon");
  const activity = slot("channel/components/active_now/ActiveNowSidebar", "FoldPanel");

  const list = 'data-flx="app.channel-list-content.channel-list-body">';
  sidebar(list, list + '\n<ConversationNavigation inbox={<InboxButton/>}/>');
  sidebar("name={i18n._(MEMBERS_DESCRIPTOR)}", 'name={window.parent !== window && i18n.locale.startsWith("pt") ? "Diretório" : i18n._(MEMBERS_DESCRIPTOR)}');
  sidebar("selectedLabel={i18n._(MEMBERS_SELECTED_DESCRIPTOR)}", 'selectedLabel={window.parent !== window && i18n.locale.startsWith("pt") ? "Diretório selecionado" : i18n._(MEMBERS_SELECTED_DESCRIPTOR)}');
  const directs = 'data-flx="channel.direct-message.dm-list.dm-list-container">';
  dm(directs, directs + '\n<ConversationNavigation direct inbox={<InboxButton/>}/>');
  const mobile = "const isMobile = MobileLayout.isMobileLayout();";
  guild(mobile, mobile + "\n const orgMapNavigation = useOrgMapNavigation();");
  guild('{guild.name}\n\t\t\t\t\t\t\t</span>', '{orgMapNavigation ? "Conversas" : guild.name}\n\t\t\t\t\t\t\t</span>');
  const guildImport = "import {useOrgMapNavigation} from '@app/orgmap-navigation';";
  guild(guildImport, guildImport + "\nimport {CreationTrigger} from '@app/orgmap-navigation';");
  guild("</GuildHeaderShell>", "</GuildHeaderShell>\n{orgMapNavigation && <CreationTrigger/>}");
  const supplement = "{voiceCallHeaderSupplement && (";
  header(supplement, "{isMobile && <MobileTools/>}"+supplement);
  header(mobile, mobile + "\n const orgMapNavigation = useOrgMapNavigation();");
  header('{!isMobile && <InboxButton data-flx="channel.channel-header.inbox-button" />}',
    '{!isMobile && (orgMapNavigation ? <ChannelMenu/> : <InboxButton data-flx="channel.channel-header.inbox-button" />)}');
  for (const [name, flag] of [["favorites", "showFavoriteButton"], ["notifications", "showNotificationButton"]]) {
    const condition = "if (" + flag + ") overflowSlots.push('" + name + "');";
    header(condition, "if (!orgMapNavigation && " + flag + ") overflowSlots.push('" + name + "');");
  }
  // Reuse upstream's compact search and keyboard focus behavior at all widths.
  for (const key of ["SEARCH_MEDIUM_CLASSES[overflowRank + 2]", "SEARCH_FULL_CLASSES[overflowRank + 5]"])
    header(key, "!orgMapNavigation && " + key);

  const roster = 'data-flx="channel.member-list-container.member-list-container"\n\t\t>';
  members(roster, roster + '\n<div data-om-roster=""><FoldPanel kind="members"/></div>');
  const title = 'data-flx="channel.active-now.active-now-sidebar.header">';
  activity(title, title + '\n<FoldPanel kind="activity"/>');
  const close = '{!mobile && (\n\t\t\t\t\t<ChannelHeaderIcon\n\t\t\t\t\t\ticon={XIcon}';
  // Forum cards already reopen their posts. Keep the native close action
  // so navigation returns to the forum without leaving a floating toggle.
  const post = "const post = thread ? getPostForum(thread) !== undefined : false;";
  thread(post, post + "\n\tconst orgMapNavigation = useOrgMapNavigation();");
  thread(close, '{!mobile && !post && <FoldPanel kind="thread"/>}\n' +
    close.replace('icon={XIcon}', 'icon={post && orgMapNavigation ? ForumCloseIcon : XIcon}'));
}
