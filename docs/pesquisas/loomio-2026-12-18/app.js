/* Loomio · Inventário de decisão para o OrgMap — app shell + protótipos */
(() => {
  "use strict";

  const D = window.LOOMIO_DATA;
  const METHODS = D.methods;
  const METHOD_BY_ID = Object.fromEntries(METHODS.map((m) => [m.id, m]));
  const FAMILIES = D.families;
  const SHOT = (file) => "shots/" + file;
  const REDUCED = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ── utilidades ─────────────────────────────────────────── */
  const $ = (sel, el = document) => el.querySelector(sel);
  const $$ = (sel, el = document) => Array.from(el.querySelectorAll(sel));
  const esc = (value = "") =>
    String(value).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
  const num = (n, digits = 0) =>
    Number(n).toLocaleString("pt-BR", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const pctOf = (part, total) => (total > 0 ? Math.round((part / total) * 100) : 0);
  const countBy = (list, key) => list.reduce((acc, item) => { const k = item[key]; acc[k] = (acc[k] || 0) + 1; return acc; }, {});
  const widthFor = (pct, active) => (pct > 0 ? Math.max(pct, 2) : active ? 2 : 0);

  const STATUS = {
    exists: { cls: "exists", label: "Já no OrgMap" },
    partial: { cls: "partial", label: "Parcial no OrgMap" },
    gap: { cls: "gap", label: "Gap no OrgMap" },
  };
  const VERDICT = {
    integrar: { cls: "integrar", label: "Vale como plugin" },
    estender: { cls: "estender", label: "Estender módulo existente" },
    pular: { cls: "pular", label: "Não integrar" },
  };

  const PLATFORM_COUNT = D.platform.reduce((sum, section) => sum + section.items.length, 0);

  /* ── estado ─────────────────────────────────────────────── */
  const protoStates = new Map();
  let fitFilter = "todos";
  let lastPath = null;
  const lb = { items: [], index: 0, lastFocus: null };

  /* ── protótipos: estado ─────────────────────────────────── */
  function initProto(m) {
    const sc = m.scenario || {};
    const s = { error: "", published: false };
    switch (m.kind) {
      case "position":
      case "event":
        s.choice = null; s.reason = ""; s.ownVote = null;
        break;
      case "choose":
        s.selected = []; s.ownVote = null;
        break;
      case "score":
        s.scores = Object.fromEntries(sc.options.map((o) => [o.key, Math.round(((sc.min ?? 0) + (sc.max ?? 10)) / 2)]));
        s.ownVote = null;
        break;
      case "allocate":
        s.points = Object.fromEntries(sc.options.map((o) => [o.key, 0]));
        s.ownVote = null;
        break;
      case "rank":
        s.order = sc.options.map((o) => o.key);
        s.ownVote = null;
        break;
      case "time":
        s.avail = Object.fromEntries(sc.slots.map((x) => [x.id, null]));
        s.ownVote = null;
        break;
      case "stv":
        s.ranking = [];
        s.ownVote = null;
        break;
      case "question":
        s.draft = ""; s.extra = [];
        break;
    }
    return s;
  }
  function getProto(m) {
    if (!protoStates.has(m.id)) protoStates.set(m.id, initProto(m));
    return protoStates.get(m.id);
  }

  /* ── protótipos: apuração ───────────────────────────────── */
  function positionVotes(m, s) {
    return [...m.scenario.seed, ...(s.ownVote ? [s.ownVote] : [])];
  }
  function positionStatus(m, votes, s) {
    const counts = countBy(votes, "choice");
    const total = votes.length;
    const c = (k) => counts[k] || 0;
    switch (m.id) {
      case "sense-check": {
        if (c("needs_a_rethink") > 0) return { tone: "warn", text: "Há quem peça para repensar: volte à discussão antes da proposta." };
        if (c("looks_good") > total / 2) return { tone: "ok", text: "Rumo parece bom: seguir para a proposta formal." };
        return { tone: "warn", text: "Rumo promissor, com ajustes: leia os motivos antes de avançar." };
      }
      case "advice":
        return { tone: "neutral", text: `${c("advise")} conselho(s) registrado(s) · ${c("abstain")} abstenção(ões) — os motivos são a substância.` };
      case "consent":
        return c("objection") > 0
          ? { tone: "bad", text: `${c("objection")} objeção(ões) a examinar antes de adotar.` }
          : { tone: "ok", text: "Sem objeções: seguro tentar." };
      case "consensus":
        if (c("block") > 0) return { tone: "bad", text: "Bloqueio ativo: necessidade fundamental ou princípio em jogo." };
        if (c("disagree") > 0) return { tone: "warn", text: `${c("disagree")} discordância(s) a ouvir antes de fechar.` };
        return { tone: "ok", text: "Sem bloqueios nem discordâncias registradas: consenso possível." };
      case "proposal-classic":
        if (c("agree") > c("disagree")) return { tone: "ok", text: "Maioria concorda." };
        if (c("agree") === c("disagree")) return { tone: "warn", text: "Empate: sem maioria clara." };
        return { tone: "bad", text: "Maioria discorda." };
      case "majority": {
        const eligible = m.scenario.eligible || total;
        const quorumPct = m.scenario.quorumPct || 0;
        const supportPct = m.scenario.supportPct || 50;
        const turnout = pctOf(total, eligible);
        const yesShare = pctOf(c("yes"), total);
        if (turnout < quorumPct) return { tone: "warn", text: `Quórum não atingido: ${turnout}% de ${quorumPct}% de participação.` };
        if (yesShare >= supportPct) return { tone: "ok", text: `Aprovado: ${yesShare}% de sim e quórum de ${turnout}%.` };
        return { tone: "bad", text: `Rejeitado: ${yesShare}% de sim (mínimo ${supportPct}%).` };
      }
      case "gradients": {
        const top = m.scenario.options.slice().sort((a, b) => c(b.key) - c(a.key))[0];
        if (c("veto") > 0) return { tone: "bad", text: `Há veto. Ponto mais escolhido: ${top.label}.` };
        return { tone: "neutral", text: `Ponto mais escolhido: ${top.label}.` };
      }
      case "opt-in":
        return c("accept") >= c("decline")
          ? { tone: "ok", text: "Adesão majoritária." }
          : { tone: "warn", text: "A maioria recusou nesta rodada." };
      default:
        return { tone: "neutral", text: `${total} voto(s) registrados.` };
    }
  }

  function resultPosition(m, s) {
    const sc = m.scenario;
    const votes = positionVotes(m, s);
    const counts = countBy(votes, "choice");
    const total = votes.length;
    const bars = sc.options.map((o) => {
      const ct = counts[o.key] || 0;
      const pc = pctOf(ct, total);
      return `<div class="bar-row" style="--c:${o.color || "var(--teal)"}">
        <div class="bar-head"><span class="lbl"><i></i>${esc(o.label)}</span><span class="val">${ct} <small>· ${pc}%</small></span></div>
        <div class="bar-track"><div class="bar-fill" style="--w:${widthFor(pc, ct > 0)}%"></div></div>
      </div>`;
    }).join("");

    let status = "";
    if (m.kind === "event") {
      const g = counts.going || 0, y = counts.maybe || 0, n = counts.not_going || 0;
      status = `<div class="status-pill neutral">${g} vão · ${y} talvez · ${n} não vão</div>`;
    } else {
      const st = positionStatus(m, votes, s);
      status = `<div class="status-pill ${st.tone}">${esc(st.text)}</div>`;
    }

    let quorum = "";
    if (sc.quorumPct) {
      const eligible = sc.eligible || total;
      const participation = pctOf(total, eligible);
      const met = participation >= sc.quorumPct;
      quorum = `<div class="quorum">
        <div class="quorum-head"><span>Quórum</span><span><b>${participation}%</b> de ${sc.quorumPct}% · ${total} de ${eligible} pessoas</span></div>
        <div class="quorum-track"><i style="width:${Math.min(100, participation)}%; background:${met ? "var(--green)" : "var(--ochre)"}"></i></div>
      </div>`;
    }

    const withReason = votes.filter((v) => v.reason && v.reason.trim());
    const reasons = withReason.length
      ? `<div class="reasons-title">Motivos registrados</div><div class="reasons-list">${withReason.slice(0, 5).map((v) => {
          const opt = sc.options.find((o) => o.key === v.choice);
          return `<div class="reason-item"><span class="who">${esc(v.name)}</span> · <span class="choice">${esc(opt ? opt.label : v.choice)}</span><p>${esc(v.reason)}</p></div>`;
        }).join("")}${withReason.length > 5 ? `<div class="result-note">+ ${withReason.length - 5} outro(s) motivo(s) na versão completa.</div>` : ""}</div>`
      : `<p class="reason-empty">Nenhum motivo escrito ainda.</p>`;

    const outcome = outcomeBlock(m, s);

    return `<div class="result-head"><h4>Resultado</h4><span class="count">${total} voto(s)${s.ownVote ? " · inclui o seu" : ""}</span></div>
      <div class="bars">${bars}</div>${status}${quorum}${reasons}
      ${outcome}`;
  }

  function resultEvent(m, s) {
    const sc = m.scenario;
    const votes = positionVotes(m, s);
    const total = votes.length;
    const groups = sc.options.map((o) => {
      const members = votes.filter((v) => v.choice === o.key);
      const pc = pctOf(members.length, total);
      return `<div class="bar-row" style="--c:${o.color || "var(--teal)"}">
        <div class="bar-head"><span class="lbl"><i></i>${esc(o.label)}</span><span class="val">${members.length} <small>· ${pc}%</small></span></div>
        <div class="bar-track"><div class="bar-fill" style="--w:${widthFor(pc, members.length > 0)}%"></div></div>
        <div class="names" style="font-size:10.5px;color:var(--muted);margin-top:3px;">${members.map((v) => esc(v.name)).join(", ") || "—"}</div>
      </div>`;
    }).join("");
    const outcome = outcomeBlock(m, s);
    return `<div class="result-head"><h4>Presença</h4><span class="count">${total} resposta(s)${s.ownVote ? " · inclui a sua" : ""}</span></div>
      <div class="bars">${groups}</div>${outcome}`;
  }

  function outcomeBlock(m, s) {
    if (!s.ownVote) return "";
    if (!s.published) {
      if (m.kind === "question") return "";
      return `<div class="proto-actions"><button class="btn btn--sm" type="button" data-action="proto-publish">Publicar outcome</button></div>`;
    }
    let title = m.outcome.title;
    let text = m.outcome.text;
    if (m.id === "time-poll") {
      const best = bestTimeSlot(m, s);
      if (best) text = `${best.label}, ${best.sub}. A disponibilidade está registrada; o próximo passo é criar o Event para confirmar presença.`;
    }
    if (m.id === "stv") {
      const res = stvResult(m, s);
      const names = res.elected.map((id) => (m.scenario.options.find((o) => o.key === id) || {}).label).filter(Boolean);
      text = `${names.join(" e ")} ocupam ${m.scenario.seats === 1 ? "a vaga" : "as " + m.scenario.seats + " vagas"}. A apuração rodada a rodada fica registrada para auditoria.`;
    }
    return `<div class="outcome"><div class="k">Outcome publicado</div><h5>${esc(title)}</h5><p>${esc(text)}</p>${m.id === "consent" || m.id === "sense-check" || m.id === "consensus" ? `<span class="review">↻ revisão sugerida em 6 meses</span>` : ""}</div>`;
  }

  function votePosition(m, s) {
    const sc = m.scenario;
    if (s.ownVote) {
      const opt = sc.options.find((o) => o.key === s.ownVote.choice);
      return `<div class="own-vote">
        <div><div class="who">Seu voto</div><div class="val">${esc(opt ? opt.label : "")}</div>${s.ownVote.reason ? `<p>${esc(s.ownVote.reason)}</p>` : ""}</div>
        <button class="btn btn--sm btn--ghost change" type="button" data-action="proto-revote">Trocar voto</button>
      </div>
      <p class="result-note">Enquanto a votação está aberta, dá para mudar a posição. O resultado à direita já inclui o seu voto.</p>`;
    }
    const chosen = sc.options.find((o) => o.key === s.choice);
    const dense = sc.options.length > 3;
    const opts = sc.options.map((o) => `<button type="button" class="opt ${dense ? "opt--dense" : ""} ${s.choice === o.key ? "is-selected" : ""}" data-action="proto-pick" data-key="${esc(o.key)}">
      <span class="opt-icon" aria-hidden="true">${esc(o.icon || "•")}</span>
      <span><span class="opt-label">${esc(o.label)}</span><span class="opt-meaning">${esc(o.meaning || "")}</span></span>
      <span class="opt-check" aria-hidden="true"></span>
    </button>`).join("");
    const needReason = chosen && chosen.requireReason;
    const reasonLabel = chosen
      ? (chosen.prompt || (needReason ? "Explique seu voto (obrigatório)" : "Explique seu voto (opcional)"))
      : "Motivo do voto (opcional)";
    const reasonField = s.choice ? `<div class="reason-box">
      <label for="reason-${m.id}">${esc(reasonLabel)} ${needReason ? '<span class="req">*</span>' : ""}</label>
      <textarea id="reason-${m.id}" data-proto-input="reason" placeholder="${esc(chosen && chosen.prompt ? chosen.prompt : "O que sustenta a sua posição?")}">${esc(s.reason)}</textarea>
    </div>` : "";
    return `<div class="opt-list ${dense ? "opt-list--dense" : ""}">${opts}</div>
      ${reasonField}
      ${s.error ? `<div class="proto-error">${esc(s.error)}</div>` : ""}
      <div class="proto-actions">
        <button class="btn" type="button" data-action="proto-submit-position" ${s.choice ? "" : "disabled"}>Registrar voto</button>
        <span class="small muted">${m.kind === "event" ? "Resposta nominal, peso igual." : s.choice ? "Você pode mudar o voto enquanto aberto." : "Selecione uma opção para liberar o registro."}</span>
      </div>`;
  }

  function voteChoose(m, s) {
    const sc = m.scenario;
    const opts = sc.options.map((o) => `<button type="button" class="opt ${s.selected.includes(o.key) ? "is-selected" : ""}" data-action="proto-choose-toggle" data-key="${esc(o.key)}">
      <span class="opt-icon" aria-hidden="true">${esc(o.icon || "•")}</span>
      <span><span class="opt-label">${esc(o.label)}</span><span class="opt-meaning">${esc(o.meaning || "")}</span></span>
      <span class="opt-check" aria-hidden="true"></span>
    </button>`).join("");
    return `<p class="choose-count">Escolha de <b>${sc.min}</b> a <b>${sc.max}</b> opções · <b>${s.selected.length}</b> selecionada(s)</p>
      <div class="opt-list">${opts}</div>
      ${s.error ? `<div class="proto-error">${esc(s.error)}</div>` : ""}
      <div class="proto-actions">
        ${s.ownVote ? `<span class="tag tag--green">Voto registrado · altere as opções para revisar</span>` : `<button class="btn" type="button" data-action="proto-submit-choose" ${s.selected.length >= sc.min ? "" : "disabled"}>Registrar voto</button>`}
      </div>`;
  }
  function resultChoose(m, s) {
    const sc = m.scenario;
    const votes = [...sc.seed, ...(s.ownVote ? [s.ownVote] : [])];
    const counts = {};
    votes.forEach((v) => v.choices.forEach((k) => { counts[k] = (counts[k] || 0) + 1; }));
    const totalSel = votes.reduce((sum, v) => sum + v.choices.length, 0);
    const bars = sc.options.map((o) => {
      const ct = counts[o.key] || 0;
      const pc = pctOf(ct, totalSel);
      return `<div class="bar-row" style="--c:${o.color || "var(--teal)"}">
        <div class="bar-head"><span class="lbl"><i></i>${esc(o.label)}</span><span class="val">${ct} <small>· ${pc}% das seleções</small></span></div>
        <div class="bar-track"><div class="bar-fill" style="--w:${widthFor(pc, ct > 0)}%"></div></div>
      </div>`;
    }).join("");
    return `<div class="result-head"><h4>Resultado</h4><span class="count">${votes.length} voto(s) · ${totalSel} seleções</span></div>
      <div class="bars">${bars}</div>
      <p class="result-note">Cada pessoa podia escolher até ${sc.max}; por isso os percentuais são sobre seleções, não sobre pessoas.</p>
      ${outcomeBlock(m, s)}`;
  }

  function voteScore(m, s) {
    const sc = m.scenario;
    const rows = sc.options.map((o) => `<div class="score-row">
      <div class="score-row-top">
        <span><span class="nm">${esc(o.label)}</span><span class="meaning">${esc(o.meaning || "")}</span></span>
        <span class="score-val" data-score-out="${esc(o.key)}">${s.scores[o.key]}</span>
      </div>
      <input type="range" min="${sc.min ?? 0}" max="${sc.max ?? 10}" step="1" value="${s.scores[o.key]}" data-proto-input="score" data-key="${esc(o.key)}" aria-label="Nota para ${esc(o.label)}">
      <div class="score-scale"><span>${sc.min ?? 0}</span><span>${sc.max ?? 10}</span></div>
    </div>`).join("");
    return `<div class="score-list">${rows}</div>
      <div class="proto-actions">
        ${s.ownVote ? `<span class="tag tag--green">Voto registrado · mover os sliders revisa o voto</span>` : `<button class="btn" type="button" data-action="proto-submit-score">Registrar voto</button>`}
      </div>`;
  }
  function resultScore(m, s) {
    const sc = m.scenario;
    const votes = [...sc.seed, ...(s.ownVote ? [s.ownVote] : [])];
    const min = sc.min ?? 0, max = sc.max ?? 10;
    const stats = sc.options.map((o) => {
      const vals = votes.map((v) => Number(v.scores[o.key])).filter((v) => !Number.isNaN(v));
      const sum = vals.reduce((a, b) => a + b, 0);
      const mean = vals.length ? sum / vals.length : 0;
      return { o, sum, mean, voters: vals.length, pc: max > 0 ? Math.round((mean / max) * 100) : 0 };
    });
    const bars = stats.map(({ o, sum, mean, voters, pc }) => `<div class="bar-row" style="--c:${o.color || "var(--teal)"}">
      <div class="bar-head"><span class="lbl"><i></i>${esc(o.label)}</span><span class="val">${num(mean, 1)} <small>média · ${num(sum)} pts · ${voters} votantes</small></span></div>
      <div class="bar-track"><div class="bar-fill" style="--w:${pc}%"></div></div>
    </div>`).join("");
    return `<div class="result-head"><h4>Resultado</h4><span class="count">${votes.length} voto(s)${s.ownVote ? " · inclui o seu" : ""}</span></div>
      <div class="bars">${bars}</div>
      <p class="result-note">A média é o número principal; compare com cautela quando o número de votantes varia e leia os motivos antes de diferenças pequenas.</p>
      ${outcomeBlock(m, s)}`;
  }

  function voteAllocate(m, s) {
    const sc = m.scenario;
    const used = Object.values(s.points).reduce((a, b) => a + b, 0);
    const left = sc.budget - used;
    const rows = sc.options.map((o) => `<div class="alloc-row">
      <div class="alloc-info"><span class="nm">${esc(o.label)}</span><span class="meaning">${esc(o.meaning || "")}</span></div>
      <div class="stepper">
        <button type="button" data-action="proto-alloc" data-key="${esc(o.key)}" data-delta="-1" aria-label="Tirar um ponto de ${esc(o.label)}" ${s.points[o.key] <= 0 ? "disabled" : ""}>−</button>
        <output>${s.points[o.key]}</output>
        <button type="button" data-action="proto-alloc" data-key="${esc(o.key)}" data-delta="1" aria-label="Dar um ponto a ${esc(o.label)}" ${left <= 0 ? "disabled" : ""}>+</button>
      </div>
    </div>`).join("");
    return `<div class="alloc-budget"><span><strong>Orçamento:</strong> ${sc.budget} pontos</span><span class="left ${left === 0 ? "zero" : ""}">Restam ${left}</span></div>
      <div class="alloc-track"><i style="--w:${pctOf(used, sc.budget)}%"></i></div>
      <div class="alloc-list">${rows}</div>
      ${s.error ? `<div class="proto-error">${esc(s.error)}</div>` : ""}
      <div class="proto-actions">
        ${s.ownVote ? `<span class="tag tag--green">Voto registrado · altere os pontos para revisar</span>` : `<button class="btn" type="button" data-action="proto-submit-allocate">Registrar voto</button>`}
        <span class="small muted">Pode deixar pontos sem usar.</span>
      </div>`;
  }
  function resultAllocate(m, s) {
    const sc = m.scenario;
    const votes = [...sc.seed, ...(s.ownVote ? [s.ownVote] : [])];
    const allocations = votes.map((v) => Object.values(v.points).reduce((a, b) => a + b, 0));
    const totalPoints = allocations.reduce((a, b) => a + b, 0);
    const stats = sc.options.map((o) => {
      const total = votes.reduce((sum, v) => sum + (Number(v.points[o.key]) || 0), 0);
      const givers = votes.filter((v) => (Number(v.points[o.key]) || 0) > 0).length;
      const mean = givers ? total / givers : 0;
      return { o, total, givers, mean };
    }).sort((a, b) => b.total - a.total);
    const bars = stats.map(({ o, total, givers, mean }) => {
      const pc = pctOf(total, totalPoints);
      return `<div class="bar-row" style="--c:${o.color || "var(--teal)"}">
        <div class="bar-head"><span class="lbl"><i></i>${esc(o.label)}</span><span class="val">${total} <small>pts · ${pc}% · média ${num(mean, 1)} entre ${givers}</small></span></div>
        <div class="bar-track"><div class="bar-fill" style="--w:${widthFor(pc, total > 0)}%"></div></div>
      </div>`;
    }).join("");
    return `<div class="result-head"><h4>Resultado</h4><span class="count">${votes.length} voto(s) · ${totalPoints} pontos distribuídos</span></div>
      <div class="bars">${bars}</div>
      <p class="result-note">Totais de pontos mostram prioridade relativa. Leia junto com quem apoiou e com os motivos: apoio amplo ≠ apoio forte de poucos.</p>
      ${outcomeBlock(m, s)}`;
  }

  function voteRank(m, s) {
    const sc = m.scenario;
    const rows = s.order.map((key, idx) => {
      const o = sc.options.find((x) => x.key === key);
      return `<div class="rank-row">
        <span class="rank-num">${idx + 1}</span>
        <span class="rank-label">${esc(o.label)}<small>${esc(o.meaning || "")}</small></span>
        <span class="rank-moves">
          <button type="button" class="icon-btn" data-action="proto-rank-move" data-key="${esc(key)}" data-dir="-1" aria-label="Subir ${esc(o.label)}" ${idx === 0 ? "disabled" : ""}>↑</button>
          <button type="button" class="icon-btn" data-action="proto-rank-move" data-key="${esc(key)}" data-dir="1" aria-label="Descer ${esc(o.label)}" ${idx === s.order.length - 1 ? "disabled" : ""}>↓</button>
        </span>
      </div>`;
    }).join("");
    return `<div class="rank-list">${rows}</div>
      <div class="proto-actions">
        ${s.ownVote ? `<span class="tag tag--green">Voto registrado · reordene para revisar</span>` : `<button class="btn" type="button" data-action="proto-submit-rank">Registrar voto</button>`}
      </div>`;
  }
  function resultRank(m, s) {
    const sc = m.scenario;
    const votes = [...sc.seed, ...(s.ownVote ? [s.ownVote] : [])];
    const k = sc.options.length;
    const totals = Object.fromEntries(sc.options.map((o) => [o.key, 0]));
    const voters = Object.fromEntries(sc.options.map((o) => [o.key, 0]));
    votes.forEach((v) => {
      v.order.forEach((key, idx) => {
        if (key in totals) { totals[key] += Math.max(k - idx, 0); voters[key] += 1; }
      });
    });
    const grand = Object.values(totals).reduce((a, b) => a + b, 0);
    const sorted = sc.options.slice().sort((a, b) => totals[b.key] - totals[a.key]);
    const bars = sorted.map((o, idx) => {
      const pts = totals[o.key];
      const pc = pctOf(pts, grand);
      const mean = voters[o.key] ? pts / voters[o.key] : 0;
      return `<div class="bar-row" style="--c:${o.color || "var(--teal)"}">
        <div class="bar-head"><span class="lbl"><i></i>${idx + 1}º · ${esc(o.label)}</span><span class="val">${pts} <small>pts · ${pc}% · média ${num(mean, 1)} · ${voters[o.key]} votantes</small></span></div>
        <div class="bar-track"><div class="bar-fill" style="--w:${widthFor(pc, pts > 0)}%"></div></div>
      </div>`;
    }).join("");
    return `<div class="result-head"><h4>Resultado</h4><span class="count">${votes.length} voto(s)${s.ownVote ? " · inclui o seu" : ""}</span></div>
      <div class="bars">${bars}</div>
      <p class="result-note">1ª escolha vale ${k} pontos, 2ª vale ${k - 1}… Padrões diferentes de voto podem somar o mesmo total: em decisão importante, leia os votos individuais.</p>
      ${outcomeBlock(m, s)}`;
  }

  function timeScore(avail, slotId) {
    return avail[slotId] === "yes" ? 1 : avail[slotId] === "maybe" ? 0.5 : 0;
  }
  function bestTimeSlot(m, s) {
    const votes = [...m.scenario.seed, ...(s.ownVote ? [s.ownVote] : [])];
    let best = null;
    m.scenario.slots.forEach((slot) => {
      const score = votes.reduce((sum, v) => sum + timeScore(v.avail, slot.id), 0);
      if (!best || score > best.score) best = { slot, score };
    });
    return best ? best.slot : null;
  }
  function voteTime(m, s) {
    const sc = m.scenario;
    const rows = sc.slots.map((slot) => {
      const v = s.avail[slot.id];
      return `<div class="time-row">
        <div class="time-row-top"><span class="lbl">${esc(slot.label)}</span><span class="sub">${esc(slot.sub)}</span></div>
        <div class="seg" role="group" aria-label="Disponibilidade em ${esc(slot.label)}">
          <button type="button" data-action="proto-time-set" data-slot="${esc(slot.id)}" data-v="yes" aria-pressed="${v === "yes"}">Disponível</button>
          <button type="button" data-action="proto-time-set" data-slot="${esc(slot.id)}" data-v="maybe" aria-pressed="${v === "maybe"}">Se preciso</button>
          <button type="button" data-action="proto-time-set" data-slot="${esc(slot.id)}" data-v="no" aria-pressed="${v === "no"}">Indisponível</button>
        </div>
      </div>`;
    }).join("");
    return `<div class="time-list">${rows}</div>
      ${s.error ? `<div class="proto-error">${esc(s.error)}</div>` : ""}
      <div class="proto-actions">
        ${s.ownVote ? `<span class="tag tag--green">Disponibilidade registrada · altere para revisar</span>` : `<button class="btn" type="button" data-action="proto-submit-time">Registrar disponibilidade</button>`}
      </div>`;
  }
  function resultTime(m, s) {
    const sc = m.scenario;
    const votes = [...sc.seed, ...(s.ownVote ? [s.ownVote] : [])];
    const scored = sc.slots.map((slot) => {
      const yes = votes.filter((v) => v.avail[slot.id] === "yes");
      const maybe = votes.filter((v) => v.avail[slot.id] === "maybe");
      const no = votes.filter((v) => v.avail[slot.id] === "no");
      const score = yes.length + maybe.length * 0.5;
      return { slot, yes, maybe, no, score };
    });
    const bestScore = Math.max(...scored.map((x) => x.score));
    const rows = scored.map((x) => {
      const isBest = votes.length > 0 && x.score === bestScore;
      return `<div class="time-result-row ${isBest ? "best" : ""}">
        <div class="th"><span>${esc(x.slot.label)} · ${esc(x.slot.sub)}</span><span>${isBest ? "★ " : ""}${x.yes.length} sim · ${x.maybe.length} talvez · ${x.no.length} não</span></div>
        <div class="names">Disponíveis: ${x.yes.map((v) => esc(v.name)).join(", ") || "—"}${x.maybe.length ? " · Talvez: " + x.maybe.map((v) => esc(v.name)).join(", ") : ""}</div>
      </div>`;
    }).join("");
    return `<div class="result-head"><h4>Disponibilidade</h4><span class="count">${votes.length} resposta(s)${s.ownVote ? " · inclui a sua" : ""}</span></div>
      <div class="time-results">${rows}</div>
      <p class="result-note">O horário com mais disponibilidade aparece marcado. O outcome escolhe o horário e pode criar um Event para confirmar presença.</p>
      ${outcomeBlock(m, s)}`;
  }

  function stvCount(ballots, candidateIds, seats) {
    const valid = ballots.filter((b) => b.length > 0);
    const quota = Math.floor(valid.length / (seats + 1)) + 1;
    const piles = new Map(candidateIds.map((id) => [id, []]));
    const states = valid.map((ranking, i) => {
      const first = ranking[0];
      const st = { ranking, pos: 0 };
      piles.get(first).push({ bi: i, weight: 1 });
      return st;
    });
    const elected = [];
    const eliminated = new Set();
    const rounds = [];
    let guard = 0;

    const isContinuing = (cand) => !elected.includes(cand) && !eliminated.has(cand);
    const nextPref = (ranking, pos) => {
      for (let i = pos + 1; i < ranking.length; i++) if (isContinuing(ranking[i])) return { cand: ranking[i], pos: i };
      return null;
    };
    const countsNow = () => {
      const out = {};
      for (const [cand, pile] of piles) out[cand] = pile.reduce((sum, item) => sum + item.weight, 0);
      return out;
    };

    while (elected.length < seats && guard < 80) {
      guard++;
      const counts = countsNow();
      const over = candidateIds.filter((c) => isContinuing(c) && counts[c] >= quota - 1e-9)
        .sort((a, b) => counts[b] - counts[a]);
      let event;
      if (over.length) {
        const cand = over[0];
        elected.push(cand);
        const total = counts[cand];
        const surplus = total - quota;
        const pile = piles.get(cand);
        if (surplus > 1e-9 && total > 0) {
          const factor = surplus / total;
          for (const item of pile) {
            const st = states[item.bi];
            const nxt = nextPref(st.ranking, st.pos);
            if (nxt) {
              st.pos = nxt.pos;
              piles.get(nxt.cand).push({ bi: item.bi, weight: item.weight * factor });
            }
          }
        }
        piles.set(cand, []);
        event = { type: "elected", cand, total: Math.round(total * 100) / 100, surplus: Math.round(surplus * 100) / 100 };
      } else {
        const remaining = candidateIds.filter(isContinuing);
        if (remaining.length <= seats - elected.length) {
          remaining.forEach((c) => elected.push(c));
          event = { type: "remaining", cands: remaining };
        } else {
          const lowest = remaining.slice().sort((a, b) => counts[a] - counts[b])[0];
          eliminated.add(lowest);
          const pile = piles.get(lowest);
          for (const item of pile) {
            const st = states[item.bi];
            const nxt = nextPref(st.ranking, st.pos);
            if (nxt) {
              st.pos = nxt.pos;
              piles.get(nxt.cand).push({ bi: item.bi, weight: item.weight });
            }
          }
          piles.set(lowest, []);
          event = { type: "eliminated", cand: lowest, total: Math.round(counts[lowest] * 100) / 100 };
        }
      }
      rounds.push({ counts, event });
      if (elected.length >= seats) break;
    }
    return { quota, validBallots: valid.length, seats, rounds, elected };
  }

  function stvResult(m, s) {
    const ids = m.scenario.options.map((o) => o.key);
    const ballots = [...m.scenario.seed.map((b) => b.ranking), ...(s.ownVote ? [s.ownVote.ranking] : [])];
    return stvCount(ballots, ids, m.scenario.seats);
  }

  function voteStv(m, s) {
    const sc = m.scenario;
    const picked = s.ranking.map((key, idx) => {
      const o = sc.options.find((x) => x.key === key);
      return `<li><span class="rn">${idx + 1}</span>${esc(o.label)}<button type="button" data-action="proto-stv-pick" data-key="${esc(key)}">remover</button></li>`;
    }).join("");
    const cands = sc.options.map((o) => `<button type="button" class="stv-cand ${s.ranking.includes(o.key) ? "is-picked" : ""}" data-action="proto-stv-pick" data-key="${esc(o.key)}">${esc(o.label)}</button>`).join("");
    return `<div class="stv-ballot">
        <div class="stv-picked">
          <span>Sua cédula (${s.ranking.length} de ${sc.options.length})</span>
          ${s.ranking.length ? `<ol>${picked}</ol>` : "<div style='margin-top:4px'>Clique nos nomes abaixo para montar sua ordem de preferência.</div>"}
        </div>
        <div class="stv-cands">${cands}</div>
      </div>
      <div class="proto-actions">
        ${s.ownVote ? `<span class="tag tag--green">Voto registrado · altere a ordem para revisar</span>` : `<button class="btn" type="button" data-action="proto-submit-stv" ${s.ranking.length ? "" : "disabled"}>Registrar voto e apurar</button>`}
      </div>`;
  }
  function resultStv(m, s) {
    const sc = m.scenario;
    const res = stvResult(m, s);
    const nameOf = (id) => (sc.options.find((o) => o.key === id) || {}).label || id;
    const short = (id) => nameOf(id);
    const winners = res.elected.map((id) => `<span class="tag tag--green">★ ${esc(nameOf(id))}</span>`).join("");
    const head = ["Rodada", ...sc.options.map((o) => `<th>${esc(short(o.key))}</th>`)].join("");
    const rows = res.rounds.map((r, i) => {
      const cells = sc.options.map((o) => {
        const val = r.counts[o.key];
        if (r.event.type === "elected" && r.event.cand === o.key) return `<td class="win">${num(val, val % 1 ? 1 : 0)} ★</td>`;
        if (r.event.type === "eliminated" && r.event.cand === o.key) return `<td class="out">${num(val, val % 1 ? 1 : 0)} −</td>`;
        if (r.event.type === "remaining" && r.event.cands.includes(o.key)) return `<td class="win">— ★</td>`;
        if (val === undefined) return "<td>—</td>";
        return `<td>${val === 0 ? "—" : num(val, val % 1 ? 1 : 0)}</td>`;
      }).join("");
      let note = "";
      if (r.event.type === "elected") note = `Elegeu ${esc(nameOf(r.event.cand))} (${num(r.event.total)}${r.event.surplus ? `, sobra ${num(r.event.surplus, r.event.surplus % 1 ? 1 : 0)}` : ""})`;
      else if (r.event.type === "eliminated") note = `Eliminou ${esc(nameOf(r.event.cand))}`;
      else note = "Eleitos restantes";
      return `<tr><td>${i + 1}</td>${cells}<td>${note}</td></tr>`;
    }).join("");
    return `<div class="result-head"><h4>Apuração</h4><span class="count">${res.validBallots} cédula(s) · ${sc.seats} vaga(s)</span></div>
      <div class="step-line" style="font-size:11.5px;color:var(--muted);">Cota Droop: <b style="color:var(--ink)">${res.quota}</b> de ${res.validBallots} cédulas válidas${s.ownVote ? "" : " · ainda sem o seu voto"}</div>
      <div class="stv-winners">${winners}</div>
      <div class="stv-rounds"><table class="round-table"><thead><tr>${head}<th>Evento</th></tr></thead><tbody>${rows}</tbody></table></div>
      <p class="result-note">Implementação ilustrativa (Scottish STV, cota Droop). O Loomio também oferece Meek STV e cota Hare.</p>
      ${outcomeBlock(m, s)}`;
  }

  function voteQuestion(m, s) {
    const sc = m.scenario;
    return `<div class="q-form">
        <label class="small muted" for="q-${m.id}" style="font-weight:650;color:var(--ink-2)">Qual pergunta precisa ser respondida antes de avaliar?</label>
        <textarea id="q-${m.id}" class="q-input" data-proto-input="question" placeholder="Escreva uma pergunta de esclarecimento…">${esc(s.draft)}</textarea>
        ${s.error ? `<div class="proto-error">${esc(s.error)}</div>` : ""}
        <button class="btn" type="button" data-action="proto-question-add">Enviar pergunta</button>
        <span class="small muted">Pergunta esclarece; opinião vai para a etapa de reação.</span>
      </div>
      <p class="result-note">Rodada sem placar: o resultado é a lista de perguntas. Quem propõe responde na thread e atualiza o contexto.</p>`;
  }
  function resultQuestion(m, s) {
    const all = [...m.scenario.seed, ...s.extra];
    const list = all.map((q) => `<li class="q-item"><span class="who">${esc(q.name)}</span>${esc(q.text)}</li>`).join("");
    return `<div class="result-head"><h4>Perguntas registradas</h4><span class="count">${all.length}</span></div>
      <ul class="q-list">${list}</ul>
      <p class="result-note">Não há apuração de voto nesta rodada; o produto é o esclarecimento.</p>`;
  }

  function protoInner(m) {
    const s = getProto(m);
    const sc = m.scenario;
    let vote = "", result = "";
    switch (m.kind) {
      case "position": vote = votePosition(m, s); result = resultPosition(m, s); break;
      case "event": vote = votePosition(m, s); result = resultEvent(m, s); break;
      case "choose": vote = voteChoose(m, s); result = resultChoose(m, s); break;
      case "score": vote = voteScore(m, s); result = resultScore(m, s); break;
      case "allocate": vote = voteAllocate(m, s); result = resultAllocate(m, s); break;
      case "rank": vote = voteRank(m, s); result = resultRank(m, s); break;
      case "time": vote = voteTime(m, s); result = resultTime(m, s); break;
      case "stv": vote = voteStv(m, s); result = resultStv(m, s); break;
      case "question": vote = voteQuestion(m, s); result = resultQuestion(m, s); break;
    }
    const resetBtn = m.kind === "question" ? "" : `<button class="btn btn--sm btn--ghost" type="button" data-action="proto-reset">Reiniciar protótipo</button>`;
    return `<div class="proto-shell">
      <div class="proto-chrome">
        <span class="proto-dots" aria-hidden="true"><i></i><i></i><i></i></span>
        <span class="name">${esc(m.name)}</span>
        <span class="pill-sim">protótipo · simulação local</span>
      </div>
      <div class="proto-body">
        <div class="proto-context">${esc(sc.context)}</div>
        <h3 class="proto-title">${esc(sc.title)}</h3>
        <p class="proto-details">${esc(sc.details)}</p>
        <div class="proto-grid">
          <div class="proto-vote">${vote}${resetBtn ? `<div class="proto-actions" style="margin-top:12px">${resetBtn}</div>` : ""}</div>
          <div class="proto-result" id="proto-result">${result}</div>
        </div>
      </div>
    </div>`;
  }
  function refreshProto(m) {
    const root = $("#proto-root");
    if (!root || root.dataset.proto !== m.id) return;
    root.innerHTML = protoInner(m);
  }
  function refreshProtoResult(m) {
    const box = $("#proto-result");
    if (!box) return;
    const s = getProto(m);
    let result = "";
    switch (m.kind) {
      case "position": result = resultPosition(m, s); break;
      case "event": result = resultEvent(m, s); break;
      case "choose": result = resultChoose(m, s); break;
      case "score": result = resultScore(m, s); break;
      case "allocate": result = resultAllocate(m, s); break;
      case "rank": result = resultRank(m, s); break;
      case "time": result = resultTime(m, s); break;
      case "stv": result = resultStv(m, s); break;
      case "question": result = resultQuestion(m, s); break;
    }
    box.innerHTML = result;
  }

  /* ── views ──────────────────────────────────────────────── */
  function shotCard(file, caption) {
    return `<figure class="shot-card" data-shot="${esc(file)}" data-cap="${esc(caption)}" tabindex="0" role="button" aria-label="Ampliar: ${esc(caption)}">
      <img src="${SHOT(file)}" alt="${esc(caption)}" loading="lazy">
      <figcaption><span class="zoom">ampliar ↗</span>${esc(caption)}</figcaption>
    </figure>`;
  }

  function viewHome() {
    const familyCards = Object.values(FAMILIES).map((f) => {
      const list = METHODS.filter((m) => m.family === f.id);
      const chips = list.slice(0, 6).map((m) => `<span>${esc(m.name)}</span>`).join("");
      return `<a class="family-card" style="--accent:${f.color}" href="#/metodos?familia=${f.id}">
        <div class="k">${list.length} mecanismo${list.length === 1 ? "" : "s"}</div>
        <h3>${esc(f.label)}</h3>
        <p>${esc(f.hint)}</p>
        <div class="chips">${chips}${list.length > 6 ? `<span>+${list.length - 6}</span>` : ""}</div>
        <span class="go">Ver todos →</span>
      </a>`;
    }).join("");

    const flow = [
      { id: "organizar", n: "01", t: "Organizar", d: "Grupos, subgrupos, privacidade, papéis, delegados e pesos de voto." },
      { id: "discutir", n: "02", t: "Discutir", d: "Threads com contexto vivo, comentários, tags, checklists e templates." },
      { id: "decidir", n: "03", t: "Decidir", d: "16 mecanismos, templates reutilizáveis e regras: quórum, anonimato, pesos." },
      { id: "registrar", n: "04", t: "Registrar", d: "Outcome acima dos resultados, data de revisão, timeline e exportação." },
      { id: "integrar", n: "05", t: "Integrar", d: "Chat, API, webhooks, e-mail, calendário, app mobile e tradução." },
    ].map((s) => {
      const section = D.platform.find((p) => p.id === s.id);
      const count = section ? section.items.length : 0;
      return `<a class="flow-step" href="#/plataforma?sec=${s.id}">
        <span class="num">${s.n}</span>
        <h4>${s.t}</h4>
        <p>${s.d}</p>
        <div class="count">${count} recursos catalogados</div>
      </a>`;
    }).join("");

    return `<div class="wrap">
      <section class="hero">
        <div>
          <p class="kicker">Mapa de decisão · Loomio → OrgMap</p>
          <h1 class="display">Tudo o que o Loomio faz, com as decisões em primeiro plano.</h1>
          <p class="lede">Inventário da plataforma inteira e protótipos interativos dos ${METHODS.length} mecanismos de decisão do Loomio — para experimentar cada um e decidir, com critério, o que vale virar plugin no OrgMap.</p>
          <div class="hero-actions">
            <a class="btn" href="#/metodos">Explorar os ${METHODS.length} métodos</a>
            <a class="btn btn--ghost" href="#/orgmap">Ver o encaixe no OrgMap</a>
          </div>
          <div class="hero-stats">
            <div class="stat"><strong>${METHODS.length}</strong><span>mecanismos de decisão prototipados</span></div>
            <div class="stat"><strong>${D.processes.length}</strong><span>processos guiados no Loomio</span></div>
            <div class="stat"><strong>${PLATFORM_COUNT}</strong><span>recursos catalogados na plataforma</span></div>
            <div class="stat"><strong>71</strong><span>capturas de tela do produto</span></div>
          </div>
        </div>
        <aside class="hero-card" aria-label="Resumo do inventário">
          <div class="hero-card-top">
            <span class="hero-card-title">O mapa em 30 segundos</span>
            <span class="hero-card-badge" aria-hidden="true">🧭</span>
          </div>
          <ul class="hero-list">
            <li><span class="n">01</span><span class="t">Organizar grupos e papéis</span><span class="c">${D.platform[0].items.length} itens</span></li>
            <li><span class="n">02</span><span class="t">Discutir em threads</span><span class="c">${D.platform[1].items.length} itens</span></li>
            <li><span class="n">03</span><span class="t">Decidir com um método</span><span class="c">${METHODS.length} métodos</span></li>
            <li><span class="n">04</span><span class="t">Registrar o outcome</span><span class="c">${D.platform[3].items.length} itens</span></li>
            <li><span class="n">05</span><span class="t">Integrar e alcançar</span><span class="c">${D.platform[4].items.length} itens</span></li>
          </ul>
          <p class="hero-card-note">Pesquisa pública em 18/12/2026 · docs Loomio 3.19.0 + código-fonte + grupo demo. Nenhum login usado.</p>
        </aside>
      </section>

      <div class="trust-strip" aria-label="Base da pesquisa">
        <span class="tag tag--teal">Docs oficiais 3.19.0</span>
        <span class="tag tag--outline">Código aberto AGPL-3.0</span>
        <span class="tag tag--outline">Grupo demo público</span>
        <span class="tag tag--outline">Protótipos rodando localmente</span>
      </div>

      <section class="section">
        <div class="section-head">
          <div><div class="section-num">Como ler</div><h2 class="h2">A gramática do Loomio em uma linha</h2></div>
        </div>
        <div class="grammar">
          <div class="grammar-card">
            <div class="grammar-formula" aria-label="Método combinado com template e processo">
              <div class="formula-piece"><b>Método</b><span>como a pessoa responde: posição, nota, pontos, ordem, horário, vaga.</span></div>
              <span class="formula-op">×</span>
              <div class="formula-piece"><b>Template</b><span>instruções, opções, significados, duração e regras salvas.</span></div>
              <span class="formula-op">×</span>
              <div class="formula-piece"><b>Processo</b><span>uma ou várias rodadas: discussão → teste → decisão → outcome.</span></div>
            </div>
            <p class="grammar-note">A mesma enquete pode ser avulsa ou viver dentro de uma thread. O outcome fecha o registro e diz o que acontece depois. Em <a href="#/metodos">Métodos</a> cada peça é interativa; em <a href="#/processos">Processos</a> você vê a sequência completa.</p>
          </div>
          <div class="grammar-card">
            <ul class="grammar-list">
              <li><span class="dot">1</span><span><b>Proposal</b> responde a uma afirmação com posições definidas (ex.: Consentir / Objeção).</span></li>
              <li><span class="dot">2</span><span><b>Poll</b> coleta escolhas, notas, pontos, ordens, disponibilidade ou eleição.</span></li>
              <li><span class="dot">3</span><span><b>Template</b> é configuração reutilizável; editar um template não mexe em enquetes já criadas.</span></li>
              <li><span class="dot">4</span><span><b>Outcome</b> é o texto da decisão, publicado acima dos resultados, com data de revisão opcional.</span></li>
            </ul>
          </div>
        </div>
      </section>

      <section class="section">
        <div class="section-head">
          <div><div class="section-num">Catálogo</div><h2 class="h2">Três famílias, ${METHODS.length} mecanismos</h2></div>
          <p class="lede" style="max-width:38ch;">Cada família responde a uma pergunta diferente. Escolha pela pergunta, não pela ferramenta.</p>
        </div>
        <div class="family-grid">${familyCards}</div>
      </section>

      <section class="section">
        <div class="section-head">
          <div><div class="section-num">Por trás dos botões</div><h2 class="h2">A plataforma em cinco camadas</h2></div>
          <p class="lede" style="max-width:40ch;">No Loomio, decidir é só uma etapa. O inventário da plataforma inteira mostra o que sustenta cada decisão.</p>
        </div>
        <div class="flow">${flow}</div>
      </section>

      <section class="section">
        <div class="section-head">
          <div><div class="section-num">Leitura para o OrgMap</div><h2 class="h2">O que vale virar plugin — em resumo</h2></div>
          <a class="btn btn--ghost btn--sm" href="#/orgmap">Ler a matriz completa →</a>
        </div>
        <div class="verdict-preview">
          <div class="verdict-mini do">
            <div class="label">Fazer primeiro</div>
            <h3>Plugin Deliberação</h3>
            <p>Choose, Score, Allocate, Rank + templates leves de consulta + outcome com revisão. Ligado a página, canal ou quadro — e promotor de proposta formal.</p>
          </div>
          <div class="verdict-mini extend">
            <div class="label">Estender módulos existentes</div>
            <h3>Governança e Reuniões</h3>
            <p>STV na eleição que já existe, etapas de proposta, outcome com data de revisão e Time poll/Event no calendário de Reuniões.</p>
          </div>
          <div class="verdict-mini skip">
            <div class="label">Não integrar</div>
            <h3>O resto do Loomio</h3>
            <p>Grupos, subgrupos, membros, threads, e-mail, app mobile, tradução e integrações de chat já têm lugar no OrgMap — ou não são o gargalo.</p>
          </div>
        </div>
      </section>
    </div>`;
  }

  function methodCard(m) {
    const fam = FAMILIES[m.family];
    const extra = /oculto/.test(m.badge) ? " is-extra" : "";
    return `<a class="mcard${extra}" style="--accent:${fam.color}" href="#/metodos/${m.id}">
      <span class="arrow" aria-hidden="true">↗</span>
      <div class="mcard-top">
        <span class="tag" style="background:${fam.color}14;color:${fam.color}">${esc(fam.label)}</span>
        <span class="tag tag--outline badge">${esc(m.badge)}</span>
      </div>
      <h3>${esc(m.name)}</h3>
      <div class="pt">${esc(m.pt)}</div>
      <p class="tagline">${esc(m.tagline)}</p>
      <div class="when-line"><b>Quando</b><span>${esc(m.when[0])}</span></div>
    </a>`;
  }

  function viewMethods(query) {
    const famKey = query.get("familia");
    const active = FAMILIES[famKey] ? famKey : "all";
    const pills = [
      `<a class="pill ${active === "all" ? "is-on" : ""}" href="#/metodos">Todos <span class="mono">${METHODS.length}</span></a>`,
      ...Object.values(FAMILIES).map((f) => {
        const n = METHODS.filter((m) => m.family === f.id).length;
        return `<a class="pill ${active === f.id ? "is-on" : ""}" href="#/metodos?familia=${f.id}">${esc(f.label)} <span class="mono">${n}</span></a>`;
      }),
    ].join("");
    const shown = active === "all" ? METHODS : METHODS.filter((m) => m.family === active);
    let grids = "";
    if (active === "all") {
      grids = Object.values(FAMILIES).map((f) => {
        const list = METHODS.filter((m) => m.family === f.id);
        return `<section class="section" style="margin-top:34px;">
          <div class="section-head" style="margin-bottom:14px;">
            <div>
              <div class="section-num" style="color:${f.color};">${esc(f.label)} · ${list.length}</div>
              <h2 class="h3" style="font-size:1.35rem;margin:0;">${esc(f.hint)}</h2>
            </div>
            <a class="btn btn--link btn--sm" href="#/metodos?familia=${f.id}">Filtrar esta família →</a>
          </div>
          <div class="mgrid">${list.map(methodCard).join("")}</div>
        </section>`;
      }).join("");
    } else {
      grids = `<div class="mgrid">${shown.map(methodCard).join("")}</div>`;
    }

    return `<div class="wrap">
      <header class="page-head">
        <p class="kicker">Catálogo</p>
        <h1 class="display">${METHODS.length} mecanismos, três perguntas diferentes.</h1>
        <p class="lede">Propostas pedem uma posição sobre uma afirmação; enquetes coletam escolhas, notas, pontos ou ordens; tempo e presença resolvem quando e quem vem. Cada página traz um protótipo funcional e prints do Loomio.</p>
      </header>
      <div class="filters-row">
        <div class="pills" aria-label="Filtrar por família">${pills}</div>
        <span class="result-count">Mostrando ${shown.length} de ${METHODS.length} mecanismos</span>
      </div>
      ${grids}
      <p class="caveat" style="margin-top:26px;"><b>“Extra · oculto por padrão”</b> quer dizer que o template existe no código e nos docs do Loomio, mas alguns grupos só o veem depois que um admin o habilita em <em>Poll templates</em>. Os protótipos usam dados fictícios; a mecânica de apuração segue a documentação oficial.</p>
    </div>`;
  }

  function viewMethod(id) {
    const m = METHOD_BY_ID[id];
    if (!m) return viewNotFound();
    const fam = FAMILIES[m.family];
    const idx = METHODS.indexOf(m);
    const prev = METHODS[(idx - 1 + METHODS.length) % METHODS.length];
    const next = METHODS[(idx + 1) % METHODS.length];
    const st = STATUS[m.orgmap.status];
    const vd = VERDICT[m.orgmap.verdict];
    const typeLabel = m.family === "propostas" ? "Template de proposta" : m.family === "enquetes" ? "Método de enquete" : "Método de agenda";

    const shots = m.shots && m.shots.length
      ? `<div class="shots-grid">${m.shots.map((sh) => shotCard(sh.file, sh.caption)).join("")}</div>`
      : `<div class="shots-empty">Sem captura dedicada nos docs oficiais para este template. Os formulários de criação compartilham a mesma tela de proposta; veja <a href="#/metodos/proposal-classic">Proposta clássica</a> para o print genérico.</div>`;

    return `<div class="wrap">
      <a class="backlink" href="#/metodos">← Todos os métodos</a>
      <header class="detail-head">
        <div>
          <div class="detail-tags">
            <span class="tag" style="background:${fam.color}14;color:${fam.color}">${esc(fam.label)}</span>
            <span class="tag tag--outline">${esc(typeLabel)}</span>
            <span class="tag tag--outline">${esc(m.badge)}</span>
          </div>
          <h1 class="display">${esc(m.name)}</h1>
          <p class="detail-pt">${esc(m.pt)}</p>
          <p class="lede">${esc(m.lede)}</p>
        </div>
        <aside class="factbox">
          <h4>Pergunta que responde</h4>
          <p class="q">“${esc(m.question)}”</p>
          <dl>
            <dt>Família</dt><dd>${esc(fam.label)}</dd>
            <dt>Tipo</dt><dd>${esc(typeLabel)}</dd>
            <dt>No OrgMap</dt><dd>${esc(st.label)}</dd>
            <dt>Veredito</dt><dd>${esc(vd.label)}</dd>
          </dl>
        </aside>
      </header>

      <div class="proto-zone">
        <div class="proto-label"><span class="k">Protótipo interativo</span><span class="hint">clique, vote, publique o outcome — tudo roda local, com dados fictícios</span></div>
        <div id="proto-root" data-proto="${esc(m.id)}">${protoInner(m)}</div>
      </div>

      <div class="info-grid">
        <article class="info-card">
          <h3>Quando usar</h3>
          <ul>${m.when.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
        </article>
        <article class="info-card">
          <h3>Como funciona</h3>
          <ul>${m.mechanics.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
        </article>
        <article class="info-card">
          <h3>Como ler o resultado</h3>
          <ul>${m.result.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
        </article>
        <article class="info-card">
          <h3>Ajustes e regras</h3>
          <div class="chips" style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px;">${m.settings.map((x) => `<span class="tag tag--outline">${esc(x)}</span>`).join("")}</div>
          <p class="small muted">No Loomio, estes ajustes vivem no template e podem ser sobrescritos em cada enquete. Quórum, anonimato, pesos e requisitos de apoio combinam entre si com algumas exceções (anônimo não combina com pesos).</p>
        </article>
      </div>

      <div class="fit-card ${st.cls}">
        <span class="fit-badge ${st.cls}">${esc(st.label)}</span>
        <div>
          <h3>Encaixe no OrgMap</h3>
          <p>${esc(m.orgmap.note)}</p>
          <span class="fit-verdict"><span class="tag tag--${vd.cls === "integrar" ? "green" : vd.cls === "estender" ? "ochre" : "muted"}">${esc(vd.label)}</span></span>
        </div>
      </div>

      <section class="section" style="margin-top:34px;">
        <div class="section-head" style="margin-bottom:10px;">
          <div><div class="section-num">Prints do Loomio</div><h2 class="h2" style="font-size:1.5rem;">Como é na tela</h2></div>
          <span class="small muted">clique para ampliar</span>
        </div>
        ${shots}
      </section>

      <nav class="prevnext" aria-label="Outros métodos">
        <a href="#/metodos/${prev.id}"><span class="dir">← Anterior</span><span class="nm">${esc(prev.name)}</span></a>
        <a class="next" href="#/metodos/${next.id}"><span class="dir">Próximo →</span><span class="nm">${esc(next.name)}</span></a>
      </nav>
    </div>`;
  }

  function viewProcesses(query) {
    const wanted = query.get("p");
    const proc = D.processes.find((p) => p.id === wanted) || D.processes[0];
    const tabs = D.processes.map((p) => `<a class="pill ${p.id === proc.id ? "is-on" : ""}" href="#/processos?p=${p.id}">${esc(p.label)}</a>`).join("");
    const steps = proc.steps.map((step, i) => `<li class="step">
      <span class="step-num">${i + 1}</span>
      <div class="step-body">
        <h3>${esc(step.title)}</h3>
        <p>${esc(step.body)}</p>
        <a class="tool-link" href="${esc(step.link)}">${esc(step.tool)} ↗</a>
      </div>
    </li>`).join("");

    const rows = [
      ...D.processes.map((p) => `<tr><td>${esc(p.label)}</td><td>${esc(p.who)}</td><td>${esc(p.question)}</td><td>${esc(p.when)}</td></tr>`),
      `<tr><td>Uma pessoa decide</td><td>A pessoa designada</td><td>Tenho contexto e autoridade para decidir?</td><td>Emergências, chamadas especialistas, decisões reversíveis de baixo impacto. Não é um fluxo do Loomio.</td></tr>`,
    ].join("");

    return `<div class="wrap">
      <header class="page-head">
        <p class="kicker">Processos</p>
        <h1 class="display">Cinco jeitos de chegar a uma decisão.</h1>
        <p class="lede">Os guias do Loomio tratam o ato de decidir como uma caixa de ferramentas: cada tipo de decisão pede um método. Aqui estão os cinco processos completos, com o papel de cada template no caminho.</p>
      </header>

      <div class="seg-tabs" role="navigation" aria-label="Escolher processo">${tabs}</div>

      <div class="process-layout">
        <aside class="process-aside">
          <div class="process-card">
            <p class="kicker" style="margin-bottom:10px;">Processo em foco</p>
            <h2 class="q">${esc(proc.name)}</h2>
            <dl>
              <div><dt>Pergunta central</dt><dd>${esc(proc.question)}</dd></div>
              <div><dt>Quem decide</dt><dd>${esc(proc.who)}</dd></div>
              <div><dt>Quando usar</dt><dd>${esc(proc.when)}</dd></div>
              <div><dt>Quantos passos</dt><dd>${proc.steps.length} etapas · ${esc(proc.steps[0].tool)} → outcome</dd></div>
            </dl>
            <div class="warn-note"><span class="ic">⚠</span><span>${esc(proc.warning)}</span></div>
          </div>
        </aside>
        <div>
          <ol class="steps">${steps}</ol>
          <div class="process-example"><b>Dica de facilitação:</b> nomeie o método no topo da thread (“estamos usando o processo de consentimento para esta decisão”). Combine 3 a 5 tipos de decisão recorrentes e um método para cada — isso vale mais que um manual de governança longo.</div>
        </div>
      </div>

      <section class="section">
        <div class="section-head" style="margin-bottom:10px;">
          <div><div class="section-num">Comparador</div><h2 class="h2" style="font-size:1.5rem;">Qual processo para qual decisão</h2></div>
        </div>
        <div class="process-table-wrap">
          <table class="process-table">
            <thead><tr><th>Processo</th><th>Quem decide</th><th>Pergunta central</th><th>Quando usar</th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
        <p class="process-note">Os guias recomendam não ter um método único para tudo: trate a decisão como ferramenta e combine o processo com a urgência, o impacto e quem é afetado.</p>
      </section>
    </div>`;
  }

  function viewPlatform(query) {
    const sec = query.get("sec");
    const live = `<div class="live-shots">
      <figure class="live-shot" data-shot="live_demo_grupo.png" data-cap="Grupo demo Warp & Weft Co-op — página inicial, capturada em 18/12/2026." tabindex="0" role="button" aria-label="Ampliar captura do grupo demo">
        <img src="shots/live_demo_grupo.png" alt="Página inicial do grupo demo Warp & Weft Co-op no Loomio" loading="lazy">
        <figcaption class="live-caption">Grupo demo · página inicial</figcaption>
      </figure>
      <figure class="live-shot" data-shot="live_lista_consultas.png" data-cap="Lista de consultas do grupo demo: 7 abertas, filtros por status e tipo." tabindex="0" role="button" aria-label="Ampliar captura da lista de consultas">
        <img src="shots/live_lista_consultas.png" alt="Lista de consultas do grupo demo do Loomio" loading="lazy">
        <figcaption class="live-caption">Lista de consultas</figcaption>
      </figure>
      <figure class="live-shot" data-shot="live_thread_consentimento.png" data-cap="Thread de decisão por consentimento no grupo demo, com contexto, comentários e proposta." tabindex="0" role="button" aria-label="Ampliar captura da thread de consentimento">
        <img src="shots/live_thread_consentimento.png" alt="Thread de consentimento do grupo demo" loading="lazy">
        <figcaption class="live-caption">Thread de consentimento</figcaption>
      </figure>
    </div>`;

    const nav = D.platform.map((s) => `<a href="#/plataforma?sec=${s.id}"><b>${s.kicker}</b>${esc(s.title)}</a>`).join("");

    const sections = D.platform.map((section) => {
      const items = section.items.map((item) => {
        if (item.shot) {
          return `<article class="feat has-shot">
            <div class="feat-shot" data-shot="${esc(item.shot)}" data-cap="${esc(item.caption || item.name)}" tabindex="0" role="button" aria-label="Ampliar: ${esc(item.caption || item.name)}">
              <img src="${SHOT(item.shot)}" alt="${esc(item.caption || item.name)}" loading="lazy">
            </div>
            <div class="feat-body"><h4>${esc(item.name)} <span class="zoom-hint">↗</span></h4><p>${esc(item.desc)}</p></div>
          </article>`;
        }
        return `<article class="feat"><h4>${esc(item.name)}</h4><p>${esc(item.desc)}</p></article>`;
      }).join("");

      const feature = section.shot ? `<div class="ps-feature">
        ${shotCard(section.shot, section.shotCaption || section.title)}
        <div>
          <p class="ps-intro">${esc(section.intro)}</p>
          <div class="ps-orgmap"><b>No OrgMap</b><span>${esc(section.orgmap)}</span></div>
        </div>
      </div>` : `<p class="ps-intro">${esc(section.intro)}</p>
      <div class="ps-orgmap" style="margin-bottom:18px;"><b>No OrgMap</b><span>${esc(section.orgmap)}</span></div>`;

      return `<section class="platform-section" id="sec-${section.id}">
        <div class="ps-head">
          <span class="num">${section.kicker}</span>
          <h2>${esc(section.title)}<span class="sub">${esc(section.subtitle)}</span></h2>
          <span class="tag tag--outline count-tag">${section.items.length} recursos</span>
        </div>
        ${feature}
        <div class="feat-grid">${items}</div>
      </section>`;
    }).join("");

    return `<div class="wrap">
      <header class="page-head" style="max-width:820px;margin-bottom:22px;">
        <p class="kicker">Plataforma inteira</p>
        <h1 class="display">O inventário completo do Loomio.</h1>
        <p class="lede">${esc(D.meta.scope)}</p>
      </header>
      <div class="platform-hero">
        <div>
          <p class="ps-intro" style="font-size:15px;color:var(--ink-2);">O Loomio não é só uma caixa de votação: é um lugar de discussão com trilha de decisão. A plataforma se posiciona explicitamente contra virar chat ou editor de documentos — chat é para o rápido, documento para o vivo, Loomio para o que precisa de participação e memória.</p>
          <div class="trust-strip" style="margin:14px 0 0;">
            <span class="tag tag--teal">${PLATFORM_COUNT} recursos</span>
            <span class="tag tag--outline">5 camadas</span>
            <span class="tag tag--outline">Versão 3.19.0</span>
          </div>
          <p class="result-note" style="margin-top:14px;">As capturas à direita são do grupo público de demonstração do Loomio; as demais vêm dos docs oficiais. Todas abrem em tamanho maior.</p>
        </div>
        ${live}
      </div>

      <nav class="platform-nav" aria-label="Seções da plataforma">${nav}</nav>

      ${sections}

      <p class="caveat"><b>Limite do catálogo:</b> a lista cobre os recursos visíveis na documentação pública e no código-fonte em 18/12/2026. Não testamos login, cobrança, planos pagos nem gestão de instância. Alguns detalhes (ex.: limites de plano, permissões enterprise) ficam fora deste inventário.</p>
    </div>`;
  }

  function fitRow(row) {
    const v = VERDICT[row.verdict];
    const levelClass = row.fit === "Alta" ? "hi" : row.fit === "Média" ? "mid" : "lo";
    return `<tr data-verdict="${row.verdict}">
      <td class="cap">${esc(row.cap)}</td>
      <td class="today">${esc(row.today)}</td>
      <td class="fit-level"><span class="${levelClass}">${esc(row.fit)}</span></td>
      <td><span class="vchip ${v.cls}">${esc(v.label)}</span></td>
      <td class="dest">${esc(row.dest)}</td>
    </tr>`;
  }

  function viewOrgmap() {
    const todayCards = [
      {
        k: "Governança", h: "Propostas e rodadas com consentimento",
        items: [
          "Propostas GOVERNANCE / DOCUMENT / ELECTION com revisões imutáveis e rodadas.",
          "Métodos MANUAL_FACILITATED, CONSENT_ROUND e CONSENT_WINDOW; quórum, abstenção e revote.",
          "Objeções com revisão humana; decisão separada da aplicação; acordos e documentos versionados.",
          "Eleições com indicações, consentimento e mandato via applyElection.",
        ],
      },
      {
        k: "Reuniões", h: "Pauta, ata e decisão integrativa O2",
        items: [
          "Agendamento, pauta, condução e ata publicada em versão.",
          "Processo O2: apresentar → reagir → ajustar → objetar → integrar.",
          "Consentimento registrado pelo escriba presente, com versão da ocorrência e revisão da proposta.",
        ],
      },
      {
        k: "Quadros", h: "Rodadas de escolha em cartões",
        items: [
          "Rodada por quadro ou área: até 12 escolhas por pessoa, uma aberta por vez, prazo opcional de até 2h.",
          "Totais só aparecem após o encerramento; escolhas guardadas por membro.",
          "Votação livre com polegar e registro de resultados na Base.",
        ],
      },
      {
        k: "Canais & Base", h: "Conversa e documento rico",
        items: [
          "Canais (Fluxer) para conversas, fóruns e mensagens diretas.",
          "Base com documento rico em blocos, coleções e referências.",
          "Ponte Canais → discussão → agente → Base já existe; é o lugar natural para ancorar consultas.",
        ],
      },
    ].map((c) => `<article class="today-card">
      <div class="k">${esc(c.k)}</div>
      <h3>${esc(c.h)}</h3>
      <ul>${c.items.map((i) => `<li>${esc(i)}</li>`).join("")}</ul>
    </article>`).join("");

    const pluginCards = D.plugins.map((p) => `<article class="plugin-card ${p.tone === "primary" ? "primary" : p.tone === "secondary" ? "secondary" : "tertiary"}">
      <div class="flag">${esc(p.flag)}</div>
      <h3>${esc(p.title)}</h3>
      <p class="sub">${esc(p.subtitle)}</p>
      <ul>${p.scope.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
      <div class="plugin-meta">
        <div><b>Reutiliza</b>${esc(p.reuses)}</div>
        <div><b>Custo</b>${esc(p.cost)}</div>
        <div><b>Risco</b>${esc(p.risk)}</div>
        <div><b>Não resolve</b>${esc(p.notSolves)}</div>
      </div>
    </article>`).join("");

    const skipItems = [
      "Grupos, subgrupos, membros e papéis",
      "Threads, comentários, menções e DMs",
      "E-mail digest e responder por e-mail",
      "App mobile e tradução inline",
      "Integrações de chat (Slack, Teams, Discord, Matrix, Mattermost)",
      "Export/import de grupo e relatório de participação",
    ];

    const filters = [
      { key: "todos", label: "Tudo" },
      { key: "integrar", label: "Vale plugin" },
      { key: "estender", label: "Estender" },
      { key: "pular", label: "Não integrar" },
    ].map((f) => `<button class="pill ${fitFilter === f.key ? "is-on" : ""}" type="button" data-action="fit-filter" data-verdict="${f.key}">${esc(f.label)}</button>`).join("");

    return `<div class="wrap">
      <header class="page-head" style="max-width:860px;">
        <p class="kicker">Encaixe no OrgMap</p>
        <h1 class="display">O que vale virar plugin — e o que não vale.</h1>
        <p class="lede">O OrgMap já tem o processo formal de governança (consentimento, objeções, O2) e a conversa (Canais, Base). O que falta é uma camada leve de deliberação — e alguns métodos que só precisam ser acrescentados ao que já existe.</p>
      </header>

      <div class="today-grid">${todayCards}</div>

      <section class="section" style="margin-top:12px;">
        <div class="section-head" style="margin-bottom:12px;">
          <div><div class="section-num">Matriz de encaixe</div><h2 class="h2" style="font-size:1.55rem;">Capacidade por capacidade</h2></div>
          <span class="result-count" id="fit-count"></span>
        </div>
        <div class="fit-controls">
          <div class="pills" role="group" aria-label="Filtrar matriz">${filters}</div>
          <span class="small muted">Filtre pelo veredito e leia o destino.</span>
        </div>
        <div class="fit-table-wrap">
          <div class="fit-table-scroll">
            <table class="fit-table" id="fit-table">
              <thead><tr><th>Capacidade no Loomio</th><th>Como está no OrgMap</th><th>Encaixe</th><th>Veredito</th><th>Destino</th></tr></thead>
              <tbody>${D.fit.map(fitRow).join("")}</tbody>
            </table>
          </div>
        </div>
      </section>

      <section class="section">
        <div class="section-head">
          <div><div class="section-num">Recomendação</div><h2 class="h2">Três recortes — um plugin e duas extensões</h2></div>
          <p class="lede" style="max-width:40ch;">A proposta é começar pelo plugin de deliberação e tratar o resto como evolução dos módulos que já existem.</p>
        </div>
        <div class="plugin-grid">${pluginCards}</div>
        <div class="skip-list">
          <span class="lbl">Não integrar como plugin</span>
          <ul>${skipItems.map((s) => `<li><span class="tag tag--muted">${esc(s)}</span></li>`).join("")}</ul>
        </div>
      </section>

      <section class="section">
        <div class="section-head" style="margin-bottom:12px;">
          <div><div class="section-num">Como seguir</div><h2 class="h2" style="font-size:1.55rem;">Daqui para uma decisão de arquitetura</h2></div>
        </div>
        <div class="howto">
          <div class="howto-step"><div class="n">0 · VALIDAR</div><h4>Três perguntas antes de código</h4><p>Quais decisões do dia a dia estão fora da governança formal? Quem sentiria falta de Score/Allocate/Rank? O plugin ativa por organização ou é capability de todas?</p></div>
          <div class="howto-step"><div class="n">1 · PROTÓTIPO</div><h4>Uma enquete real em contexto real</h4><p>Rodar Score ou Allocate numa decisão pequena e observável; medir se o outcome é usado e se alguém promove para proposta formal.</p></div>
          <div class="howto-step"><div class="n">2 · PORTAS E MODELO</div><h4>Encaixe sem duplicar regra</h4><p>Definir o contrato entre deliberação e governança (promover proposta), com RLS, permissões e documento rico; nada de novo grupo/membro.</p></div>
          <div class="howto-step"><div class="n">3 · FATIAR</div><h4>Entregas verificáveis</h4><p>Fatia 1: Choose/Score/Allocate/Rank. Fatia 2: templates leves + outcome/revisão. Extensões: STV, etapas de proposta e Time poll/Event em paralelo ou depois.</p></div>
        </div>
      </section>

      <p class="caveat"><b>Escopo e limites desta leitura.</b> O diagnóstico do OrgMap vem da leitura dos docs e do código em 18/12/2026 (governança, reuniões, quadros, canais). Não é uma especificação, não foi validado com uso real nem com aceite de produto. O encaixe é uma hipótese de trabalho: a Fase 0 é justamente validar demanda, portas e recorte antes de qualquer implementação.</p>
    </div>`;
  }

  function viewSources() {
    const block = (title, items) => `<article class="source-card"><h3>${esc(title)}</h3><ul>${items.map((it) => {
      const external = it.url && it.url.startsWith("http");
      return `<li>${external ? `<a href="${esc(it.url)}" target="_blank" rel="noopener">${esc(it.label)}</a>` : `<span class="srcstatic">${esc(it.label)}</span>`}</li>`;
    }).join("")}</ul></article>`;

    return `<div class="wrap">
      <header class="page-head" style="max-width:800px;">
        <p class="kicker">Fontes e limites</p>
        <h1 class="display">De onde veio cada afirmação.</h1>
        <p class="lede">Pesquisa pública feita em ${esc(D.meta.updated)}, sem login nem teste interno do Loomio. Capturas de tela são dos docs oficiais e do grupo público de demonstração; os protótipos usam dados fictícios.</p>
      </header>

      <div class="source-grid">
        ${block("Documentação oficial do Loomio", D.sources.loomioDocs)}
        ${block("Guias de processos de decisão", D.sources.loomioGuides)}
        ${block("Código-fonte (GitHub)", D.sources.loomioSource)}
        ${block("Grupo de demonstração", D.sources.loomioDemo)}
        ${block("Referências internas do OrgMap", D.sources.orgmap)}
        <article class="source-card">
          <h3>O que não foi verificado</h3>
          <ul>
            <li><span class="srcstatic">Login, votação real e permissões em conta Loomio</span></li>
            <li><span class="srcstatic">Planos pagos, limites de instância e SSO enterprise</span></li>
            <li><span class="srcstatic">Instalação auto-hospedada do Loomio</span></li>
            <li><span class="srcstatic">Aceite de produto ou uso real do OrgMap com os métodos propostos</span></li>
            <li><span class="srcstatic">Fidelidade pixel a pixel entre protótipo e Loomio</span></li>
          </ul>
        </article>
      </div>

      <div class="method-note">
        <b>Nota sobre os protótipos.</b> ${esc(D.sources.note)}
      </div>
      <div class="method-note">
        <b>Como a SPA foi feita.</b> HTML + CSS + JavaScript sem dependências externas, exceto a fonte Manrope e os arquivos de imagem locais. Toda a lógica de votação roda no navegador: os votos que aparecem nos protótipos são fictícios e existem só para demonstrar a mecânica de cada método. A contagem STV é uma implementação ilustrativa do Scottish STV com cota Droop — não substitui a apuração oficial do Loomio, que também oferece Meek STV e cota Hare.
      </div>
    </div>`;
  }

  function viewNotFound() {
    return `<div class="wrap"><div class="card" style="padding:32px;max-width:620px;">
      <p class="kicker kicker--rust">Página não encontrada</p>
      <h1 class="h2">Esse caminho não existe neste inventário.</h1>
      <p class="lede">Talvez o método tenha outro nome. Volte ao catálogo ou comece pela visão geral.</p>
      <div class="hero-actions"><a class="btn" href="#/metodos">Ir para Métodos</a><a class="btn btn--ghost" href="#/">Visão geral</a></div>
    </div></div>`;
  }

  /* ── roteador ───────────────────────────────────────────── */
  function parseRoute() {
    const raw = (location.hash || "").replace(/^#/, "") || "/";
    const [pathPart, queryPart] = raw.split("?");
    let path = pathPart || "/";
    if (!path.startsWith("/")) path = "/" + path;
    path = path.replace(/\/+$/, "") || "/";
    return { path, query: new URLSearchParams(queryPart || "") };
  }

  function setCrumbs(items) {
    $("#crumbs").innerHTML = items
      .map((item, i) => {
        const sep = i ? `<span class="sep">/</span>` : "";
        return `${sep}${item.href ? `<a href="${item.href}">${esc(item.label)}</a>` : `<span>${esc(item.label)}</span>`}`;
      })
      .join("");
  }

  function updateNav(key) {
    $$(".rail-nav a").forEach((a) => a.classList.toggle("is-active", a.dataset.nav === key));
  }

  function closeNav() {
    document.body.classList.remove("nav-open");
    const btn = $(".menu-btn");
    if (btn) btn.setAttribute("aria-expanded", "false");
  }

  function scrollToSection(id) {
    const el = document.getElementById("sec-" + id);
    if (el) el.scrollIntoView({ behavior: REDUCED ? "auto" : "smooth", block: "start" });
  }

  function render() {
    const route = parseRoute();
    const main = $("#main");
    let html = "", crumb = [], navKey = "home", title = D.meta.title;
    const parts = route.path.split("/").filter(Boolean);

    if (route.path === "/") {
      html = viewHome();
      crumb = [{ label: "Visão geral" }];
      navKey = "home";
      title = "Loomio · Inventário de decisão para o OrgMap";
    } else if (route.path === "/metodos") {
      html = viewMethods(route.query);
      crumb = [{ label: "Visão geral", href: "#/" }, { label: "Métodos" }];
      navKey = "metodos";
      title = "Métodos · Loomio para o OrgMap";
    } else if (parts[0] === "metodos" && parts[1]) {
      const m = METHOD_BY_ID[parts[1]];
      html = viewMethod(parts[1]);
      crumb = [{ label: "Métodos", href: "#/metodos" }, { label: m ? m.name : "Não encontrado" }];
      navKey = "metodos";
      title = (m ? m.name : "Método") + " · Inventário Loomio";
    } else if (route.path === "/processos") {
      html = viewProcesses(route.query);
      crumb = [{ label: "Visão geral", href: "#/" }, { label: "Processos" }];
      navKey = "processos";
      title = "Processos · Loomio para o OrgMap";
    } else if (route.path === "/plataforma") {
      html = viewPlatform(route.query);
      crumb = [{ label: "Visão geral", href: "#/" }, { label: "Plataforma" }];
      navKey = "plataforma";
      title = "Plataforma · Inventário Loomio";
    } else if (route.path === "/orgmap") {
      html = viewOrgmap();
      crumb = [{ label: "Visão geral", href: "#/" }, { label: "Encaixe no OrgMap" }];
      navKey = "orgmap";
      title = "Encaixe no OrgMap · Inventário Loomio";
    } else if (route.path === "/fontes") {
      html = viewSources();
      crumb = [{ label: "Fontes e limites" }];
      navKey = "fontes";
      title = "Fontes · Inventário Loomio";
    } else {
      html = viewNotFound();
      crumb = [{ label: "Não encontrado" }];
      navKey = "";
      title = "Não encontrado · Inventário Loomio";
    }

    main.innerHTML = html;
    main.classList.remove("view-enter");
    void main.offsetWidth;
    main.classList.add("view-enter");

    setCrumbs(crumb);
    updateNav(navKey);
    document.title = title;
    closeNav();

    const pathChanged = route.path !== lastPath;
    if (pathChanged) {
      window.scrollTo(0, 0);
      lastPath = route.path;
    }
    if (route.path === "/orgmap") applyFitFilter();
    if (route.path === "/plataforma" && route.query.get("sec")) {
      const sec = route.query.get("sec");
      window.requestAnimationFrame(() => scrollToSection(sec));
    }
  }

  /* ── matriz OrgMap: filtro ──────────────────────────────── */
  function applyFitFilter() {
    const rows = $$("#fit-table tbody tr");
    if (!rows.length) return;
    let visible = 0;
    rows.forEach((tr) => {
      const show = fitFilter === "todos" || tr.dataset.verdict === fitFilter;
      tr.classList.toggle("is-hidden", !show);
      if (show) visible++;
    });
    $$("[data-action='fit-filter']").forEach((b) => b.classList.toggle("is-on", b.dataset.verdict === fitFilter));
    const count = $("#fit-count");
    if (count) count.textContent = `${visible} de ${rows.length} capacidades`;
  }

  /* ── lightbox ───────────────────────────────────────────── */
  function collectShots() {
    return $$("[data-shot]").map((el) => ({
      src: SHOT(el.dataset.shot),
      caption: el.dataset.cap || el.getAttribute("aria-label") || "",
    }));
  }
  function openLightbox(el) {
    const all = $$("[data-shot]");
    const items = all.map((node) => ({ src: SHOT(node.dataset.shot), caption: node.dataset.cap || "" }));
    const index = Math.max(0, all.indexOf(el));
    lb.items = items;
    lb.index = index;
    lb.lastFocus = document.activeElement;
    const box = $("#lightbox");
    box.hidden = false;
    document.body.style.overflow = "hidden";
    paintLightbox();
    $(".lb-close").focus();
  }
  function paintLightbox() {
    const item = lb.items[lb.index];
    if (!item) return;
    const img = $("#lb-img");
    img.src = item.src;
    img.alt = item.caption;
    $("#lb-caption").textContent = item.caption;
    $(".lb-prev").disabled = lb.index <= 0;
    $(".lb-next").disabled = lb.index >= lb.items.length - 1;
  }
  function closeLightbox() {
    const box = $("#lightbox");
    box.hidden = true;
    document.body.style.overflow = "";
    $("#lb-img").src = "";
    if (lb.lastFocus && typeof lb.lastFocus.focus === "function") lb.lastFocus.focus();
  }
  function moveLightbox(delta) {
    const next = lb.index + delta;
    if (next < 0 || next >= lb.items.length) return;
    lb.index = next;
    paintLightbox();
  }

  /* ── eventos: cliques ───────────────────────────────────── */
  function protoFromTarget(target) {
    const root = target.closest("[data-proto]");
    if (!root) return null;
    return { root, m: METHOD_BY_ID[root.dataset.proto] };
  }

  function handleProtoAction(action, target) {
    const found = protoFromTarget(target);
    if (!found) return false;
    const { m } = found;
    const s = getProto(m);
    const sc = m.scenario;
    const key = target.dataset.key;

    switch (action) {
      case "proto-pick":
        if (s.ownVote) return true;
        s.choice = key; s.error = "";
        refreshProto(m);
        return true;
      case "proto-submit-position": {
        if (!s.choice) return true;
        const opt = sc.options.find((o) => o.key === s.choice);
        const reason = (s.reason || "").trim();
        if (opt && opt.requireReason && !reason) {
          s.error = "Este tipo de voto exige um motivo. Escreva o porquê para registrar.";
          refreshProto(m);
          return true;
        }
        s.ownVote = { name: "Você", choice: s.choice, reason };
        s.error = ""; s.published = false;
        refreshProto(m);
        return true;
      }
      case "proto-revote":
        s.ownVote = null; s.published = false; s.error = "";
        refreshProto(m);
        return true;
      case "proto-choose-toggle": {
        if (s.ownVote) {
          // continua editável: espelha a alteração no voto registrado
        }
        const i = s.selected.indexOf(key);
        if (i >= 0) s.selected.splice(i, 1);
        else if (s.selected.length >= sc.max) {
          s.error = `Você atingiu o limite de ${sc.max} escolhas. Desmarque uma para escolher outra.`;
          refreshProto(m);
          return true;
        } else s.selected.push(key);
        s.error = "";
        if (s.ownVote) s.ownVote = { name: "Você", choices: [...s.selected] };
        refreshProto(m);
        return true;
      }
      case "proto-submit-choose": {
        if (s.selected.length < sc.min) { s.error = `Escolha ao menos ${sc.min} opção(ões).`; refreshProto(m); return true; }
        s.ownVote = { name: "Você", choices: [...s.selected] };
        s.error = ""; s.published = false;
        refreshProto(m);
        return true;
      }
      case "proto-submit-score":
        s.ownVote = { name: "Você", scores: { ...s.scores } };
        s.published = false;
        refreshProto(m);
        return true;
      case "proto-alloc": {
        const delta = Number(target.dataset.delta);
        const used = Object.values(s.points).reduce((a, b) => a + b, 0);
        const current = s.points[key] || 0;
        if (delta > 0 && used >= sc.budget) return true;
        if (delta < 0 && current <= 0) return true;
        s.points[key] = current + delta;
        if (s.ownVote) s.ownVote = { name: "Você", points: { ...s.points } };
        s.error = "";
        refreshProto(m);
        return true;
      }
      case "proto-submit-allocate": {
        const used = Object.values(s.points).reduce((a, b) => a + b, 0);
        if (used === 0) { s.error = "Distribua ao menos um ponto antes de registrar."; refreshProto(m); return true; }
        s.ownVote = { name: "Você", points: { ...s.points } };
        s.error = ""; s.published = false;
        refreshProto(m);
        return true;
      }
      case "proto-rank-move": {
        const dir = Number(target.dataset.dir);
        const idx = s.order.indexOf(key);
        const swap = idx + dir;
        if (swap < 0 || swap >= s.order.length) return true;
        [s.order[idx], s.order[swap]] = [s.order[swap], s.order[idx]];
        if (s.ownVote) s.ownVote = { name: "Você", order: [...s.order] };
        refreshProto(m);
        return true;
      }
      case "proto-submit-rank":
        s.ownVote = { name: "Você", order: [...s.order] };
        s.published = false;
        refreshProto(m);
        return true;
      case "proto-time-set": {
        const slot = target.dataset.slot;
        s.avail[slot] = target.dataset.v;
        s.error = "";
        if (s.ownVote) s.ownVote = { name: "Você", avail: { ...s.avail } };
        refreshProto(m);
        return true;
      }
      case "proto-submit-time": {
        if (!sc.slots.some((x) => s.avail[x.id])) {
          s.error = "Marque a disponibilidade de ao menos um horário.";
          refreshProto(m);
          return true;
        }
        s.ownVote = { name: "Você", avail: { ...s.avail } };
        s.error = ""; s.published = false;
        refreshProto(m);
        return true;
      }
      case "proto-stv-pick": {
        const at = s.ranking.indexOf(key);
        if (at >= 0) s.ranking.splice(at, 1);
        else s.ranking.push(key);
        if (s.ownVote && s.ranking.length) s.ownVote = { name: "Você", ranking: [...s.ranking] };
        if (!s.ranking.length) s.ownVote = null;
        s.error = "";
        refreshProto(m);
        return true;
      }
      case "proto-submit-stv": {
        if (!s.ranking.length) { s.error = "Ranqueie ao menos um candidato."; refreshProto(m); return true; }
        s.ownVote = { name: "Você", ranking: [...s.ranking] };
        s.error = ""; s.published = false;
        refreshProto(m);
        return true;
      }
      case "proto-question-add": {
        const text = (s.draft || "").trim();
        if (!text) { s.error = "Escreva a pergunta antes de enviar."; refreshProto(m); return true; }
        s.extra.push({ name: "Você", text });
        s.draft = ""; s.error = "";
        refreshProto(m);
        return true;
      }
      case "proto-publish":
        s.published = true;
        refreshProto(m);
        return true;
      case "proto-reset":
        protoStates.set(m.id, initProto(m));
        refreshProto(m);
        return true;
      default:
        return false;
    }
  }

  function onDocumentClick(event) {
    const shotEl = event.target.closest("[data-shot]");
    if (shotEl) {
      openLightbox(shotEl);
      return;
    }
    const el = event.target.closest("[data-action]");
    if (!el) return;
    const action = el.dataset.action;

    if (action === "toggle-nav") {
      const open = document.body.classList.toggle("nav-open");
      el.setAttribute("aria-expanded", String(open));
      return;
    }
    if (action === "close-nav") { closeNav(); return; }
    if (action === "lightbox-close") { closeLightbox(); return; }
    if (action === "lightbox-prev") { moveLightbox(-1); return; }
    if (action === "lightbox-next") { moveLightbox(1); return; }
    if (action === "fit-filter") {
      fitFilter = el.dataset.verdict || "todos";
      applyFitFilter();
      return;
    }
    if (action.startsWith("proto-")) {
      handleProtoAction(action, el);
    }
  }

  function onDocumentInput(event) {
    const el = event.target.closest("[data-proto-input]");
    if (!el) return;
    const found = protoFromTarget(el);
    if (!found) return;
    const { m } = found;
    const s = getProto(m);
    const type = el.dataset.protoInput;
    if (type === "reason") {
      s.reason = el.value;
    } else if (type === "question") {
      s.draft = el.value;
    } else if (type === "score") {
      const key = el.dataset.key;
      s.scores[key] = Number(el.value);
      const out = $(`[data-score-out="${key}"]`);
      if (out) out.textContent = el.value;
      if (s.ownVote) {
        s.ownVote = { name: "Você", scores: { ...s.scores } };
        refreshProtoResult(m);
      }
    }
  }

  function onKeyDown(event) {
    if (!$("#lightbox").hidden) {
      if (event.key === "Escape") { event.preventDefault(); closeLightbox(); }
      else if (event.key === "ArrowLeft") moveLightbox(-1);
      else if (event.key === "ArrowRight") moveLightbox(1);
      return;
    }
    const shotEl = event.target.closest && event.target.closest("[data-shot]");
    if (shotEl && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      openLightbox(shotEl);
    }
    if (event.key === "Escape" && document.body.classList.contains("nav-open")) closeNav();
  }

  /* ── boot ───────────────────────────────────────────────── */
  function boot() {
    const navCount = $("#nav-count-methods");
    if (navCount) navCount.textContent = METHODS.length;
    window.addEventListener("hashchange", render);
    document.addEventListener("click", onDocumentClick);
    document.addEventListener("input", onDocumentInput);
    document.addEventListener("keydown", onKeyDown);
    // fecha o lightbox ao clicar no fundo
    const box = $("#lightbox");
    if (box) box.addEventListener("click", (e) => { if (e.target === box) closeLightbox(); });
    render();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
