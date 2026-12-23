import { useEffect, useState } from "react";
import { ArrowLeft, Plus, Trash2 } from "lucide-react";
import { deliberationFormats, type DeliberationFormat } from "../../../../packages/contracts/deliberation";
import type { FeatureContext } from "../../feature-contract";
import type { deliberationTranslator } from "./messages";
import { formats } from "./formats";
import { deliberationService, type DeliberationDetail, type DeliberationRound } from "./model";
import { errorText } from "./view";
import { VoteBox } from "./VoteBox";
import { Results } from "./Results";

type Audience = { eligibleCount: number; members: { id: string; name: string }[] };
type Props = {
  c: FeatureContext; t: ReturnType<typeof deliberationTranslator>; format: DeliberationFormat;
  formatError: (reason: unknown) => string; existing?: DeliberationDetail;
};
function localDatetime(value?: string | null) {
  if (!value) return "";
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset()*60_000).toISOString().slice(0,16);
}

export function ComposerPage({ c,t,format,formatError,existing }: Props) {
  const chosen = formats[format], Icon = chosen.icon;
  const saved = existing?.rounds.at(-1);
  const method = saved?.method ?? deliberationFormats[format];
  const service = deliberationService(c);
  const params = new URLSearchParams(c.path.split("?")[1]);
  const roomId = params.get("room");
  const messageId = params.get("message");
  const channelId = params.get("channel");
  const publicationRoomId = !existing && channelId && /^[a-f0-9-]{36}$/i.test(channelId)
    ? channelId : undefined;
  const origin = roomId && /^[a-f0-9-]{36}$/i.test(roomId) && messageId && /^[1-9][0-9]{15,19}$/.test(messageId)
    ? {roomId,messageId} : null;
  const [title,setTitle] = useState(existing?.deliberation.title ?? "");
  const [description,setDescription] = useState(existing?.deliberation.description ?? "");
  const [unit,setUnit] = useState(existing?.deliberation.targetId ?? params.get("unit") ?? "");
  const [formalUnits, setFormalUnits] = useState<{ id: string; name: string; parentId: string | null }[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    setFormalUnits([]);
    setLoadFailed(false);
    if (c.bootstrap.modules?.organogram) {
      void service.get<{ units: typeof formalUnits }>("/formal-targets", controller.signal)
        .then(data => { if (!controller.signal.aborted) setFormalUnits(data.units); })
        .catch(() => { if (!controller.signal.aborted) setLoadFailed(true); });
    }
    return () => controller.abort();
  }, [c.organizationId, c.api, c.bootstrap.modules?.organogram]);
  const [restricted, setRestricted] = useState(existing?.deliberation.restricted ?? false);
  const [unitQuery,setUnitQuery] = useState("");
  const [children,setChildren] = useState(existing?.deliberation.includeChildren ?? !!params.get("unit"));
  const [deadline,setDeadline] = useState(localDatetime(saved?.closesAt));
  const [sourceText,setSourceText] = useState("");
  const [sourceError,setSourceError] = useState(false);
  const [options,setOptions] = useState(() => saved?.options.map(option => ({label:option.label,description:option.description ?? "",requireReason:!!option.requireReason}))
    ?? chosen.options.map((label,index) => ({label:t(label),description:"",requireReason:(format === "advice" && index === 0) || (format === "direction" && index > 0)})));
  const [min,setMin] = useState(saved?.config.min ?? (method === "CHOOSE" ? 1 : 0));
  const [max,setMax] = useState(saved?.config.max ?? (method === "CHOOSE" ? 2 : 10));
  const [budget,setBudget] = useState(saved?.config.budget ?? 10);
  const [preview,setPreview] = useState<Record<string, unknown>>();
  const [audience,setAudience] = useState<Audience>();
  const [audienceError,setAudienceError] = useState("");
  const [error,setError] = useState("");
  const [busy,setBusy] = useState(false);
  const [publication,setPublication] = useState<{ channel: string | null }>();
  const [expanded,setExpanded] = useState(false);
  useEffect(() => {
    let active = true;
    setAudience(undefined);
    setAudienceError("");
    void service.post<Audience>("/audience-preview",{targetId:unit || null,includeChildren:children}).then(data => {
      if (active) setAudience(data);
    }).catch(reason => { if (active) setAudienceError(errorText(reason,t,formatError)); });
    return () => { active = false; };
  },[c.organizationId,c.api,unit,children]);
  useEffect(() => {
    if (!origin) return;
    const controller = new AbortController();
    void c.api<{text:string}>("/organizations/" + c.organizationId + "/collaboration/rooms/" + origin.roomId + "/fluxer-source/" + origin.messageId,{signal:controller.signal})
      .then(({data}) => { if (!controller.signal.aborted) setSourceText(data.text); })
      .catch(() => { if (!controller.signal.aborted) setSourceError(true); });
    return () => controller.abort();
  },[c.organizationId,c.api,roomId,messageId]);
  useEffect(() => {
    if (!publicationRoomId) return;
    const controller = new AbortController();
    void service.get<{ channel: string | null }>("/channels/" + publicationRoomId + "/card", controller.signal)
      .then(value => { if (!controller.signal.aborted) setPublication(value); })
      .catch(() => { if (!controller.signal.aborted) setPublication({ channel: null }); });
    return () => controller.abort();
  }, [c.organizationId, c.api, publicationRoomId]);

  const config = method === "CHOOSE" ? {min,max} : method === "SCORE" ? {min,max}
    : method === "ALLOCATE" ? {budget} : method === "POSITION" ? {reason:saved?.config.reason ?? "OPTIONAL"} : {};
  const previewOptions = options.map((option,index) => ({...option,key:"o"+(index+1),label:option.label || t("Opção {n}",{n:index+1})}));
  const sampleRound = {
    id:"preview",method,config,options:previewOptions,
    result:preview ? sampleResult(method,previewOptions,preview) : null,
  } as DeliberationRound;
  const canSave = (!restricted || !!unit) && title.trim() && options.length >= 2 && options.every(option => option.label.trim())
    && (method !== "CHOOSE" || min <= max && max <= options.length)
    && (method !== "SCORE" || min < max) && (method !== "ALLOCATE" || budget > 0);
  async function save(open: boolean) {
    if (!canSave || busy) return;
    setBusy(true); setError("");
    try {
      const expectedVoters = restricted && open ? audience?.members.map(person => person.id) : undefined;
      const payload = {title,description,method,options,config,restricted, targetId:unit || null,includeChildren:children,
        closesAt:deadline ? new Date(deadline).toISOString() : null,
        ...(saved?.format === "custom" ? {} : {format})};
      const result = existing
        ? await service.patch<DeliberationDetail>("/"+existing.deliberation.id,payload,existing.deliberation.version)
        : await service.post<DeliberationDetail>("", {
            ...payload, open, expectedVoters,
            ...(origin && !sourceError ? { source: origin } : {}),
            ...(publicationRoomId && publication?.channel ? { publicationRoomId } : {}),
          });
      if (existing && open) await service.post("/"+result.deliberation.id + "/rounds/" + saved!.id + "/open",{expectedVoters});
      c.navigate("/deliberations/" + result.deliberation.id);
    } catch (reason) { setError(errorText(reason,t,formatError)); }
    finally { setBusy(false); }
  }
  const nodeIndex = new Map(c.structure.nodes.map(node => [node.nodeId, node.entityId]));
  const circles = c.structure.nodes.filter(node => node.kind === "CIRCLE").map(node => ({
    id: node.entityId, name: node.name,
    parentId: node.parentNodeId ? nodeIndex.get(node.parentNodeId) ?? null : null,
  }));
  function choices(nodes: typeof formalUnits) {
    const index = new Map(nodes.map(node => [node.id, node]));
    return nodes.map(node => {
      const path = [node.name];
      const seen = new Set([node.id]);
      let parent = node.parentId;
      while (parent && !seen.has(parent)) {
        seen.add(parent);
        const ancestor = index.get(parent);
        if (!ancestor) break;
        path.unshift(ancestor.name);
        parent = ancestor.parentId;
      }
      return { id: node.id, label: path.join(" › ") };
    }).filter(node => node.id === unit || node.label.toLocaleLowerCase().includes(unitQuery.trim().toLocaleLowerCase()))
      .map(node => <option key={node.id} value={node.id}>{node.label}</option>);
  }
  const formalChoices = choices(formalUnits), circleChoices = choices(circles);
  const unavailable = unit && ![...circles, ...formalUnits].some(node => node.id === unit);
  const preservedOrigin = new URLSearchParams(params);
  preservedOrigin.delete("format");
  const publicationChannel = existing?.deliberation.publicationChannel ?? publication?.channel;
  const checkingPublication = !!publicationRoomId && !publication;
  return <div className="delib-shell">
    <button className="delib-back" onClick={() => c.navigate(existing ? "/deliberations/" + existing.deliberation.id : "/deliberations/new?" + preservedOrigin)}>
      <ArrowLeft size={15}/>{t(existing ? "Voltar" : "Trocar formato")}
    </button>
    <header className="delib-head"><div><h1>{t(existing ? "Editar rascunho" : "Nova deliberação")}</h1>
      <p className="delib-meta">{t(chosen.name)}</p></div></header>
    <div className="delib-compose-grid">
      <aside className="delib-block delib-compose-preview">
        <span className="delib-format-icon"><Icon size={22}/></span><h2>{t("Sobre este formato")}</h2>
        <h3>{t(chosen.name)}</h3><p>{t(chosen.short)}</p><p className="delib-meta">{t(chosen.read)}</p>
        <details open><summary>{t("Experimentar")}</summary>
          <p className="delib-meta">{t("Prévia sem registro de voto")}</p>
          <VoteBox key={JSON.stringify([method,config,options.length])} round={sampleRound} t={t} busy={false} preview
            submit={async response => setPreview(response)}/>
          {sampleRound.result && <Results t={t} round={sampleRound} members={[]}/>}
        </details>
      </aside>
      <form className="delib-composer" onSubmit={event => {event.preventDefault(); void save(false);}}>
        <section className="delib-block">
          <label className="delib-field">{t("Título")}<input required maxLength={200} value={title} onChange={e => setTitle(e.target.value)}/></label>
          <label className="delib-field">{t("Contexto (opcional)")}<textarea rows={4} maxLength={20000} value={description} onChange={e => setDescription(e.target.value)}/></label>
          {origin && <div className="delib-confirm">
            <strong>{t("Origem")}</strong>
            {sourceError ? <p role="alert">{t("Não foi possível ler a mensagem de origem.")}</p> :
              <><blockquote>{sourceText || t("Carregando…")}</blockquote>
              {sourceText && <button type="button" className="delib-secondary" onClick={() => setDescription((description ? description+"\n\n" : "") + sourceText.slice(0,Math.max(0,20000-description.length-2)))}>{t("Citar no contexto visível à organização")}</button>}</>}
          </div>}
        </section>
        <section className="delib-block"><h2>{t("Opções")}</h2>
          {options.map((option,index) => <div className="delib-composer-option" key={index}>
            <label className="delib-field">{t("Opção {n}",{n:index+1})}
              <input value={option.label} required maxLength={160} onChange={e => setOptions(options.map((item,i) => i === index ? {...item,label:e.target.value} : item))}/>
            </label>
            {method === "POSITION" && <label className="delib-check"><input type="checkbox" checked={option.requireReason}
              onChange={e => setOptions(options.map((item,i) => i === index ? {...item,requireReason:e.target.checked} : item))}/>{t("Exigir motivo nesta opção")}</label>}
            <button className="delib-icon-btn" type="button" aria-label={t("Remover opção")} disabled={options.length <= 2}
              onClick={() => {setPreview(undefined); setOptions(options.filter((_,i) => i !== index));}}><Trash2 size={16}/></button>
          </div>)}
          <button className="delib-secondary" type="button" disabled={options.length >=30}
            onClick={() => {setPreview(undefined);setOptions([...options,{label:"",description:"",requireReason:false}]);}}><Plus size={15}/>{t("Adicionar opção")}</button>
          {(method === "CHOOSE" || method === "SCORE") && <div className="delib-inline">
            <label className="delib-field">{t(method === "SCORE" ? "Nota mínima" : "Mínimo de escolhas")}
              <input type="number" min={0} max={method === "CHOOSE" ? options.length : 99} value={min} onChange={e => {setPreview(undefined);setMin(Number(e.target.value));}}/>
            </label>
            <label className="delib-field">{t(method === "SCORE" ? "Nota máxima" : "Máximo de escolhas")}
              <input type="number" min={1} max={method === "CHOOSE" ? options.length : 100} value={max} onChange={e => {setPreview(undefined);setMax(Number(e.target.value));}}/>
            </label>
          </div>}
          {method === "ALLOCATE" && <label className="delib-field">{t("Orçamento de pontos")}
            <input type="number" min={1} max={1000} value={budget} onChange={e => {setPreview(undefined);setBudget(Number(e.target.value));}}/>
          </label>}
        </section>
        <section className="delib-block"><h2>{t("Quem responde")}</h2>
          <label className="delib-field">{t("Buscar unidade")}<input value={unitQuery} onChange={e => setUnitQuery(e.target.value)}/></label>
          <label className="delib-field">{t("Unidade da estrutura")}<select value={unit} onChange={e => setUnit(e.target.value)}>
            <option value="" disabled={restricted}>{t("Organização inteira")}</option>
            {unavailable && <option value={unit} disabled>{audienceError || t("Carregando…")}</option>}
            {!!formalChoices.length && <optgroup label={t("Organograma")}>{formalChoices}</optgroup>}
            {!!circleChoices.length && <optgroup label={t("Círculos")}>{circleChoices}</optgroup>}
          </select></label>
          {loadFailed && <p role="alert">{t("Organograma")} · {t("Não foi possível carregar.")}</p>}
          {unit && <label className="delib-check"><input type="checkbox" checked={children} onChange={e => setChildren(e.target.checked)}/>{t("Incluir subunidades")}</label>}
          <div className="delib-visibility">
            {unit && !publicationRoomId && !publicationChannel &&
              <label className="delib-check">
                <input type="checkbox" checked={restricted} onChange={e => setRestricted(e.target.checked)} />
                {t("Restringir a leitura")}
              </label>}
            <p>{restricted
              ? t("Só quem pode votar, quem conduz a consulta e os proprietários da organização podem ver a pergunta e o resultado.")
              : t("Todos os membros internos podem ler a consulta e o resultado.")}</p>
            <p>{t("Durante a votação, cada pessoa vê apenas o próprio voto. Ao encerrar, as justificativas podem identificar quem respondeu.")}</p>
          </div>
          {audienceError && <p role="alert">{audienceError}</p>}
          {audience && <button type="button" className="delib-secondary" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            {t("Ver quem vai poder votar ({count})",{count:audience.eligibleCount})}
          </button>}
          {audience?.eligibleCount === 0 && <p role="status">{t("Nenhuma pessoa pode votar neste destino.")}</p>}
          {expanded && audience && <><p className="delib-meta">{t("A lista é congelada ao abrir a votação.")}</p>
            <ul className="delib-audience">{audience.members.map(person => <li key={person.id}>{person.name}</li>)}</ul></>}
        </section>
        <section className="delib-block"><label className="delib-field">{t("Prazo de votação (opcional)")}
          <input type="datetime-local" value={deadline} onChange={e => setDeadline(e.target.value)}/></label></section>
        {error && <p role="alert" className="delib-alert">{error}</p>}
        {publicationChannel && <p className="delib-meta">
          {t("Ao abrir a votação, o título e o link serão publicados em #{channel}.", { channel: publicationChannel })}{" "}
          {t("O canal receberá um resumo dos votos ao encerrar.")}
        </p>}
        <footer className="delib-composer-footer">
          <button type="submit" className="delib-secondary" disabled={!canSave || busy || checkingPublication}>{t("Salvar rascunho")}</button>
          <button type="button" className="delib-primary" disabled={!canSave || busy || checkingPublication || !audience?.eligibleCount}
            onClick={() => void save(true)}>{t("Abrir votação")}</button>
        </footer>
      </form>
    </div>
  </div>;
}
function sampleResult(method: DeliberationRound["method"], options: DeliberationRound["options"], ballot: Record<string,any>) {
  const totalSelections = ballot.choices?.length ?? 1;
  const totalPoints = method === "RANK" ? options.length*(options.length+1)/2
    : (Object.values(ballot.points ?? {}) as number[]).reduce((sum, points) => sum + points,0);
  return {method,totalBallots:1,totalSelections,totalPoints,
    options:options.map(option => ({...option,
      count: Number(ballot.option === option.key || ballot.choices?.includes(option.key) === true),
      ...(method === "SCORE" ? {mean:ballot.scores?.[option.key],sum:ballot.scores?.[option.key],voters:1} : {}),
      ...(["ALLOCATE","RANK"].includes(method) ? {points:method === "RANK" ? options.length-ballot.order.indexOf(option.key) : ballot.points?.[option.key] ?? 0} : {}),
    }))};
}
