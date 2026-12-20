import { settingsHome } from "./features/administration/settings-navigation";
import { PersonAvatar } from "./PersonAvatar";
import {useEffect,useRef,useState} from 'react';
import {ArrowLeft,ArrowRight,Bookmark,Building2,Check,ChevronRight,LogOut,MailPlus,Plus,Search,Settings2,UserRound,X} from 'lucide-react';
import {useLocalization} from './localization';
import {accountMenuTranslator} from './account-menu-messages';
import './account-menu.css';
type Link={path:string;label:string};
export function AccountMenu({name,organizations,organizationId,organizationName,links,guest,onOrganization,onCreate,onInvite,onLogout,onClose,navigate}:{name:string;organizations:{id:string;name:string}[];organizationId:string;organizationName:string;links:Link[];guest:boolean;onOrganization:(id:string)=>void;onCreate:()=>void;onInvite:()=>void;onLogout:()=>void;onClose:()=>void;navigate:(path:string)=>void}){
 const [view,setView]=useState<'main'|'organizations'>('main'),[query,setQuery]=useState('');const root=useRef<HTMLDivElement>(null);
 const backButton=useRef<HTMLButtonElement>(null),organizationButton=useRef<HTMLButtonElement>(null);
 const returnTo=useRef(false);
 const {locale}=useLocalization(),a=accountMenuTranslator(locale);
 useEffect(()=>{root.current?.focus({preventScroll:true});},[]);
 useEffect(()=>{const outside=(event:PointerEvent)=>{if(event.target instanceof Element&&!root.current?.contains(event.target)&&!event.target.closest('.identity-button'))onClose();};document.addEventListener('pointerdown',outside);return()=>document.removeEventListener('pointerdown',outside);},[onClose]);
 useEffect(()=>{if(view==='main'){if(returnTo.current)organizationButton.current?.focus();}else backButton.current?.focus();},[view]);
 const go=(path:string)=>{onClose();navigate(path);};
 const searchKey=(value:string)=>value.normalize('NFD').replace(/\p{M}/gu,'').toLocaleLowerCase(locale);
 const visibleOrganizations=organizations.filter(item=>searchKey(item.name).includes(searchKey(query)));
 return <div ref={root} tabIndex={-1} className="popover identity-menu mare-account-menu" role="dialog" aria-label={a('menu')} onKeyDown={event=>{if(event.key==='Escape'){event.stopPropagation();if(view!=='main')setView('main');else onClose();}}}>
  {view==='main'?<>
   <header className="account-menu-person"><PersonAvatar className="account-menu-avatar" name={name} own/><div><strong>{name}</strong></div><button type="button" className="account-menu-close" aria-label={a('closeMenu')} onClick={onClose}><X size={16}/></button></header>
   <div className="account-menu-actions">
    <button type="button" onClick={()=>go('/account/general')}><UserRound size={17}/><span>{a('myAccount')}</span><ArrowRight size={15}/></button>
   </div>
   <div className="account-menu-actions account-menu-workspace" role="group" aria-label={a('currentOrganization')}>
    <p>{a('currentOrganization')}<strong>{organizationName}</strong></p>
    <button type="button" ref={organizationButton} onClick={()=>{returnTo.current=true;setView('organizations');}}><Building2 size={17}/><span>{a('switchOrganization')}</span><ChevronRight size={15}/></button>
    {!guest&&<button type="button" onClick={()=>go(settingsHome)}><Settings2 size={17}/><span>{a('organizationSettings')}</span></button>}
   </div>
   {links.some(link=>link.path==='/platform/favorites')&&<div className="account-menu-actions account-menu-shortcuts"><button type="button" onClick={()=>go('/platform/favorites')}><Bookmark size={17}/><span>{a('favorites')}</span></button></div>}
   <footer><button type="button" onClick={onLogout}><LogOut size={17}/><span>{a('signOut')}</span></button></footer>
  </>:<>
   <header className="account-menu-subhead"><button type="button" ref={backButton} aria-label={a('backToMenu')} onClick={()=>setView('main')}><ArrowLeft size={17}/></button><h2>{a('yourOrganizations')}</h2></header>
    {organizations.length>5&&<label className="account-menu-search"><Search size={15}/><input aria-label={a('searchOrganization')} placeholder={a('searchPlaceholder')} value={query} onChange={event=>setQuery(event.target.value)}/></label>}
    <div className="account-menu-scroll">{visibleOrganizations.length?visibleOrganizations.map(item=><button type="button" key={item.id} aria-current={item.id===organizationId?'true':undefined} onClick={()=>{onClose();onOrganization(item.id);}}><Building2 size={17}/><span>{item.name}</span>{item.id===organizationId&&<Check size={15}/>}</button>):<p className="account-menu-empty" role="status">{a('noOrganizationsFound')}</p>}</div>
    <footer><button type="button" onClick={()=>{onClose();onCreate();}}><Plus size={17}/><span>{a('createOrganization')}</span></button><button type="button" onClick={()=>{onClose();onInvite();}}><MailPlus size={17}/><span>{a('acceptInvite')}</span></button></footer>
  </>}
 </div>;
}
