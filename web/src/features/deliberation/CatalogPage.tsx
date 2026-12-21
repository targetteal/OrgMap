import { useEffect, useState } from "react";
import { ArrowUpRight, Plus } from "lucide-react";
import type { FeatureContext } from "../../feature-contract";
import type { deliberationTranslator } from "./messages";
import { formatGroups, formats } from "./formats";
import { deliberationService, type DeliberationListItem } from "./model";
import { destinationName, errorText, formatName, statusKey } from "./view";

const tabs = [
  ["pending","Do meu voto"], ["open","Abertas"], ["closed","Encerradas"], ["draft","Rascunhos"],
  ["all","Todas"], ["archived","Arquivadas"],
] as const;
type Props = {
  c: FeatureContext;
  t: ReturnType<typeof deliberationTranslator>;
  formatError: (reason: unknown) => string;
  formatInstant: (value: string | Date | null | undefined, includeTime?: boolean) => string;
  choosing: boolean;
};
type Page = { deliberations: DeliberationListItem[]; hasMore: boolean };

export function CatalogPage({ c, t, formatError, formatInstant, choosing }: Props) {
  const [initial, setInitial] = useState<Page>();
  const [result, setResult] = useState<Page>();
  const [error, setError] = useState("");
  const [status, setStatus] = useState("all");
  const [search, setSearch] = useState("");
  const [format, setFormat] = useState("");
  const [unit, setUnit] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const query = new URLSearchParams({ status, q:search, page:String(page) });
  if (format) query.set("format",format);
  if (unit) query.set("entityId",unit);
  if (from) query.set("from",new Date(from + "T00:00").toISOString());
  if (to) {
    const end = new Date(to + "T00:00");
    end.setDate(end.getDate() + 1);
    query.set("to",end.toISOString());
  }
  const filter = query.toString();
  const origin = new URLSearchParams(c.path.split("?")[1]);
  useEffect(() => {
    const control = new AbortController();
    void deliberationService(c).get<Page>("?status=open",control.signal).then(data => {
      if (!control.signal.aborted) setInitial(data);
    }).catch(reason => {
      if (!control.signal.aborted) setError(errorText(reason,t,formatError));
    });
    return () => control.abort();
  },[c.api,c.organizationId]);
  useEffect(() => {
    const control = new AbortController();
    const timer = window.setTimeout(() => {
      void deliberationService(c).get<Page>("?" + filter,control.signal).then(data => {
        if (!control.signal.aborted) { setResult(data); setError(""); }
      }).catch(reason => { if (!control.signal.aborted) setError(errorText(reason,t,formatError)); });
    }, search ? 200 : 0);
    return () => { clearTimeout(timer); control.abort(); };
  },[c.api,c.organizationId,filter]);
  const select = (key: string) => {
    origin.set("format",key);
    c.navigate("/deliberations/new?" + origin);
  };
  const open = (entry: DeliberationListItem) => c.navigate("/deliberations/" + entry.id);
  const openRows = initial?.deliberations ?? [];
  return <div className="delib-shell">
    <header className="delib-head"><div><h1>{t(choosing ? "Nova deliberação" : "Deliberações")}</h1></div>
      {!choosing && <button className="delib-primary" onClick={() => c.navigate("/deliberations/new")}><Plus size={16}/>{t("Nova deliberação")}</button>}
      {choosing && <button className="delib-back" onClick={() => c.navigate("/deliberations")}>{t("Voltar para deliberações")}</button>}
    </header>
    {error && <p role="alert" className="delib-alert">{error}</p>}
    {!choosing && openRows.length > 0 && <section className="delib-now">
      <h2>{t("Abertas agora")}</h2>
      <div>{openRows.slice(0,4).map(row => <button key={row.id} className="delib-secondary" onClick={() => open(row)}>
        {row.title}<ArrowUpRight size={15}/>
      </button>)}</div>
    </section>}
    {(initial || result) && <section aria-label={t("Comece por um formato")} className="delib-format-catalog">
      <h2>{t("Comece por um formato")}</h2>
      {formatGroups.map(group => <section key={group.title} className="delib-format-group">
        <h3>{t(group.title)}</h3>
        <div className="delib-format-grid">
          {group.formats.map(key => {
            const format = formats[key], Icon = format.icon;
            return <button key={key} className="delib-format-tile" onClick={() => select(key)}>
              <span className="delib-format-icon"><Icon size={20}/></span>
              <strong>{t(format.name)}</strong>
              <span>{t(format.short)}</span>
              <span className={"delib-mini delib-mini--"+key} aria-hidden="true">
                {key === "direction" || key === "proposal" || key === "optIn" || key === "advice" || key === "gradient"
                  ? (key === "gradient" ? [formats.gradient.options[0],formats.gradient.options[2],formats.gradient.options[7]] : format.options)
                    .map(option => <i key={option}>{t(option)}</i>)
                  : key === "allocation" ? <span className="delib-mini-points">{[5,3,2].map(amount => <i key={amount}>{amount}</i>)}</span>
                  : key === "ranking" ? format.options.map((_,index) => <span className="delib-mini-rank" key={index}>{index+1}<b/></span>)
                  : format.options.slice(0,3).map((option,index) => <b key={option} style={{width:(82-index*22) + "%"}}/>)}
              </span>
              <span className="delib-format-action">{t("Ver como funciona")} <ArrowUpRight size={15}/></span>
            </button>;
          })}
        </div>
      </section>)}
    </section>}
    {!choosing && result && <section className="delib-record">
      <h2>{t("Suas deliberações")}</h2>
      <nav className="delib-tabs" aria-label={t("Suas deliberações")}>
        {tabs.map(([key,name]) => <button key={key} className="delib-secondary" aria-pressed={key === status}
          onClick={() => { setStatus(key); setPage(1); }}>{t(name)}</button>)}
      </nav>
      <div className="delib-filters">
        <label className="delib-field">{t("Buscar")}<input type="search" value={search} onChange={e => { setSearch(e.target.value); setPage(1); }}/></label>
        <label className="delib-field">{t("Formato")}<select value={format} onChange={e => { setFormat(e.target.value); setPage(1); }}>
          <option value="">{t("Todas")}</option>
          {Object.entries(formats).map(([key, entry]) => <option key={key} value={key}>{t(entry.name)}</option>)}
        </select></label>
        <label className="delib-field">{t("Unidade da estrutura")}<select value={unit} onChange={e => { setUnit(e.target.value); setPage(1); }}>
          <option value="">{t("Todas")}</option>
          {c.structure.nodes.filter(node => node.kind === "CIRCLE").map(node => <option key={node.nodeId} value={node.entityId}>{node.name}</option>)}
        </select></label>
        <label className="delib-field">{t("Criada a partir de")}<input type="date" value={from} onChange={e => { setFrom(e.target.value); setPage(1); }}/></label>
        <label className="delib-field">{t("Criada até")}<input type="date" value={to} onChange={e => { setTo(e.target.value); setPage(1); }}/></label>
      </div>
      {!result.deliberations.length && <p role="status" className="delib-muted">{t("Nenhuma deliberação encontrada.")}</p>}
      <div className="delib-list">{result.deliberations.map(item => {
        const status = statusKey(item), round = item.rounds.at(-1);
        return <button type="button" className="delib-card" key={item.id} onClick={() => open(item)}>
          <div className="delib-card-top"><span className={"delib-tag delib-tag--"+status.tone}>{t(status.key)}</span>
            {round && <span className="delib-meta">{formatName(round,t)}</span>}
            <ArrowUpRight size={16} className="delib-card-arrow"/>
          </div>
          <strong>{item.title}</strong>
          <p className="delib-meta">{destinationName(c,item,t)}
            {round?.closesAt && " · " + formatInstant(round.closesAt,true)}
            {round && round.state !== "DRAFT" && " · " + t("{voted} de {count} votaram",{voted:round.submittedCount,count:round.eligibleCount})}</p>
        </button>;
      })}</div>
      {(page > 1 || result.hasMore) && <div className="delib-actions">
        <button className="delib-secondary" disabled={page === 1} onClick={() => setPage(page-1)}>{t("Anterior")}</button>
        <button className="delib-secondary" disabled={!result.hasMore} onClick={() => setPage(page+1)}>{t("Próxima")}</button>
      </div>}
    </section>}
    {!error && !initial && !result && <p role="status">{t("Carregando…")}</p>}
  </div>;
}
