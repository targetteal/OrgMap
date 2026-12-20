// Copied into the client build. Render in the original React tree so that
// existing popovers, keyboard scopes and workspace permissions still apply.
import {useSyncExternalStore, type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {mare} from '@app/orgmap-icons';

function subscribe(update: () => void) {
  window.addEventListener('orgmap:navigation-state', update);
  return () => window.removeEventListener('orgmap:navigation-state', update);
}
const enabled = () => document.documentElement.hasAttribute('data-orgmap-navigation');
export function useOrgMapNavigation() {
  return useSyncExternalStore(subscribe, enabled, () => false);
}

export function WorkspaceTab() {
  return <button type="button" data-om-workspace="" aria-label="Opções do OrgMap">
    <mare.Menu size={19}/><span>OrgMap</span>
  </button>;
}

export function MobileTools() {
  return <button type="button" data-om-mobile="" aria-label="Opções do OrgMap"
    aria-expanded="false"><mare.Ellipsis size={20}/></button>;
}

export function ChannelMenu() {
  return <button type="button" data-om-action="menu" aria-label="Mais opções de Canais"
    title="Mais opções de Canais" aria-expanded="false"><mare.Ellipsis size={18}/></button>;
}

export function CreationTrigger() {
  return <button type="button" hidden data-om-action="create" aria-label="Adicionar espaço"
    title="Adicionar espaço"><mare.Plus size={18}/></button>;
}

export function ConversationNavigation({direct, inbox}: {direct?: boolean; inbox: ReactNode}) {
  const active = useOrgMapNavigation();
  if (window.parent === window) return null;
  return <div data-om-lane={direct ? 'direct' : 'channels'}>
    {active && <>
      <div data-om-tools="">
        <button type="button" data-om-action={direct ? 'channels' : 'direct'}>
          {direct ? <mare.Hash size={18}/> : <mare.Mail size={18}/>}
          {direct ? 'Canais' : 'Diretas'}
        </button>
        <ChannelMenu/>
      </div>
      <div data-om-inbox="">{inbox}</div>
    </>}
  </div>;
}

export const ForumCloseIcon = mare.PanelRightClose;

const labels = {members: 'lista de membros', thread: 'painel do tópico', activity: 'atividade recente'};
export function FoldPanel({kind}: {kind: keyof typeof labels}) {
  const active = useOrgMapNavigation();
  if (!active) return null;
  const label = 'Recolher ' + labels[kind];
  return <>
    {kind === 'members' && <strong data-om-members-label="">Membros</strong>}
    <button type="button" data-om-fold={kind} aria-label={label} title={label} aria-expanded="true">
      <mare.PanelRightClose size={18}/>
    </button>
    {kind !== 'members' && createPortal(
      <button type="button" data-om-reopen={kind} aria-label={'Mostrar ' + labels[kind]}
        title={'Mostrar ' + labels[kind]} aria-expanded="false"><mare.PanelRightOpen size={18}/></button>,
      document.body,
    )}
  </>;
}
