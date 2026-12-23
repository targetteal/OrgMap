import {readQuery,type Query} from "../../../../packages/contracts/collection-query";
import type { FeatureContext } from "../../feature-contract";
import type { CollectionChartFormat, ViewConfig } from "../../../../packages/contracts/collection-views";
import { uuid } from "./CollectionData";
import { recordDepthLimit } from "./RecordContext";
import { paths } from "./metadata";

export type BaseItemOrigin = { roomId: string; path: string; collectionId: string };

type Filters = Partial<Record<string, { query: string; status: ViewConfig["status"]; sort: ViewConfig["sort"] }>>;
export type BaseViewState = {
  view: ViewConfig["layout"];
  tab: string;
  label: string;
  route: string;
  filters: Filters;
  queries?:Record<string,import("../../../../packages/contracts/collection-query").Query>;
  cover: string;
  chart: CollectionChartFormat;
  itemOpening?: ViewConfig["itemOpening"];
  gallerySizes: Record<string, string>;
  hiddenCardFields: Record<string, string[]>;
  showSearch: boolean;
  selectedRow?: string;
  date?: string;
  scroll?: number;
};

const returns = new WeakMap<FeatureContext["session"], Map<string, BaseViewState>>();

function key(context: FeatureContext, room: string, path: string) {
  return [context.organizationId, context.bootstrap.membership.id,
    context.bootstrap.authorizationRevision, room, path].join(":");
}

export function rememberBaseView(context: FeatureContext, room: string, path: string, state: BaseViewState) {
  const views = returns.get(context.session) ?? new Map<string, BaseViewState>();
  const address = key(context, room, path);
  views.delete(address);
  views.set(address, state);
  if (views.size > 40) views.delete(views.keys().next().value!);
  returns.set(context.session, views);
}

export function rememberedBaseView(context: FeatureContext, room: string, path: string) {
  return returns.get(context.session)?.get(key(context, room, path));
}

export function baseItemOrigin(route: string, pageId: string): BaseItemOrigin | undefined {
  const [page, search] = route.split("?");
  if (page !== paths.pages + "/" + pageId) return;
  const parts = new URLSearchParams(search).get("baseItem")?.split(".");
  if (!parts || parts.length < 3 || parts.length > 1 + recordDepthLimit * 2 ||
      parts.length % 2 !== 1 || !parts.every(part => uuid.test(part) && part === part.toLowerCase())) return;
  return { roomId: parts[0], path: parts.slice(1).join("."), collectionId: parts.at(-2)! };
}

export function baseItemRoute(pageId: string, roomId: string, record: string, nested?: string) {
  const query = new URLSearchParams({ baseItem: roomId.toLowerCase() + "." + record });
  if (nested) query.set("record", nested);
  return paths.pages + "/" + pageId + "?" + query;
}

export function baseReturnRoute(origin: BaseItemOrigin, state?: BaseViewState) {
  if (state) return state.route;
  const parent = origin.path.split(".").slice(0, -2).join(".");
  return paths.pages + "/" + origin.roomId + (parent ? "?record=" + parent + "&recordView=full" : "");
}

// Keep transient filters out of shared Yjs documents. Separate readers,
// authorization revisions and nested collection paths, including after reload.
export function personalViewStore(context:FeatureContext,room:string,path:string) {
  const address="orgmap:collection:views:"+key(context,room,path);
  return {
    read(){
      try{
        const stored=JSON.parse(sessionStorage.getItem(address)??"{}");
        return Object.fromEntries(Object.entries(stored).slice(-24).flatMap(([k,v])=>{
          const q=readQuery(JSON.stringify(v));
          return q&&/^(?:[a-z]+|saved:[a-f0-9-]{36})$/i.test(k)?[[k,q] as const]:[];
        }));
      }catch{return {}}
    },
    write(queries:Record<string,Query>){
      try{
        if(!Object.keys(queries).length)sessionStorage.removeItem(address);
        else sessionStorage.setItem(address,JSON.stringify(queries));
      }catch{/* Private browsing can restrict storage. The live view still works. */}
    }
  };
}
