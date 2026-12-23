import {
  createContext,
  useState,
  useMemo,
  useEffect,
  useCallback,
  useContext,
  type ReactNode,
} from "react";
import { parseRelationAddress } from "../../../../packages/contracts/collection-property";
import { joinDirectory, readDirectory } from "./RelationDirectory";
import { RecordContext } from "./RecordContext";
import { service } from "./model";
import type { CollectionIndex } from "./CollectionRollup";
import type { PageProps } from "./PageReferences";
import { usePageCollections } from "./CollectionRelations";
import { uuid } from "./CollectionData";

type State = "idle" | "loading" | "ready" | "error";
const Directory = createContext<{
  collections?: CollectionIndex;
  state: State;
  inspect?: (lookup:string) => () => void;
}>({ state: "idle" });
export function useLibraryCollections(
  local: CollectionIndex,
  discover: boolean,
  lookup = "",
) {
  const { collections, inspect } = useContext(Directory);
  useEffect(() => (discover ? inspect?.(lookup) : undefined), [inspect, discover, lookup]);
  return collections ?? local;
}
export const useDirectoryStatus = () => useContext(Directory).state;

export function RelationLibrary({
  doc,
  children,
}: {
  doc: PageProps["doc"];
  children: ReactNode;
}) {
  const scope = useContext(RecordContext);
  const local = usePageCollections(doc);
  const [requests,setRequests]=useState(new Map<symbol,string>());
  const readers=requests.size;
  const inspect = useCallback((lookup:string) => {
    const key=Symbol();
    setRequests(prev=>new Map(prev).set(key,lookup));
    return ()=>setRequests(prev=>{const next=new Map(prev);next.delete(key);return next});
  }, []);
  const scopeId = scope && !scope.path ? scope.roomId : "";
  const context = scope?.context;
  const protection = scope?.rooms.find(room => room.id === scopeId)?.protectionRevision ?? 0;
  const referenced = useMemo(() => {
    const ids = new Set<string>();
    for (const data of local.values())
      for (const { spec } of data.fields) {
        if (
          (spec?.kind === "relation" || spec?.kind === "rollup") &&
          spec.collectionId
        ) {
          const address = parseRelationAddress(spec.collectionId);
          if (address) ids.add(address.roomId);
          if (spec.kind === "rollup") {
            for (const source of spec.additional ?? []) {
              const remote = parseRelationAddress(source.collectionId);
              if (remote) ids.add(remote.roomId);
            }
          }
        }
      }
    return ids;
  }, [local]);
  const lookup = useMemo(() => {
    const fields = new Set<string>();
    for (const data of local.values())
      for (const { spec } of data.fields)
        if (spec?.kind === "lookup" && uuid.test(spec.fieldId))
          fields.add(spec.fieldId);
    for(const request of requests.values())for(const id of request.split(","))if(uuid.test(id))fields.add(id);
    return [...fields].sort().join(",") || (readers ? "fields" : undefined);
  }, [local, requests]);
  const selected = JSON.stringify(
    (scopeId ? (scope?.relationRooms ?? scope?.rooms ?? []) : [])
      .filter(
        (p) =>
          p.kind === "page" &&
          uuid.test(p.id) &&
          (p.id === scopeId ? protection > 0 : readers || referenced.has(p.id)),
      )
      .map((p) => [p.id, p.title])
      .sort(([a], [b]) => a.localeCompare(b)),
  );
  const titles = useMemo(
    () => new Map<string, string>(JSON.parse(selected)),
    [selected],
  );
  const key = titles.size
    ? [
        context?.organizationId,
        context?.bootstrap?.membership?.id,
        scopeId,
        context?.bootstrap.authorizationRevision,
        lookup,
        selected,
      ].join("/")
    : "";
  const api = context?.api;
  const [result, set] = useState<{
    key: string;
    data?: Awaited<ReturnType<typeof readDirectory>>;
    state: State;
  }>();
  useEffect(() => {
    if (!key || !context || !api) {
      set(undefined);
      return;
    }
    const client = service(context);
    let stopped = false,
      timer: number | undefined,
      flight: AbortController | undefined;
    let cache: Awaited<ReturnType<typeof readDirectory>> = new Map();
    function clear() {
      window.clearTimeout(timer);
      flight?.abort();
      flight = undefined;
      cache = new Map();
    }
    async function refresh() {
      clearTimeout(timer);
      if (stopped) return;
      if (document.hidden || !navigator.onLine) {
        clear();
        set({ key, state: "error" });
        return;
      }
      if (flight) return;
      const request = (flight = new AbortController());
      const timeout = window.setTimeout(() => request.abort(), 8000);
      try {
        const next = await readDirectory([...titles.keys()], cache, (path) =>
          client.get(path, request.signal), lookup,
        );
        if (stopped || flight !== request) return;
        if (request.signal.aborted) throw Error("Expired");
        if (
          !cache.size ||
          cache.size !== next.size ||
          [...next].some(([id, b]) => cache.get(id) !== b)
        )
          set({ key, state: "ready", data: next });
        cache = next;
      } catch {
        if (stopped || flight !== request) return;
        cache = new Map();
        set({ key, state: "error" });
      } finally {
        window.clearTimeout(timeout);
        if (!stopped && flight === request) {
          flight = undefined;
          timer = window.setTimeout(refresh, 4500);
        }
      }
    }
    void refresh();
    window.addEventListener("online", refresh);
    window.addEventListener("offline", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      stopped = true;
      clear();
      window.removeEventListener("online", refresh);
      window.removeEventListener("offline", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [key, api, titles, lookup]);
  const current = result?.key === key ? result : undefined;
  const collections = useMemo(
    () =>
      current?.data
        ? joinDirectory(
            local,
            scopeId,
            titles,
            [...current.data.values()].flatMap((b) => b.pages),
          )
        : local,
    [current, local, scopeId, titles],
  );
  return (
    <Directory.Provider
      value={{
        collections,
        inspect,
        state: key ? (current?.state ?? "loading") : "idle",
      }}
    >
      {children}
    </Directory.Provider>
  );
}
