import { BaseAutomations } from "./BaseAutomations";
import { openTransfer } from "./PageTransfer";
import { readingCopy } from "./PageOffline";
import type { FeatureContext } from "../../feature-contract";
import { service } from "./model";
import {
  Zap,
  Bell,
  ExternalLink,
  History,
  Files,
  Lock,
  LockOpen,
  MessageSquareText,
} from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type * as Y from "yjs";
import {
  Archive,
  Blocks,
  CodeXml,
  Copy,
  Download,
  Ellipsis,
  FolderInput,
  ImagePlus,
  Link2,
  Pencil,
  Type,
  ChevronLeft,
  ChevronRight,
  Search,
  ArrowLeftRight,
  SlidersHorizontal,
  Check,
} from "lucide-react";
import { covers, styleRoot } from "../../../../packages/contracts/page-studio";
import "./PageStudio.css";

export function usePageStyle(doc: Y.Doc) {
  const map = doc.getMap<string>(styleRoot);
  const [, render] = useState(0);
  useEffect(() => {
    const update = () => render((n) => n + 1);
    map.observe(update);
    return () => map.unobserve(update);
  }, [map]);
  return map;
}
const names = { mar: "Maré", sol: "Horizonte", noite: "Céu", mata: "Mata" };
function useCoverWidth(
  style: Y.Map<string>,
  id: string | undefined,
  shared: boolean,
) {
  const key = "orgmap:cover-width:" + id;
  const [local, set] = useState(() => {
    try {
      return localStorage.getItem(key) === "full";
    } catch {
      return false;
    }
  });
  useEffect(() => {
    if (shared) return;
    function sync() {
      try {
        set(localStorage.getItem(key) === "full");
      } catch {}
    }
    sync();
    window.addEventListener("orgmap-cover-width", sync);
    return () => window.removeEventListener("orgmap-cover-width", sync);
  }, [key, shared]);
  return {
    wide: shared ? style.get("coverWidth") === "full" : local,
    change: (wide: boolean) => {
      if (shared) {
        style.set("coverWidth", wide ? "full" : "text");
        return;
      }
      try {
        localStorage.setItem(key, wide ? "full" : "text");
        window.dispatchEvent(new Event("orgmap-cover-width"));
      } catch {}
    },
  };
}
export function Cover({
  style,
  roomId,
  shared = false,
}: {
  style: Y.Map<string>;
  roomId?: string;
  shared?: boolean;
}) {
  const { wide } = useCoverWidth(style, roomId, shared);
  const cover = style.get("cover");
  return (
    <>
      {cover && (
        <div
          className="ps-cover"
          data-edge={wide || undefined}
          data-cover={cover.startsWith("data:") ? "custom" : cover}
          style={{
            backgroundImage: cover.startsWith("data:")
              ? 'url("' + cover + '")'
              : undefined,
            backgroundPosition:
              "center " + (style.get("position") || "50") + "%",
          }}
        />
      )}
      {style.get("icon") && <div className="ps-icon">{style.get("icon")}</div>}
    </>
  );
}
async function resize(file: File) {
  if (
    !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
    file.size > 8000000
  )
    throw Error();
  const img = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 1350 / img.width, 1050 / img.height);
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    for (const q of [0.8, 0.6, 0.4, 0.25]) {
      const data = canvas.toDataURL("image/jpeg", q);
      if (data.length <= 160000 && data.startsWith("data:image/jpeg;base64,"))
        return data;
    }
    throw Error();
  } finally {
    img.close();
  }
}
export function PageAppearanceFields({ style, roomId, shared = false }: {
  style: Y.Map<string>;
  roomId?: string;
  shared?: boolean;
}) {
  const { wide, change } = useCoverWidth(style, roomId, shared);
  const [notice, say] = useState("");
  const alive = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);
  function choose(
    label: string,
    key: string,
    choices: string[],
    labels: string[],
  ) {
    return (
      <label>
        {label}
        <select
          value={style.get(key) ?? choices[0]}
          onChange={(e) => style.set(key, e.target.value)}
        >
          {choices.map((v, i) => (
            <option key={v} value={v}>
              {labels[i]}
            </option>
          ))}
        </select>
      </label>
    );
  }
  return <>
    <small>Capa</small>
    <div className="ps-swatches">
      {covers.map((v) => (
        <button
          key={v}
          data-cover={v}
          title={names[v]}
          aria-label={"Capa " + names[v]}
          aria-pressed={style.get("cover") === v}
          onClick={() => style.set("cover", v)}
        >
          {style.get("cover") === v && <Check size={17} />}
        </button>
      ))}
    </div>
    <label className="ps-file">
      <ImagePlus size={16} />
      Enviar imagem
      <input
        type="file"
        aria-label="Enviar imagem de capa"
        accept="image/jpeg,image/png,image/webp"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          try {
            const img = await resize(f);
            if (alive.current) {
              style.set("cover", img);
              say("");
            }
          } catch {
            say(
              "Escolha JPEG, PNG ou WebP menor que 8 MB e de menor resolução.",
            );
          }
        }}
      />
    </label>
    {style.get("cover") && (
      <>
        <label>
          <input
            type="checkbox"
            checked={wide}
            onChange={(e) => change(e.target.checked)}
          />
          Capa de ponta a ponta
        </label>
        <label>
          Posição
          <input
            type="range"
            min={0}
            max={100}
            value={style.get("position") ?? "50"}
            onChange={(e) => style.set("position", e.target.value)}
          />
        </label>
        <button onClick={() => style.delete("cover")}>
          Remover capa
        </button>
      </>
    )}
    <label>
      Ícone
      <input
        aria-label="Ícone da página"
        maxLength={16}
        placeholder="📖"
        value={style.get("icon") ?? ""}
        onChange={(e) => style.set("icon", e.target.value)}
      />
    </label>
    {choose(
      "Fonte",
      "font",
      ["sans", "serif", "mono"],
      ["Padrão", "Serifada", "Monoespaçada"],
    )}
    {choose(
      "Texto",
      "size",
      ["medium", "small", "large"],
      ["Normal", "Pequeno", "Grande"],
    )}
    {choose(
      "Largura",
      "width",
      ["normal", "wide", "full"],
      ["Editorial", "Ampla", "Completa"],
    )}
    <small>Estas escolhas valem para todos que leem a página.</small>
    {notice && <small role="alert">{notice}</small>}
  </>;
}

