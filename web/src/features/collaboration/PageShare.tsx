import { useEffect, useRef, useState } from "react";
import * as Y from "yjs";
import {
  Copy,
  Search,
  CodeXml,
  Paintbrush,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  FileText,
  Globe2,
  Info,
  Link2,
  LockKeyhole,
  Mail,
  Settings,
  Share2,
  UsersRound,
  X,
} from "lucide-react";
import { PageInvites } from "./PageInvites";
import { useLibraryPopover } from "./LibraryPopover";
import { service } from "./model";
import type { FeatureContext } from "../../feature-contract";
import type { Room } from "./model";
import {
  baseSnapshot,
  renderBaseSite,
  defaultSiteSettings,
  type BaseSite,
  type SiteTreePreview,
  type SiteSettings,
} from "../../../../packages/content/base-site";
import "./PageShare.css";
type PublicationPolicy = {
  version: number;
  canManage: boolean;
  blocked: boolean;
  descendants: boolean;
  inherited: boolean;
};

export function PageShare({
  c,
  doc,
  room,
  saved,
  refresh,
}: {
  c: FeatureContext;
  doc: Y.Doc;
  room: Room;
  saved: boolean;
  refresh: () => void;
}) {
  const pop = useLibraryPopover();
  const [active, setActive] = useState(false);
  const [showAddress, setShowAddress] = useState(false);
  const [fromPublished, setFromPublished] = useState(false);
  const [quick, setQuick] = useState(false);
  const [help, setHelp] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [replaceLink, setReplaceLink] = useState(false);

  const [moving, setMoving] = useState(false);
  const [accessConfirmed, setAccessConfirmed] = useState(false);

  const organization = c.bootstrap.organization.name;
  const [tree, setTree] = useState<SiteTreePreview>();
  const publicChildren =
    tree?.items.filter((p) => p.status !== "private").length ?? 0;

  const [site, setSite] = useState<BaseSite | null>(null);
  const [settings, style] = useState<SiteSettings>(defaultSiteSettings);
  const [snapshot, preview] = useState<ReturnType<typeof baseSnapshot>>();
  const publishable =
    !!tree && (!!snapshot?.blocks.length || publicChildren > 0);
  const [panel, expand] = useState("");
  const [sites, setSites] = useState<
    { id: string; title: string; token: string }[]
  >([]);
  const [web, showWeb] = useState(false);
  const [policy, setPolicy] = useState<PublicationPolicy>();
  const [editingPolicy, editPolicy] = useState<PublicationPolicy>();
  const [managed, manage] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, say] = useState("");
  const [ready, confirm] = useState(false);
  const [revoking, askRevoke] = useState(false);
  const revokeTrigger = useRef<HTMLButtonElement>(null);
  const endpoint = "/rooms/" + room.id + "/site";
  const local = new URL("/knowledge/" + room.id, location.origin).href;
  const publicUrl = (token: string) =>
    new URL("/public/bases/" + encodeURIComponent(token), location.origin).href;
  const url = site?.token ? publicUrl(site.token) : "";
  const code =
    '<iframe src="' +
    url +
    '/embed" title="Página da Base" width="100%" height="640" loading="lazy"></iframe>';
  const changed =
    !!site && JSON.stringify(site.settings) !== JSON.stringify(settings);
  const allowed = !room.personal && !room.managedBy;
  const revision = c.bootstrap.authorizationRevision;
  function apply(next: BaseSite | null) {
    setSite(next);
    setActive(!!next?.token);
    style(next?.settings ?? defaultSiteSettings);
    setReviewing(false);
    confirm(false);
    setReplaceLink(false);
    askRevoke(false);
    expand("");
  }
  useEffect(() => {
    let closed = false;
    const abort = new AbortController();
    if (!allowed) {
      manage(false);
      setActive(false);
      return;
    }
    let loaded = false;
    let previous: number | undefined;
    let treeRevision: string | undefined;
    let checking = false;
    const check = async () => {
      if (closed || checking || document.hidden) return;
      checking = true;
      try {
        const data = await service(c).get<{
          allowed: boolean;
          policy?: PublicationPolicy;
          tree?: SiteTreePreview;
          site: BaseSite | null;
        }>(endpoint, abort.signal);
        if (closed) return;
        const next = data.allowed ? data.site : null;
        setActive(!!next?.token);
        manage(data.allowed);
        setPolicy(data.policy);
        editPolicy((old) =>
          old && old.version === data.policy?.version && data.policy?.canManage
            ? old
            : undefined,
        );
        if (!pop.open) return;
        if (loaded && treeRevision !== data.tree?.revision) {
          confirm(false);
          say("As subpáginas mudaram. Confira a lista antes de publicar.");
        }
        treeRevision = data.tree?.revision;
        setTree(data.tree);
        if (!loaded || previous !== next?.version || !data.allowed) {
          if (loaded && previous !== next?.version)
            say("O site mudou em outra sessão. Confira a versão atual.");
          apply(next);
          if (!next?.token) setQuick(false);
          if (!data.allowed) showWeb(false);
        }
        previous = next?.version;
        loaded = true;
      } catch {
        if (closed) return;
        setActive(false);
        setPolicy(undefined);
        editPolicy(undefined);
        manage(false);
        apply(null);
        setQuick(false);
        showWeb(false);
        if (pop.open) say("Não foi possível verificar o acesso à publicação.");
      } finally {
        checking = false;
      }
    };
    if (!busy) void check();
    const update = () => {
      if (!busy) void check();
    };
    const timer = pop.open ? window.setInterval(update, 15000) : undefined;
    window.addEventListener("focus", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      closed = true;
      abort.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, [pop.open, busy, allowed, revision, endpoint, c.organizationId]);
  useEffect(() => {
    if (pop.open) return;
    setTree(undefined);
    setSite(null);
    editPolicy(undefined);
    setSites([]);
    showWeb(false);
    setAdvanced(false);
    setHelp(false);
    setMoving(false);
    setAccessConfirmed(false);
    setQuick(false);
    setShowAddress(false);
    confirm(false);
    askRevoke(false);
    setReviewing(false);
    expand("");
    say("");
  }, [pop.open]);
  useEffect(() => {
    if (!pop.open || !web || !managed) {
      preview(undefined);
      return;
    }
    const check = () => {
      preview(baseSnapshot(doc, room.title));
      confirm(false);
    };
    check();
    doc.on("update", check);
    return () => {
      doc.off("update", check);
    };
  }, [doc, room.title, pop.open, web, managed]);
  useEffect(() => {
    if (panel !== "sites") return;
    const controller = new AbortController();
    void service(c)
      .get<{ items: typeof sites }>("/sites", controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setSites(result.items);
      })
      .catch(() => {
        if (!controller.signal.aborted)
          say("Não foi possível carregar os sites.");
      });
    return () => controller.abort();
  }, [panel]);
  function togglePanel(key: string) {
    expand(panel === key ? "" : key);
    say("");
  }
  function change(patch: Partial<SiteSettings>) {
    style({ ...settings, ...patch });
    confirm(false);
    say("");
  }
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      say(value === code ? "Código copiado." : "Link copiado.");
    } catch {
      if (value === local) setAdvanced(true);
      say("Selecione o endereço para copiar.");
    }
  }
  async function saveSite(remove = false) {
    if (!allowed || busy || !managed || !web) return;
    if (
      remove
        ? !revoking || !site?.token
        : !saved ||
          !ready ||
          !publishable ||
          JSON.stringify(snapshot) !==
            JSON.stringify(baseSnapshot(doc, room.title))
    )
      return;
    setBusy(true);
    say("");
    try {
      const version = site?.version ?? 0;
      const result = await service(c).post<{ site: BaseSite | null }>(
        endpoint + (remove ? "/revoke" : ""),
        remove
          ? { version }
          : {
              version,
              snapshot,
              settings,
              rotate: replaceLink,
              treeRevision: tree?.revision,
            },
        crypto.randomUUID(),
      );
      apply(result.site);
      say(
        remove
          ? "Site retirado do ar."
          : "Site publicado. Atualize a página principal para publicar novas edições dela.",
      );
    } catch {
      confirm(false);
      say(
        "Não foi possível confirmar a mudança. Confira a versão atual e suas permissões.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function savePolicy() {
    if (!editingPolicy || !policy?.canManage || busy) return;
    const { blocked, descendants, version } = editingPolicy;
    setBusy(true);
    try {
      const result = await service(c).post<{ version: number }>(
        endpoint + "/policy",
        { blocked, descendants, version },
        crypto.randomUUID(),
      );
      setPolicy({ ...editingPolicy, version: result.version });
      manage(!blocked && !policy.inherited);
      if (blocked) apply(null);
      say("Permissões de publicação atualizadas.");
    } catch {
      say(
        "Não foi possível salvar. Confira as permissões atuais e tente novamente.",
      );
    } finally {
      editPolicy(undefined);
      setBusy(false);
    }
  }
  async function sharePersonal() {
    if (
      !room.personal ||
      room.locked ||
      busy ||
      !saved ||
      !moving ||
      !accessConfirmed
    )
      return;
    setBusy(true);
    try {
      await service(c).post("/rooms/" + room.id + "/share-with-organization", {
        parentId: null,
        confirmedAudience: "organization",
      });
      pop.close();
      refresh();
    } catch {
      say(
        "Não foi possível mover a página. Confira as subpáginas e seu acesso.",
      );
    } finally {
      setBusy(false);
    }
  }
  function tab(publicView: boolean) {
    expand("");
    setQuick(false);
    setHelp(false);
    setAdvanced(false);
    setShowAddress(false);
    setReviewing(false);
    setMoving(false);
    setAccessConfirmed(false);
    askRevoke(false);
    confirm(false);
    setReplaceLink(false);
    say("");
    editPolicy(undefined);
    showWeb(publicView);
  }
  const address = url ? new URL(url) : null;
  const live = active && !room.personal;
  function email(to: string, href: string) {
    const list = to
      .split(",")
      .map((s) => encodeURIComponent(s.trim()))
      .join(",");
    window.location.href =
      "mailto:" +
      list +
      "?subject=" +
      encodeURIComponent(room.title) +
      "&body=" +
      encodeURIComponent(href);
  }
  function openFrom(anchor:HTMLButtonElement, published:boolean){
    if(busy)return;
    if(pop.open && pop.trigger.current===anchor)return pop.close();
    pop.trigger.current=anchor;
    setFromPublished(published);
    tab(false);
    setQuick(published);
    if(!pop.open)pop.toggle(published?"a":".ps-invites input");
  }
  return (
    <>
      <button type="button" className="ps-share" aria-label="Compartilhar página"
        title="Compartilhar página" aria-controls={pop.id} aria-haspopup="dialog"
        aria-expanded={pop.open && !fromPublished}
        onClick={e=>openFrom(e.currentTarget,false)}>
        <Share2 size={17} aria-hidden="true"/>
      </button>
      {live&&<button type="button" className="ps-share" data-live
        aria-label="Publicado" title="Página publicada" aria-controls={pop.id} aria-haspopup="dialog"
        aria-expanded={pop.open && fromPublished}
        onClick={e=>openFrom(e.currentTarget,true)}>
        <Globe2 size={14} /><span>Publicado</span><ChevronDown size={13} />
      </button>}
      <div
        id={pop.id}
        popover="auto"
        tabIndex={-1}
        role="dialog"
        aria-label="Compartilhar página"
        ref={pop.panel}
        className="library-popover ps-sharing"
        data-quick={quick || undefined}
        onToggle={pop.sync}
        onKeyDown={(e) => {
          if (e.key === "Escape" && revoking) {
            e.preventDefault();
            e.stopPropagation();
            askRevoke(false);
            requestAnimationFrame(() => revokeTrigger.current?.focus());
          } else pop.navigate(e);
        }}
      >
        {pop.open &&
          (quick ? (
            <>
              <p>
                Esta página está publicada em
                <br />
                <strong>{address?.host ?? location.host}</strong>
              </p>
              <div className="ps-actions">
                {address && (
                  <a href={url} target="_blank" rel="noreferrer">
                    <Globe2 size={14} />
                    Ver site
                  </a>
                )}
                <button
                  disabled={!address}
                  onClick={() => {
                    tab(true);
                    requestAnimationFrame(() =>
                      pop.panel.current?.focus({ preventScroll: true }),
                    );
                  }}
                >
                  <Settings size={14} />
                  Configurações do site
                </button>
              </div>
            </>
          ) : (
            <>
              <header>
                <div
                  className="ps-tabs"
                  role="group"
                  aria-label="Acesso à página"
                >
                  <button
                    aria-pressed={!web}
                    onClick={() => tab(false)}
                    disabled={busy && web}
                  >
                    Compartilhar
                  </button>
                  {!room.personal && (
                    <button
                      aria-pressed={web}
                      disabled={!managed || busy}
                      onClick={() => tab(true)}
                    >
                      Publicar {url && <i aria-label="Publicado" />}
                    </button>
                  )}
                </div>
                <button
                  className="ps-help"
                  title="Sobre o compartilhamento"
                  aria-label="Sobre o compartilhamento"
                  aria-expanded={help}
                  onClick={() => setHelp(!help)}
                >
                  <CircleHelp size={14} />
                  <span>Saiba mais</span>
                </button>
                <button
                  className="ps-close"
                  aria-label="Fechar compartilhamento"
                  onClick={pop.close}
                >
                  <X size={15} />
                </button>
              </header>
              <div className="ps-content">
                {help && (
                  <p className="ps-note">
                    O link interno respeita as permissões da página. A
                    publicação cria uma versão pública da página revisada, que
                    continua disponível até você retirá-la do ar.
                  </p>
                )}
                <output role="status" aria-live="polite">
                  {busy ? "Aguarde…" : notice}
                </output>
                {!web ? (
                  <>
                    <PageInvites key={room.id} c={c} room={room} />
                    <h3>Acesso geral</h3>
                    <div className="ps-person">
                      <div className="ps-icon">
                        {room.personal ? (
                          <LockKeyhole size={16} />
                        ) : (
                          <UsersRound size={17} />
                        )}
                      </div>
                      <div>
                        <strong>
                          {room.personal ? "Só você" : organization}
                        </strong>
                        <small>
                          {room.personal
                            ? "Página pessoal"
                            : "Pessoas com acesso à página"}
                        </small>
                      </div>
                    </div>
                    <p className="ps-caption">
                      <Info size={14} />
                      {room.personal
                        ? "O link interno só funciona na sua conta."
                        : "Apenas quem já tem acesso pode abrir este link."}
                    </p>
                    {room.personal && c.bootstrap.membership.memberType!=="GUEST" && (
                      <button type="button" className="ps-row" onClick={()=>{
                        pop.close();
                        // Send only a navigation request. No personal content or identifier leaves this page.
                        window.dispatchEvent(new window.CustomEvent("orgmap-decision", { detail:{view:"propose",suggestion:true} }));
                      }}>
                        <Share2 size={16}/> Enviar só uma sugestão <ChevronRight/>
                      </button>
                    )}
                    {advanced && (
                      <div className="ps-extra">
                        <input
                          aria-label="Endereço interno"
                          readOnly
                          value={local}
                          onFocus={(e) => e.target.select()}
                        />
                        {room.personal &&
                          !room.locked &&
                          (!moving ? (
                            <button
                              className="ps-row"
                              onClick={() => setMoving(true)}
                            >
                              <UsersRound />
                              Mover para a organização
                              <ChevronRight />
                            </button>
                          ) : (
                            <>
                              <p>
                                Ao mover para a raiz da biblioteca de{" "}
                                {organization}, seus membros terão acesso ao
                                conteúdo, histórico e registros desta página.
                              </p>
                              <label>
                                <input
                                  type="checkbox"
                                  checked={accessConfirmed}
                                  onChange={(e) =>
                                    setAccessConfirmed(e.target.checked)
                                  }
                                />
                                Confirmo o acesso para os membros da
                                organização.
                              </label>
                              <div className="ps-actions">
                                <button
                                  onClick={() => {
                                    setMoving(false);
                                    setAccessConfirmed(false);
                                  }}
                                  disabled={busy}
                                >
                                  Cancelar
                                </button>
                                <button
                                  className="ps-primary"
                                  disabled={busy || !saved || !accessConfirmed}
                                  onClick={sharePersonal}
                                >
                                  Mover página
                                </button>
                              </div>
                            </>
                          ))}
                      </div>
                    )}
                    {policy?.inherited ? (
                      <p className="ps-caption">
                        <LockKeyhole size={14} />
                        Uma página superior bloqueia a publicação desta página e
                        de suas subpáginas.
                      </p>
                    ) : policy?.blocked ? (
                      <p className="ps-caption">
                        <LockKeyhole size={14} />O proprietário bloqueou a
                        publicação desta página.
                      </p>
                    ) : (
                      !managed &&
                      !room.personal &&
                      !busy &&
                      !notice && (
                        <p>Publicação indisponível para esta página.</p>
                      )
                    )}
                    {policy?.canManage && (
                      <>
                        <button
                          className="ps-row"
                          disabled={busy}
                          aria-expanded={!!editingPolicy}
                          onClick={() => {
                            editPolicy(editingPolicy ? undefined : policy);
                            say("");
                          }}
                        >
                          <Globe2 />
                          Permissões de publicação
                          <ChevronRight />
                        </button>
                        {editingPolicy && (
                          <div className="ps-extra">
                            <button
                              className="ps-row"
                              role="switch"
                              aria-checked={editingPolicy.blocked}
                              disabled={busy}
                              onClick={() =>
                                editPolicy({
                                  ...editingPolicy,
                                  blocked: !editingPolicy.blocked,
                                })
                              }
                            >
                              Bloquear esta página
                              <i />
                            </button>
                            <button
                              className="ps-row"
                              role="switch"
                              aria-checked={editingPolicy.descendants}
                              disabled={busy}
                              onClick={() =>
                                editPolicy({
                                  ...editingPolicy,
                                  descendants: !editingPolicy.descendants,
                                })
                              }
                            >
                              Bloquear todas as subpáginas
                              <i />
                            </button>
                            <p className="ps-note">
                              {(editingPolicy.blocked && !policy.blocked) ||
                              (editingPolicy.descendants && !policy.descendants)
                                ? "Ao salvar, as páginas bloqueadas sairão do ar e os links públicos serão desativados."
                                : policy.inherited
                                  ? "O bloqueio da página superior continua valendo."
                                  : "Membros com acesso podem publicar. Desbloquear não reativa links antigos."}
                            </p>
                            <div className="ps-actions">
                              <button
                                disabled={busy}
                                onClick={() => editPolicy(undefined)}
                              >
                                Cancelar
                              </button>
                              <button
                                className="ps-primary"
                                disabled={
                                  busy ||
                                  (policy.blocked === editingPolicy.blocked &&
                                    policy.descendants ===
                                      editingPolicy.descendants)
                                }
                                onClick={savePolicy}
                              >
                                Salvar permissões
                              </button>
                            </div>
                          </div>
                        )}
                      </>
                    )}
                    <footer className="ps-actions">
                      <button
                        className="ps-plain"
                        aria-expanded={advanced}
                        onClick={() => {
                          setAdvanced(!advanced);
                          setMoving(false);
                          setAccessConfirmed(false);
                        }}
                      >
                        <Settings size={15} />
                        Avançado
                      </button>
                      <button
                        aria-label="Copiar link interno"
                        onClick={() => copy(local)}
                      >
                        <Link2 size={16} />
                        Copiar link
                      </button>
                    </footer>
                  </>
                ) : (
                  managed && (
                    <>
                      {address && (
                        <div className="ps-url">
                          <span hidden={showAddress} title={address.host}>
                            {address.host}
                          </span>
                          <input
                            aria-label="Endereço público"
                            readOnly
                            value={showAddress ? url : address.pathname}
                            onFocus={(e) => {
                              const field = e.currentTarget;
                              setShowAddress(true);
                              requestAnimationFrame(() => field.select());
                            }}
                            onBlur={() => setShowAddress(false)}
                          />
                          <button
                            aria-label="Copiar link público"
                            onClick={() => copy(url)}
                          >
                            <Link2 />
                          </button>
                        </div>
                      )}
                      {site?.inherited && (
                        <p className="ps-note">
                          Publicada pela página superior. Alterações salvas
                          nesta subpágina aparecem no site. Para manter o link
                          se a página superior sair do ar, publique uma versão
                          independente.
                        </p>
                      )}
                      {revoking ? (
                        <section className="ps-revoke">
                          <strong>Retirar este site do ar?</strong>
                          <p>
                            O endereço público e as incorporações deixarão de
                            funcionar. Subpáginas que dependem deste link sairão
                            do ar. Publicações independentes e cópias serão
                            mantidas.
                          </p>
                          <div className="ps-actions">
                            <button
                              disabled={busy}
                              onClick={() => askRevoke(false)}
                            >
                              Cancelar
                            </button>
                            <button
                              disabled={busy}
                              onClick={() => saveSite(true)}
                            >
                              Confirmar revogação
                            </button>
                          </div>
                        </section>
                      ) : (
                        <>
                          <button
                            className="ps-row"
                            aria-expanded={panel === "style"}
                            onClick={() => togglePanel("style")}
                          >
                            <Paintbrush />
                            Personalizar estilo do site
                            <ChevronRight />
                          </button>
                          {panel === "style" && (
                            <div className="ps-options">
                              <div>
                                {(["light", "paper", "dark"] as const).map(
                                  (theme, i) => (
                                    <button
                                      key={theme}
                                      aria-pressed={settings.theme === theme}
                                      onClick={() => change({ theme })}
                                    >
                                      {["Claro", "Papel", "Escuro"][i]}
                                    </button>
                                  ),
                                )}
                              </div>
                              <div>
                                {(["sans", "serif", "mono"] as const).map(
                                  (font, i) => (
                                    <button
                                      key={font}
                                      style={{
                                        fontFamily: [
                                          "system-ui",
                                          "serif",
                                          "monospace",
                                        ][i],
                                      }}
                                      aria-pressed={settings.font === font}
                                      onClick={() => change({ font })}
                                    >
                                      {["Padrão", "Serifa", "Mono"][i]}
                                    </button>
                                  ),
                                )}
                              </div>
                              <button
                                className="ps-row"
                                role="switch"
                                aria-checked={settings.wide}
                                onClick={() => change({ wide: !settings.wide })}
                              >
                                Largura total
                                <i />
                              </button>
                            </div>
                          )}
                          <button
                            className="ps-row"
                            aria-expanded={panel === "index"}
                            onClick={() => togglePanel("index")}
                          >
                            <Search />
                            Indexação em buscadores
                            <span className="ps-state">
                              {settings.index ? "Ativa" : "Desativada"}
                            </span>
                            <ChevronRight />
                          </button>
                          {panel === "index" && (
                            <div className="ps-options">
                              <button
                                className="ps-row"
                                role="switch"
                                aria-checked={settings.index}
                                onClick={() =>
                                  change({ index: !settings.index })
                                }
                              >
                                Permitir indexação
                                <i />
                              </button>
                              <small>
                                Buscadores podem exibir o site nos resultados.
                                Desativar a indexação não restringe o acesso por
                                link.
                              </small>
                            </div>
                          )}
                          <button
                            className="ps-row"
                            role="switch"
                            aria-checked={settings.template}
                            onClick={() =>
                              change({ template: !settings.template })
                            }
                          >
                            <Copy />
                            Duplicar como modelo
                            <i />
                          </button>
                          <button
                            className="ps-row"
                            aria-expanded={panel === "sites"}
                            onClick={() => togglePanel("sites")}
                          >
                            <Settings />
                            Gerenciar sites e links
                            <ChevronRight />
                          </button>
                          {panel === "sites" && (
                            <div className="ps-options">
                              {sites.length ? (
                                sites.map((s) => (
                                  <button
                                    key={s.id}
                                    className="ps-row"
                                    onClick={() => {
                                      pop.close();
                                      c.navigate("/knowledge/" + s.id);
                                    }}
                                  >
                                    <Globe2 />
                                    {s.title}
                                    <ChevronRight />
                                  </button>
                                ))
                              ) : (
                                <small>Nenhuma página publicada.</small>
                              )}
                            </div>
                          )}
                          <div className="ps-divider" />
                          <button
                            className="ps-row"
                            aria-expanded={panel === "embed"}
                            onClick={() => togglePanel("embed")}
                          >
                            <CodeXml />
                            Incorporar esta página
                            <ChevronRight />
                          </button>
                          {panel === "embed" && (
                            <div className="ps-options">
                              <button
                                className="ps-row"
                                role="switch"
                                aria-checked={settings.embed}
                                onClick={() =>
                                  change({ embed: !settings.embed })
                                }
                              >
                                Permitir em outros sites
                                <i />
                              </button>
                              {url && site?.settings.embed && settings.embed ? (
                                <>
                                  <input
                                    aria-label="Código de incorporação"
                                    readOnly
                                    value={code}
                                    onFocus={(e) => e.target.select()}
                                  />
                                  <button onClick={() => copy(code)}>
                                    Copiar código
                                  </button>
                                </>
                              ) : (
                                <small>
                                  Ative e publique para obter o código de
                                  incorporação.
                                </small>
                              )}
                            </div>
                          )}
                          {url && (
                            <>
                              <button
                                className="ps-row"
                                aria-expanded={panel === "social"}
                                onClick={() => togglePanel("social")}
                              >
                                <Share2 />
                                Compartilhar nas redes
                                <ChevronRight />
                              </button>
                              {panel === "social" && (
                                <div className="ps-options">
                                  {typeof navigator.share === "function" && (
                                    <button
                                      className="ps-row"
                                      onClick={() =>
                                        void navigator
                                          .share({ url, title: room.title })
                                          .catch(() => {})
                                      }
                                    >
                                      <Share2 />
                                      Compartilhar pelo dispositivo
                                    </button>
                                  )}
                                  <button
                                    className="ps-row"
                                    onClick={() => email("", url)}
                                  >
                                    <Mail />
                                    Abrir rascunho por e-mail
                                  </button>
                                  <button
                                    className="ps-row"
                                    onClick={() => copy(url)}
                                  >
                                    <Link2 />
                                    Copiar link do site
                                  </button>
                                </div>
                              )}
                              <button
                                className="ps-row"
                                aria-expanded={reviewing}
                                onClick={() => {
                                  setReviewing(!reviewing);
                                  confirm(false);
                                  expand("");
                                }}
                              >
                                <FileText />
                                {site?.inherited
                                  ? "Publicar de forma independente"
                                  : changed
                                    ? "Revisar e aplicar alterações"
                                    : "Revisar e atualizar site"}
                                <ChevronRight />
                              </button>
                            </>
                          )}
                          {snapshot && (!url || reviewing) && (
                            <>
                              {url && (
                                <button
                                  className="ps-row"
                                  role="switch"
                                  aria-checked={replaceLink}
                                  onClick={() => {
                                    setReplaceLink(!replaceLink);
                                    confirm(false);
                                  }}
                                >
                                  <Link2 />
                                  Gerar novo link ao atualizar
                                  <i />
                                </button>
                              )}
                              {publishable ? (
                                <article aria-label="Prévia pública">
                                  <iframe
                                    title="Prévia do site"
                                    sandbox=""
                                    srcDoc={renderBaseSite(
                                      snapshot,
                                      settings,
                                      "",
                                    )}
                                  />
                                  <span className="ps-accessible">
                                    {snapshot.blocks
                                      .map((b) =>
                                        b.kind === "text" ? b.text : "",
                                      )
                                      .join(" ")}
                                  </span>
                                </article>
                              ) : (
                                <p>
                                  Inclua um bloco público na página antes de
                                  publicar.
                                </p>
                              )}
                              {snapshot.omitted > 0 && (
                                <small>
                                  {snapshot.omitted} bloco(s) ou referência(s)
                                  omitidos por falta de prévia pública.
                                </small>
                              )}
                              {tree && (
                                <TreeReview
                                  key={tree.revision}
                                  tree={tree}
                                  count={publicChildren}
                                />
                              )}
                              <small>
                                Das bases, aparecem nome e status dos itens
                                ativos. Comentários, anexos e propriedades
                                privadas ficam de fora.
                              </small>
                              <label>
                                <input
                                  type="checkbox"
                                  checked={ready}
                                  onChange={(e) => confirm(e.target.checked)}
                                />
                                Revisei a página e autorizo a publicação das
                                subpáginas permitidas, inclusive futuras.
                                {replaceLink
                                  ? " O link anterior deixará de funcionar."
                                  : ""}
                              </label>
                              <button
                                className="ps-primary ps-publish"
                                disabled={
                                  !ready || busy || !saved || !publishable
                                }
                                onClick={() => saveSite()}
                              >
                                {!url
                                  ? "Publicar versão revisada"
                                  : replaceLink
                                    ? "Publicar e substituir o link"
                                    : site?.inherited
                                      ? "Confirmar publicação independente"
                                      : "Atualizar site"}
                              </button>
                              {!saved && <p>Aguarde a sincronização.</p>}
                            </>
                          )}
                          {url && (
                            <div className="ps-actions ps-public">
                              <button
                                ref={revokeTrigger}
                                disabled={busy}
                                onClick={() => {
                                  askRevoke(true);
                                  confirm(false);
                                  say("");
                                }}
                              >
                                Despublicar
                              </button>
                              <a
                                className="ps-primary"
                                href={url}
                                target="_blank"
                                rel="noreferrer"
                              >
                                Ver site
                              </a>
                            </div>
                          )}
                        </>
                      )}
                    </>
                  )
                )}
              </div>
            </>
          ))}
      </div>
    </>
  );
}

function TreeReview({ tree, count }: { tree: SiteTreePreview; count: number }) {
  const [open, toggle] = useState(false);
  const excluded = tree.items.length - count;
  return (
    <section className="ps-tree" aria-label="Publicação de subpáginas">
      {tree.items.length > 0 && (
        <>
          <button
            className="ps-row"
            aria-expanded={open}
            onClick={() => toggle(!open)}
          >
            <FileText />
            {count === 1
              ? "1 subpágina ficará pública"
              : count + " subpáginas ficarão públicas"}
            {excluded > 0 &&
              " · " + excluded + (excluded === 1 ? " privada" : " privadas")}
            <ChevronRight />
          </button>
          {open && (
            <ul>
              {tree.items.map(({ title, depth, status }, i) => (
                <li
                  key={i}
                  style={{ paddingInlineStart: 8 + Math.min(depth, 5) * 10 }}
                >
                  {status === "private" ? (
                    <LockKeyhole size={14} />
                  ) : (
                    <FileText size={14} />
                  )}
                  <span>{title}</span>
                  <small>
                    {status === "private"
                      ? "Privada"
                      : status === "independent"
                        ? "Independente"
                        : "Incluída"}
                  </small>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      <p>
        Novas subpáginas e páginas movidas para cá também ficarão públicas. As
        edições salvas nas subpáginas incluídas aparecerão no site. Bloqueios e
        publicações independentes serão respeitados.
      </p>
    </section>
  );
}
