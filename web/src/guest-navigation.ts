import type {Bootstrap} from './api';
export function isGuestBootstrap(bootstrap:Bootstrap|null):boolean{return bootstrap?.membership.memberType==='GUEST';}
export function guestModuleAvailable(bootstrap:Bootstrap|null,module:string):boolean{
 if(module==='goals' && bootstrap?.modules.goals !== true)return false;
 const key=module==='projects'?'work':module;
 if(!isGuestBootstrap(bootstrap))return !['work','meetings','governance'].includes(key)||bootstrap?.modules[key]!==false;
 if(module==='members')return true;
 return bootstrap?.modules[key]===true;
}
/** Display policy only; every target API must independently enforce the resource grant. */
export function guestRouteAvailable(bootstrap:Bootstrap|null,path:string):boolean{
 if(!isGuestBootstrap(bootstrap))return true;
 const url=new URL(path,'http://orgmap.local'),p=url.pathname;
 if(p.startsWith('/account'))return true;
 if(p==='/members')return url.searchParams.get('view')!=='hierarchy';
 if(/^\/members\/[^/]+$/.test(p))return !['metrics','checklists','projects','goals'].includes(url.searchParams.get('tab')??'');
 const responseForm=/^\/knowledge\/form\/([a-f\d-]{36})\/([a-f\d-]{36})$/i.exec(p);
 if(responseForm)return bootstrap?.sharedResources?.some(r=>r.context==='collaboration-form'&&r.kind==='form'&&r.id===responseForm[2])===true;
 if(p==='/structure')return !url.searchParams.has('savedView');
 if(/^\/(circles|roles)\/[^/]+$/.test(p))return guestModuleAvailable(bootstrap,'structure');
 if(p==='/structure/directory')return guestModuleAvailable(bootstrap,'structure')&&!url.searchParams.has('viewId');
 if(/^\/structure\/(proposals|working-agreements|tensions)(?:\/|$)/.test(p))return guestModuleAvailable(bootstrap,'governance');
 if(['/platform','/platform/search','/platform/favorites','/platform/notifications'].includes(p)||/^\/platform\/resource\/[^/]+\/[^/]+$/.test(p))return true;
 for(const module of ['goals','projects','meetings'])if(p==='/'+module||p.startsWith('/'+module+'/'))return guestModuleAvailable(bootstrap,module);
 return false;
}

export function guestRailPath(bootstrap:Bootstrap|null,module:string,fallback:string):string|null {
 if(module==='structure' && isGuestBootstrap(bootstrap) && !guestModuleAvailable(bootstrap,'structure') && guestModuleAvailable(bootstrap,'governance')){
  const kind=bootstrap?.sharedResources?.find(r=>r.context==='governance')?.kind;
  return kind==='tension'?'/structure/tensions':kind==='agreement'?'/structure/working-agreements':'/structure/proposals';
 }
 return guestModuleAvailable(bootstrap,module)?fallback:null;
}
export function canLoadStructureHistory(bootstrap:Bootstrap|null,path:string):boolean {
 return !!bootstrap && !isGuestBootstrap(bootstrap) && path==='/structure/history';
}