type Revision = { version: string; at: string | null; author: string | null };
type Activity = {
  edits: string;
  at: string | null;
  author: string | null;
  versions: Revision[];
};
export function PageActions({
  personal,
  c,
  refresh,
  disabled,
  locked,
  managed,
  doc,
  manage,
  title,
  roomId,
  shared = false,
  recordPage,
}: {
  personal?: boolean;
  c: FeatureContext;
  refresh: () => void;
  disabled: boolean;
  locked?: boolean;
  managed?: boolean;
  shared?: boolean;
  doc: Y.Doc;
  manage?: (action: "edit" | "archive" | "context") => void;
  title: string;
  roomId: string;
  recordPage?: {
    path: string;
    canLock: boolean;
    comments?: () => void;
    cover: () => HTMLElement | null;
    move?: React.ReactNode;
    automations?: () => void;
  };
}) {
  const menuId = useId();
  const ref = useRef<HTMLDivElement>(null);
  const automation = useRef<() => void>(() => {});
  const canAutomate = !personal && c.bootstrap.membership.orgRole === "OWNER";
  const path = "/rooms/" + roomId + (recordPage ? "/records/" + recordPage.path : "");
  const href = "/knowledge/" + roomId + (recordPage ? "?record=" + encodeURIComponent(recordPage.path) + "&recordView=full" : "");
  const style = usePageStyle(doc);
  const [query, find] = useState(""),
    [appearance, settings] = useState(false),
    [notice, say] = useState("");
  const [panelName, setPanel] = useState<"transfer" | "advanced">();
  const [expanded, setExpanded] = useState(false);
  const [history, showHistory] = useState(false);
  const [activity, setActivity] = useState<Activity>();
  const [revision, selectRevision] = useState<string>();
  const [preview, setPreview] = useState<{ key: string; text?: string }>();
  const revisionKey = JSON.stringify([
    c.organizationId,
    c.bootstrap.membership.id,
    c.bootstrap.authorizationRevision,
    roomId,
    revision,
  ]);
  useEffect(() => {
    if (!revision || !history || !shared) return;
    const request = new AbortController();
    void service(c)
      .get<{ text: string }>(
        path + "/versions/" + revision,
        request.signal,
      )
      .then((result) => {
        if (!request.signal.aborted)
          setPreview({ key: revisionKey, text: result.text });
      })
      .catch(() => {
        if (!request.signal.aborted) setPreview({ key: revisionKey });
      });
    return () => request.abort();
  }, [revisionKey, revision, history, shared, path, c.api]);
  const [busy, setBusy] = useState(false);
  const preference = [
    "orgmap",
    "watch",
    c.organizationId,
    c.bootstrap.membership.id,
    roomId,
    ...(recordPage ? [recordPage.path] : []),
  ].join(":");
  const [watch, subscribe] = useState(() => {
    try {
      return localStorage.getItem(preference) ?? "off";
    } catch {
      return "off";
    }
  });
  const [fresh, signal] = useState("");
  useEffect(() => {
    if (watch === "off") return;
    let timer: number;
    const receive = (transaction: Y.Transaction) => {
      if (transaction.origin !== "remote") return;
      const review = Array.from(transaction.changed.keys()).some((t) =>
        Object.is(t, doc.getMap("pageReviews")),
      );
      if (!review && watch !== "all") return;
      signal(
        review
          ? "Nova atividade na revisão"
          : "Página atualizada por outra pessoa",
      );
      clearTimeout(timer);
      timer = window.setTimeout(() => signal(""), 5500);
    };
    doc.on("afterTransaction", receive);
    return () => {
      doc.off("afterTransaction", receive);
      clearTimeout(timer);
      signal("");
    };
  }, [doc, watch]);
  const api = service(c);
  async function run(op: () => Promise<void>) {
    if (busy) return;
    say("");
    setBusy(true);
    try {
      await op();
    } catch {
      say("Não foi possível concluir. Confira o acesso e a versão da página.");
      refresh();
    } finally {
      setBusy(false);
    }
  }
  function duplicate(version?: string) {
    void run(async () => {
      const result = await api.post(path + "/copy", version ? { version } : {});
      ref.current?.hidePopover();
      refresh();
      if (ref.current) c.navigate("/knowledge/" + result.id);
    });
  }
  const html = style.get("format") === "html";
  const format = (text: string) =>
    text
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
  function content() {
    if (html) return style.get("code") ?? "";
    const text: string[] = [];
    for (const node of doc
      .getXmlFragment("default")
      .createTreeWalker(() => true)) {
      if ("toDelta" in node)
        text.push(
          node
            .toDelta()
            .map((d: { insert: string }) => d.insert)
            .join(""),
        );
    }
    return text.join("\n");
  }
  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      say("Copiado");
    } catch {
      say("O navegador não permitiu copiar.");
    }
  }
  function action(
    label: string,
    Icon: typeof Type,
    run: () => void,
    keywords = "",
  ) {
    if (!format(label + " " + keywords).includes(format(query.trim())))
      return null;
    return (
      <button type="button" onClick={run}>
        <Icon size={17} />
        {label}
      </button>
    );
  }
  function back() {
    setPanel(undefined);
    showHistory(false);
    settings(false);
    say("");
    requestAnimationFrame(() => ref.current?.querySelector("input")?.focus());
  }
  function menuKeys(event: React.KeyboardEvent<HTMLDivElement>) {
    event.stopPropagation();
    const target = event.target as HTMLElement;
    if (
      event.key === "Escape" &&
      (history || appearance || panelName || query)
    ) {
      event.preventDefault();
      if (history || appearance || panelName) back();
      else find("");
      return;
    }
    if (target.matches('select,textarea,input:not([type="search"])')) return;
    const buttons = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>(
        "button:not(:disabled)",
      ),
    );
    if (!buttons.length) return;
    if (event.key === "Enter" && target.matches('input[type="search"]')) {
      event.preventDefault();
      buttons[0].click();
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const index = buttons.indexOf(target as HTMLButtonElement);
    buttons[
      index < 0
        ? event.key === "ArrowDown"
          ? 0
          : buttons.length - 1
        : (index + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) %
          buttons.length
    ].focus();
  }
  useEffect(() => {
    if (!expanded) return;
    if (ref.current) ref.current.scrollTop = 0;
    if (history || appearance || panelName)
      ref.current?.querySelector("button")?.focus({ preventScroll: true });
  }, [history, appearance, panelName, expanded]);
  function go(stage: "edit" | "context" | "archive") {
    ref.current?.hidePopover();
    manage?.(stage);
  }
  return (
    <>
      <button
        type="button"
        aria-expanded={expanded}
        aria-label="Ações da página"
        title="Ações da página"
        popoverTarget={menuId}
        onClick={(e) => {
          e.preventDefault();
          const rect = e.currentTarget.getBoundingClientRect(),
            panel = ref.current!;
          if (panel.matches(":popover-open")) return panel.hidePopover();
          panel.style.top = Math.max(8, rect.bottom + 6) + "px";
          panel.style.right =
            Math.min(
              Math.max(8, innerWidth - 336),
              Math.max(8, innerWidth - rect.right),
            ) + "px";
          setPanel(undefined);
          showHistory(false);
          selectRevision(undefined);
          setPreview(undefined);
          setActivity(undefined);
          if (shared)
            void api
              .get<Activity>(path + "/versions")
              .then(setActivity)
              .catch(() => say("Histórico indisponível."));
          find("");
          settings(false);
          say("");
          panel.showPopover();
          requestAnimationFrame(() => panel.querySelector("input")?.focus());
        }}
      >
        <Ellipsis size={18} />
      </button>
      {fresh && (
        <span className="ps-alert" role="status">
          {fresh}
        </span>
      )}
      <div
        id={menuId}
        className="ps-menu"
        ref={ref}
        popover="auto"
        aria-label="Opções da página"
        onToggle={(e) => setExpanded(e.currentTarget.matches(":popover-open"))}
        onKeyDown={menuKeys}
      >
        {history ? (
          <>
            <button onClick={back}>
              <ChevronLeft size={16} />
              Histórico de versões
            </button>
            <small>{recordPage
              ? "Até oito versões anteriores do conteúdo. Restaurar uma versão cria uma cópia na Biblioteca."
              : "Até oito versões anteriores. A restauração cria outra página com os corpos atuais dos registros. Links continuam apontando para as origens."}</small>
            {activity?.versions.map((v) => (
              <button
                key={v.version}
                aria-pressed={revision === v.version}
                onClick={() => selectRevision(v.version)}
              >
                <Files size={16} />
                Ver versão v{v.version} ·{" "}
                {v.at ? new Date(v.at).toLocaleString("pt-BR") : "Sem data"}
              </button>
            ))}
            {revision && (
              <>
                <div
                  className="ps-revision-preview"
                  role="status"
                  aria-label="Prévia da versão"
                >
                  {preview?.key !== revisionKey
                    ? "Carregando prévia…"
                    : preview.text === undefined
                      ? "Prévia indisponível."
                      : preview.text || "Sem texto para exibir."}
                </div>
                <button
                  disabled={
                    disabled ||
                    locked ||
                    busy ||
                    preview?.key !== revisionKey ||
                    preview.text === undefined
                  }
                  onClick={() => duplicate(revision)}
                >
                  <Files size={16} /> Restaurar como cópia · v{revision}
                </button>
              </>
            )}
            {activity && !activity.versions.length && (
              <small>Ainda não há versões anteriores.</small>
            )}
            {!activity && !notice && <small>Carregando…</small>}
          </>
        ) : appearance && !locked ? (
          <>
            <button onClick={back}>
              <ChevronLeft size={16} />
              Aparência e layout
            </button>
            <PageAppearanceFields style={style} roomId={roomId} shared={shared} />
          </>
        ) : (
          <>
            {panelName ? (
              <button className="ps-return" onClick={back}>
                <ChevronLeft size={16} />
                {panelName === "transfer"
                  ? "Importar e exportar"
                  : "Preferências da página"}
              </button>
            ) : (
              <div className="ps-search">
                <Search size={15} aria-hidden />
                <input
                  type="search"
                  placeholder="Buscar ações…"
                  aria-label="Buscar ações"
                  value={query}
                  onChange={(e) => find(e.target.value)}
                />
              </div>
            )}
            <div className="ps-groups">
              {!panelName && (
                <>
                  <section aria-label="Página">
                    {action("Abrir em nova aba", ExternalLink, () => {
                      window.open(
                        href,
                        "_blank",
                        "noopener,noreferrer",
                      );
                      ref.current?.hidePopover();
                    })}
                    {action("Copiar link", Link2, () =>
                      copy(
                        new URL(href, location.origin).href,
                      ),
                    )}
                    {(recordPage ? !!recordPage.automations : canAutomate) &&
                      action(
                        "Automações e webhooks",
                        Zap,
                        () => {
                          ref.current?.hidePopover();
                          if (recordPage?.automations) recordPage.automations();
                          else automation.current();
                        },
                        "webhook regras gatilhos histórico",
                      )}
                    {!locked &&
                      manage &&
                      action("Renomear", Pencil, () => go("edit"))}
                    {recordPage
                      ? (!query.trim() || format("mover para espaço pessoal restringir").includes(format(query.trim()))) && recordPage.move
                      : manage && action("Mover para…", FolderInput, () => go("context"))}
                    {!locked &&
                      action(
                        "Aparência e layout",
                        Type,
                        () => settings(true),
                        "capa imagem fonte ícone largura",
                      )}
                    {shared &&
                      !disabled &&
                      action("Duplicar página", Files, () => duplicate())}
                  </section>
                  <section aria-label="Colaboração">
                    {!locked &&
                      !html &&
                      action(
                        "Comentários e sugestões",
                        MessageSquareText,
                        () => {
                          if (recordPage) {
                            ref.current?.hidePopover();
                            recordPage.comments?.();
                            return;
                          }
                          const trigger = ref.current
                            ?.closest(".co-room")
                            ?.querySelector<HTMLButtonElement>(
                              ".collab-page:not([data-record-editor]) > .co-doc-top .rv-trigger",
                            );
                          ref.current?.hidePopover();
                          if (trigger?.getAttribute("aria-expanded") !== "true")
                            trigger?.click();
                          trigger?.focus();
                        },
                        "revisão sugerir edição",
                      )}
                    {shared &&
                      action(
                        "Histórico de versões",
                        History,
                        () => showHistory(true),
                        "atualizações atividade",
                      )}
                    {shared &&
                      (recordPage ? recordPage.canLock : !!manage) &&
                      !managed &&
                      action(
                        locked ? "Desbloquear página" : "Bloquear página",
                        locked ? LockOpen : Lock,
                        () =>
                          void run(async () => {
                            await api.post(path + "/lock", { locked: !locked });
                            ref.current?.hidePopover();
                            refresh();
                          }),
                      )}
                  </section>
                  {!query.trim() && (
                    <section aria-label="Outras opções">
                      <button onClick={() => setPanel("transfer")}>
                        <ArrowLeftRight size={17} />
                        Importar e exportar
                        <ChevronRight size={15} />
                      </button>
                      <button onClick={() => setPanel("advanced")}>
                        <SlidersHorizontal size={17} />
                        Preferências da página
                        <ChevronRight size={15} />
                      </button>
                    </section>
                  )}
                </>
              )}
              {(panelName === "transfer" || query.trim()) && (
                <section aria-label="Transferência">
                  {action(
                    html ? "Copiar HTML" : "Copiar texto da página",
                    Copy,
                    () => copy(content()),
                  )}
                  {!html &&
                    action(
                      "Importar ou exportar",
                      Download,
                      () => {
                        const show = openTransfer.get(doc);
                        if (!show) return say("Aguarde a abertura da página.");
                        ref.current?.hidePopover();
                        show();
                      },
                      "Markdown DOCX Word PDF",
                    )}
                  {action("Baixar para leitura offline", Download, () => {
                    const cover = recordPage ? recordPage.cover() : ref.current
                      ?.closest(".co-room")
                      ?.querySelector<HTMLElement>(".collab-page > .ps-cover");
                    const a = document.createElement("a");
                    a.href = URL.createObjectURL(
                      new Blob([readingCopy(doc, title, cover)], {
                        type: "text/html;charset=utf-8",
                      }),
                    );
                    a.download = title + ".html";
                    a.click();
                    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
                    say(
                      "Cópia estática sem scripts, propriedades ou dados vinculados. O arquivo é independente do acesso à página.",
                    );
                  })}
                  {action(
                    html
                      ? "Exportar fonte HTML (.txt)"
                      : "Exportar texto (.txt)",
                    Download,
                    () => {
                      const a = document.createElement("a");
                      a.href = URL.createObjectURL(
                        new Blob([content()], {
                          type: "text/plain;charset=utf-8",
                        }),
                      );
                      a.download = title + (html ? ".html.txt" : ".txt");
                      a.click();
                      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
                    },
                  )}
                </section>
              )}
              {(panelName === "advanced" || query.trim()) && (
                <section aria-label="Preferências">
                  {format("notificar avisos revisão atualizações").includes(
                    format(query.trim()),
                  ) && (
                    <label title="Somente enquanto esta página estiver aberta neste navegador">
                      <Bell size={16} />
                      Avisos nesta aba
                      <select
                        value={watch}
                        onChange={(e) => {
                          subscribe(e.target.value);
                          try {
                            localStorage.setItem(preference, e.target.value);
                          } catch {
                            say("Preferência válida nesta sessão.");
                          }
                        }}
                      >
                        <option value="off">Desativados</option>
                        <option value="review">Revisão</option>
                        <option value="all">Toda edição</option>
                      </select>
                    </label>
                  )}
                  {!locked &&
                    action(
                      html ? "Voltar aos blocos" : "Usar como página HTML",
                      html ? Blocks : CodeXml,
                      () => {
                        style.set("format", html ? "blocks" : "html");
                        ref.current?.hidePopover();
                      },
                    )}
                </section>
              )}
              {!panelName && (
                <section className="ps-danger" aria-label="Arquivo">
                  {manage &&
                    action("Arquivar página", Archive, () => go("archive"))}
                </section>
              )}
              <p className="ps-none">Nenhuma ação encontrada.</p>
            </div>
            {!query.trim() && !panelName && (
              <>
                {activity && (
                  <small>
                    {c.members.find((m) => m.id === activity.author)
                      ?.displayName ?? "Página"}{" "}
                    · {activity.edits}{" "}
                    {Number(activity.edits) === 1 ? "gravação" : "gravações"} ·{" "}
                    {activity.at ? new Date(activity.at).toLocaleString("pt-BR") : "Sem data"} ·{" "}
                    {content().trim().split(/\s+/).filter(Boolean).length}{" "}
                    palavras
                  </small>
                )}
              </>
            )}
            {panelName === "advanced" && (
              <>
                <small>
                  {locked
                    ? "Conteúdo bloqueado para edição."
                    : html
                      ? "O conteúdo em blocos está preservado."
                      : "Alternar para HTML mantém os blocos da página."}
                </small>
              </>
            )}
          </>
        )}
        {notice && <small role="status">{notice}</small>}
      </div>
      {!recordPage && canAutomate && (
        <BaseAutomations
          c={c}
          doc={doc}
          roomId={roomId}
          title={title}
          register={(show) => {
            automation.current = show;
          }}
        />
      )}
    </>
  );
}
