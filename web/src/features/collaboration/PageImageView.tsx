import { NodeViewWrapper, type NodeViewProps } from "@tiptap/react";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  AlignHorizontalJustifyCenter,
  AlignHorizontalJustifyEnd,
  AlignHorizontalJustifyStart,
  ArrowUpRight,
  Captions,
  Check,
  ChevronRight,
  Copy,
  CornerUpRight,
  Crop,
  Download,
  Ellipsis,
  Link2,
  MessageSquareText,
  PencilLine,
  Presentation,
  RefreshCw,
  Sparkles,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
  type LucideIcon,
} from "lucide-react";
import {
  fullImage,
  readImageCrop,
  readPagePng,
  validImageHref,
  type ImageCrop,
} from "../../../../packages/contracts/page-image";
import { useLibraryPopover } from "./LibraryPopover";
import {
  choosePageImage,
  imageError,
  pageImageSource,
  visiblePageImage,
} from "./PageImageFile";
import { ImageCropControl } from "./PageImageCrop";
import "./PageImage.css";

type Action = [string, string, LucideIcon, string?];
const alignments: Action[] = [
  ["left", "Alinhar à esquerda", AlignHorizontalJustifyStart],
  ["center", "Centralizar", AlignHorizontalJustifyCenter],
  ["right", "Alinhar à direita", AlignHorizontalJustifyEnd],
];
const mod = () => (/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl+");
const more: Action[] = [
  ["link", "Vincular imagem", Link2, "K"],
  ["alt", "Texto alternativo", PencilLine],
  ["zoom", "Tela cheia", ZoomIn, "Espaço"],
  ["open", "Abrir em nova aba", ArrowUpRight],
];
const groups: Action[][] = [
  [
    ["replace", "Substituir", RefreshCw],
    ["copy", "Copiar imagem", Copy],
    ["download", "Baixar", Download],
    ["caption", "Legenda", Captions, "⌥M"],
    ["crop", "Cortar imagem", Crop],
    ["more", "Mais opções", Ellipsis],
  ],
  [
    ["copy-link", "Copiar link do bloco", Link2],
    ["duplicate", "Duplicar", Copy],
    ["move", "Mover para", CornerUpRight],
    ["delete", "Excluir", Trash2],
  ],
  [
    ["comment", "Comentar", MessageSquareText],
    ["suggest", "Sugerir edições", PencilLine],
  ],
  [["present", "Apresentar daqui", Presentation]],
  [["ai", "Perguntar à IA", Sparkles]],
];
const normalize = (v: string) =>
  v
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .trim();

export function PageImageView({
  node,
  editor,
  getPos,
  updateAttributes,
  selected,
}: NodeViewProps) {
  const { src, alt, align, caption, href, widthPct, crop, imageId } =
    node.attrs;
  const image = useMemo(() => readPagePng(src), [src]);
  const area = useMemo(() => readImageCrop(crop) ?? fullImage, [crop]);
  const [editable, setEditable] = useState(editor.isEditable);
  const [captionDraft, editCaption] = useState<string>();
  const [setting, setSetting] = useState<"link" | "alt">();
  const [draft, edit] = useState("");
  const [query, search] = useState("");
  const [error, report] = useState("");
  const [preview, resize] = useState<number>();
  const [cropping, cut] = useState(false);
  const [large, zoom] = useState(false);
  const [original, enlarge] = useState(false);
  const [selectedImage, activate] = useState(false);
  const [loading, load] = useState(false);
  const submenuTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const cancelSubmenu = () => clearTimeout(submenuTimer.current);
  useEffect(() => cancelSubmenu, []);
  const initialCaption = useRef<string | null>(null);
  const drag = useRef<{ x: number; width: number; delta: number } | undefined>(
    undefined,
  );
  const figure = useRef<HTMLElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const label = useRef<HTMLTextAreaElement>(null);
  const element = useRef<HTMLImageElement>(null);
  const viewer = useRef<HTMLDialogElement>(null);
  const pop = useLibraryPopover(),
    sub = useLibraryPopover(),
    settings = useLibraryPopover(),
    alignment = useLibraryPopover();
  const width = preview ?? widthPct ?? 100;
  const ratio = image ? (image.width * area[2]) / (image.height * area[3]) : 1;
  const canEdit = () =>
    !!figure.current?.isConnected &&
    !editor.isDestroyed &&
    editor.isEditable &&
    !figure.current.closest("[inert]");
  const block = (action: string) => {
    const pos = getPos();
    if (!canEdit() || pos == null) return;
    if ((action === "comment" || action === "suggest") && !imageId)
      updateAttributes({ imageId: crypto.randomUUID() });
    figure.current?.dispatchEvent(
      new window.CustomEvent("page-image-block", {
        bubbles: true,
        detail: { action, pos },
      }),
    );
  };
  useEffect(() => {
    const observer = new MutationObserver(() => setEditable(editor.isEditable));
    observer.observe(editor.view.dom, {
      attributes: true,
      attributeFilter: ["contenteditable"],
    });
    function away(e: Event) {
      if (
        e.target instanceof window.Node &&
        !figure.current?.contains(e.target)
      )
        activate(false);
    }
    document.addEventListener("pointerdown", away, true);
    return () => {
      observer.disconnect();
      document.removeEventListener("pointerdown", away, true);
    };
  }, [editor]);
  useEffect(() => {
    if (!error) return;
    const timer = window.setTimeout(() => report(""), 4000);
    return () => window.clearTimeout(timer);
  }, [error]);
  useLayoutEffect(() => {
    if (large && !viewer.current?.open) viewer.current?.showModal();
  }, [large]);
  useLayoutEffect(() => {
    if (captionDraft === undefined || !label.current) return;
    if (document.activeElement !== label.current) label.current.focus();
    label.current.style.height = "auto";
    label.current.style.height = label.current.scrollHeight + "px";
  }, [captionDraft]);
  function patch(value: Record<string, unknown>) {
    if (canEdit()) updateAttributes(value);
  }
  function finishCaption() {
    if (captionDraft !== undefined) {
      if ((caption ?? null) !== initialCaption.current)
        report(
          "A legenda foi editada por outra pessoa. Confira a alteração antes de editar.",
        );
      else patch({ caption: captionDraft.trim() || null });
    }
    editCaption(undefined);
  }
  async function saveCrop(next: ImageCrop) {
    if (loading || !canEdit()) return;
    if (next[2] === 100 && next[3] === 100) {
      patch({ crop: null, cropPng: null });
      cut(false);
      return;
    }
    let cropPng: string | null = null;
    const img =
      figure.current?.querySelector<HTMLImageElement>(".pim-crop-area img");
    if (!img) return;
    load(true);
    try {
      const canvas = visiblePageImage(img, next);
      const png = canvas.toDataURL("image/png");
      if (readPagePng(png)) cropPng = png;
      else {
        const blob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob(resolve, "image/png"),
        );
        if (blob)
          cropPng = await pageImageSource(
            new File([blob], "recorte.png", { type: "image/png" }),
          );
      }
    } catch {
      cropPng = null;
    } finally {
      load(false);
    }
    const pos = getPos();
    if (!canEdit() || !img.isConnected || pos == null) return;
    const current = editor.state.doc.nodeAt(pos);
    if (!current || current.attrs.src !== src || current.attrs.crop !== crop) {
      report("A imagem mudou. Confira o recorte atual.");
    } else {
      patch({ crop: JSON.stringify(next), cropPng });
      if (!cropPng)
        report(
          "Recorte salvo na página. A imagem ficará fora da versão pública.",
        );
    }
    cut(false);
  }
  function exportImage(action: string) {
    try {
      const canvas = visiblePageImage(element.current!, area);
      if (action === "copy") {
        const png = new Promise<Blob>((resolve, reject) =>
          canvas.toBlob((blob) => (blob ? resolve(blob) : reject())),
        );
        void navigator.clipboard
          .write([new ClipboardItem({ "image/png": png })])
          .then(
            () => report("Imagem copiada."),
            () => report("Não foi possível copiar a imagem."),
          );
      } else if (action === "download") {
        const link = document.createElement("a");
        link.download = "imagem.png";
        link.href = canvas.toDataURL();
        link.click();
      } else {
        const tab = window.open("about:blank", "_blank");
        if (!tab) throw Error();
        tab.opener = null;
        tab.document.title = alt || "Imagem";
        const img = tab.document.createElement("img");
        img.alt = alt;
        img.src = canvas.toDataURL();
        img.style.maxWidth = "100%";
        tab.document.body.appendChild(img);
      }
    } catch {
      report(
        action === "open"
          ? "Permita a abertura de uma nova aba."
          : "Não foi possível exportar a imagem.",
      );
    }
  }
  function run(action: string) {
    if (action === "menu") {
      search("");
      pop.toggle("input");
      return;
    }
    if (action === "more") {
      if (!sub.open) sub.toggle();
      return;
    }
    if (sub.open) sub.close();
    if (pop.open) pop.close();
    if (alignment.open) alignment.close();
    if (settings.open) settings.close();
    report("");
    if (action === "zoom") {
      enlarge(false);
      zoom(true);
      return;
    }
    if (["open", "copy", "download"].includes(action)) {
      exportImage(action);
      return;
    }
    if (!canEdit()) return;
    if (action === "replace") {
      choosePageImage(async (file) => {
        load(true);
        try {
          const next = await pageImageSource(file);
          const pos = getPos();
          if (
            !canEdit() ||
            pos == null ||
            editor.state.doc.nodeAt(pos)?.attrs.src !== src
          )
            return;
          patch({ src: next, crop: null, cropPng: null, alt: "" });
        } catch {
          report(imageError);
        } finally {
          load(false);
        }
      });
    } else if (action === "caption") {
      initialCaption.current = caption ?? null;
      editCaption(caption ?? "");
    } else if (action === "crop") {
      cut(true);
    } else if (action === "link" || action === "alt") {
      setSetting(action);
      edit((action === "link" ? href : alt) ?? "");
      settings.toggle("input,textarea");
    } else if (action === "align") {
      if (!alignment.open) alignment.toggle();
    } else if (alignments.some(([key]) => key === action))
      patch({ align: action });
    else block(action);
  }
  useLayoutEffect(() => {
    const dom = editor.view.dom;
    function receive(event: Event) {
      const container = figure.current;
      const pos = getPos();
      if (
        container &&
        pos != null &&
        event.target instanceof window.Node &&
        editor.view.nodeDOM(pos)?.contains(event.target)
      ) {
        event.stopPropagation();
        run((event as CustomEvent).detail.action);
      }
    }
    dom.addEventListener("page-image-command", receive, true);
    return () => dom.removeEventListener("page-image-command", receive, true);
  });
  function start(e: ReactPointerEvent<HTMLButtonElement>, side: number) {
    if (e.button !== 0 || !canEdit() || !figure.current) return;
    const length = figure.current.clientWidth;
    if (!length) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = {
      x: e.clientX,
      width,
      delta:
        (side * (align === "left" || align === "right" ? 100 : 200)) / length,
    };
  }
  function move(e: ReactPointerEvent<HTMLButtonElement>) {
    const d = drag.current;
    if (d)
      resize(
        Math.min(
          100,
          Math.max(10, Math.round(d.width + (e.clientX - d.x) * d.delta)),
        ),
      );
  }
  function finish() {
    if (drag.current && preview !== undefined) patch({ widthPct: preview });
    drag.current = undefined;
    resize(undefined);
  }
  if (!image) return <NodeViewWrapper>Imagem indisponível</NodeViewWrapper>;
  const picture = (ref: boolean) => (
    <div className="pim-picture" style={{ aspectRatio: String(ratio) }}>
      <img
        data-page-image=""
        draggable={false}
        ref={ref ? element : undefined}
        src={src}
        alt={alt}
        style={{
          width: 10000 / area[2] + "%",
          height: 10000 / area[3] + "%",
          left: (-area[0] * 100) / area[2] + "%",
          top: (-area[1] * 100) / area[3] + "%",
        }}
      />
    </div>
  );
  const term = normalize(query);
  const list = groups
    .map((rows) => rows.filter(([, name]) => normalize(name).includes(term)))
    .filter((rows) => rows.length);
  if (term) {
    const extra = more.filter(([, name]) => normalize(name).includes(term));
    if (extra.length) list.push(extra);
  }
  const AlignIcon =
    alignments.find(([key]) => key === align)?.[2] ??
    AlignHorizontalJustifyCenter;
  const option = ([action, name, Icon, key]: Action) => (
    <button
      key={action}
      type="button"
      className="library-popover-option"
      data-popover-option=""
      onClick={() => run(action)}
    >
      <Icon />
      <span>{name}</span>
      {key && (
        <kbd>
          {key === "Espaço"
            ? key
            : mod() + (mod() === "Ctrl+" ? key.replace("⌥", "Alt+") : key)}
        </kbd>
      )}
    </button>
  );
  const active =
    selected ||
    selectedImage ||
    pop.open ||
    alignment.open ||
    settings.open ||
    preview !== undefined;
  const visibleLink = validImageHref(href);
  return (
    <NodeViewWrapper contentEditable={false} className="page-image">
      <figure
        ref={figure}
        data-image-id={imageId || undefined}
        data-active={active || undefined}
        data-editable={editable || undefined}
        onKeyDown={(e) => {
          if (
            e.target instanceof HTMLElement &&
            e.target.closest("input,textarea,[popover],dialog,.pim-crop")
          )
            return;
          if (e.key === "Escape") {
            activate(false);
            editor.view.focus();
          }
          if (e.key === " " && e.target === frame.current) {
            e.preventDefault();
            run("zoom");
          }
          if (e.metaKey || e.ctrlKey) {
            if (e.key.toLowerCase() === "k") {
              e.preventDefault();
              run("link");
            }
            if (e.altKey && e.code === "KeyM") {
              e.preventDefault();
              e.stopPropagation();
              run("caption");
            }
          }
        }}
      >
        <div
          className="pim-box"
          data-align={align ?? "center"}
          style={{ width: width + "%" }}
        >
          {cropping && editable ? (
            <ImageCropControl
              src={src}
              original={area}
              alt={alt}
              ratio={image.width / image.height}
              cancel={() => cut(false)}
              save={saveCrop}
            />
          ) : (
            <div
              className="pim-frame"
              ref={frame}
              tabIndex={0}
              role="group"
              aria-label={alt || "Imagem"}
              onClick={(e) => {
                if (
                  (e.target as Element).closest(
                    "a,button,input,textarea,[popover]",
                  )
                )
                  return;
                activate(true);
                frame.current?.focus({ preventScroll: true });
              }}
              onDoubleClick={(e) => {
                if (
                  !(e.target as Element).closest(
                    "a,button,input,textarea,[popover]",
                  )
                )
                  run("zoom");
              }}
            >
              {visibleLink && !editable ? (
                <a href={href} target="_blank" rel="noreferrer">
                  {picture(true)}
                </a>
              ) : (
                picture(true)
              )}
              {editable &&
                [-1, 1].map((side) => (
                  <button
                    type="button"
                    key={side}
                    role="slider"
                    className="pim-resize"
                    data-side={side}
                    aria-label={
                      side < 0
                        ? "Redimensionar pela esquerda"
                        : "Redimensionar pela direita"
                    }
                    aria-valuenow={width}
                    aria-valuemin={10}
                    aria-valuemax={100}
                    aria-valuetext={width + "%"}
                    onKeyDown={(e) => {
                      if (
                        !["ArrowLeft", "ArrowRight", "End", "Home"].includes(
                          e.key,
                        )
                      )
                        return;
                      e.preventDefault();
                      patch({
                        widthPct:
                          e.key === "Home"
                            ? 10
                            : e.key === "End"
                              ? 100
                              : Math.max(
                                  10,
                                  Math.min(
                                    100,
                                    width +
                                      (e.key === "ArrowRight" ? side : -side) *
                                        (e.shiftKey ? 10 : 1),
                                  ),
                                ),
                      });
                    }}
                    onPointerDown={(e) => start(e, side)}
                    onPointerMove={move}
                    onPointerUp={finish}
                    onLostPointerCapture={() => {
                      drag.current = undefined;
                      resize(undefined);
                    }}
                  />
                ))}
              {preview !== undefined && <output>{preview}%</output>}
              <div
                className="pim-bar"
                role="toolbar"
                aria-label="Ações da imagem"
              >
                {editable && (
                  <>
                    <button
                      type="button"
                      aria-label="Perguntar à IA"
                      title="Perguntar à IA"
                      onClick={() => run("ai")}
                    >
                      <Sparkles />
                      <span>IA</span>
                    </button>
                    <button
                      type="button"
                      aria-label="Comentar imagem"
                      title="Comentar imagem"
                      onClick={() => run("comment")}
                    >
                      <MessageSquareText />
                    </button>
                    <button
                      type="button"
                      aria-label="Alinhar imagem"
                      title="Alinhar imagem"
                      ref={alignment.trigger}
                      aria-expanded={alignment.open}
                      aria-haspopup="dialog"
                      onClick={() => run("align")}
                    >
                      <AlignIcon />
                    </button>
                    <button
                      type="button"
                      aria-label="Cortar imagem"
                      title="Cortar imagem"
                      onClick={() => run("crop")}
                    >
                      <Crop />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  aria-label="Tela cheia"
                  title="Tela cheia"
                  onClick={() => run("zoom")}
                >
                  <ZoomIn />
                </button>
                <button
                  type="button"
                  aria-label="Baixar imagem"
                  title="Baixar imagem"
                  onClick={() => run("download")}
                >
                  <Download />
                </button>
                {editable && (
                  <button
                    type="button"
                    aria-label="Opções da imagem"
                    title="Opções da imagem"
                    ref={(button) => {
                      pop.trigger.current = button;
                      settings.trigger.current = button;
                    }}
                    aria-expanded={pop.open}
                    aria-haspopup="dialog"
                    onClick={() => run("menu")}
                  >
                    <Ellipsis />
                  </button>
                )}
              </div>
              {visibleLink && editable && (
                <a
                  className="pim-link"
                  href={href}
                  aria-label="Abrir link da imagem"
                  title={href}
                  target="_blank"
                  rel="noreferrer"
                >
                  <Link2 />
                </a>
              )}

              <div
                popover="auto"
                role="dialog"
                aria-label="Alinhar imagem"
                className="library-popover pim-align"
                ref={alignment.panel}
                onToggle={alignment.sync}
                onKeyDown={alignment.navigate}
              >
                {alignment.open &&
                  alignments.map(([key, name, Icon]) => (
                    <button
                      key={key}
                      type="button"
                      aria-label={name}
                      title={name}
                      data-popover-option=""
                      aria-pressed={key === (align ?? "center")}
                      onClick={() => run(key)}
                    >
                      <Icon />
                    </button>
                  ))}
              </div>
              <div
                popover="auto"
                role="dialog"
                aria-label="Opções da imagem"
                className="library-popover pim-menu"
                ref={pop.panel}
                onToggle={pop.sync}
                onKeyDown={(e) => {
                  if (
                    e.key === "Enter" &&
                    e.target instanceof HTMLElement &&
                    e.target.tagName === "INPUT"
                  ) {
                    e.preventDefault();
                    e.currentTarget
                      .querySelector<HTMLButtonElement>(
                        "button[data-popover-option]",
                      )
                      ?.click();
                  } else pop.navigate(e);
                }}
              >
                {pop.open && (
                  <>
                    <input
                      value={query}
                      aria-label="Buscar ações da imagem"
                      placeholder="Buscar ações…"
                      onChange={(e) => search(e.target.value)}
                    />
                    <strong>Imagem</strong>
                    {list.map((rows, i) => (
                      <div className="pim-group" key={i}>
                        {rows.map((entry) =>
                          entry[0] !== "more" ? (
                            option(entry)
                          ) : (
                            <div
                              key="more"
                              className="pim-more"
                              onPointerLeave={cancelSubmenu}
                              onPointerEnter={(e) => {
                                if (
                                  e.pointerType === "mouse" &&
                                  !sub.open &&
                                  !term
                                ) {
                                  cancelSubmenu();
                                  submenuTimer.current = setTimeout(
                                    () => sub.toggle(),
                                    200,
                                  );
                                }
                              }}
                            >
                              <button
                                ref={sub.trigger}
                                type="button"
                                aria-haspopup="dialog"
                                aria-expanded={sub.open}
                                className="library-popover-option"
                                data-popover-option=""
                                onClick={() => {
                                  cancelSubmenu();
                                  run("more");
                                }}
                              >
                                <Ellipsis />
                                <span>Mais opções</span>
                                <ChevronRight />
                              </button>
                              <div
                                ref={sub.panel}
                                popover="auto"
                                role="dialog"
                                aria-label="Mais opções da imagem"
                                className="library-popover pim-menu pim-sub"
                                onToggle={sub.sync}
                                onKeyDown={sub.navigate}
                              >
                                {sub.open && more.map(option)}
                              </div>
                            </div>
                          ),
                        )}
                      </div>
                    ))}
                    {!list.length && <small>Nenhuma ação encontrada.</small>}
                  </>
                )}
              </div>
              <div
                popover="auto"
                role="dialog"
                aria-label={
                  setting === "link" ? "Link da imagem" : "Texto alternativo"
                }
                className="library-popover pim-setting"
                ref={settings.panel}
                onToggle={settings.sync}
                onKeyDown={settings.navigate}
              >
                {settings.open && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const value = draft.trim();
                      if (setting === "link" && value && !validImageHref(value))
                        return;
                      patch(
                        setting === "link"
                          ? { href: value || null }
                          : { alt: value },
                      );
                      settings.close();
                    }}
                  >
                    <label>
                      {setting === "link"
                        ? "Link da imagem"
                        : "Texto alternativo"}
                      {setting === "link" ? (
                        <input
                          type="url"
                          spellCheck={false}
                          placeholder="https://"
                          maxLength={2000}
                          value={draft}
                          onChange={(e) => edit(e.target.value)}
                        />
                      ) : (
                        <textarea
                          rows={3}
                          value={draft}
                          placeholder="Descreva a imagem para quem não pode vê-la."
                          maxLength={240}
                          onChange={(e) => edit(e.target.value)}
                        />
                      )}
                    </label>
                    {setting === "link" &&
                      draft.trim() &&
                      !validImageHref(draft.trim()) && (
                        <small>Use um endereço HTTP ou HTTPS válido.</small>
                      )}
                    <div>
                      <button type="button" onClick={settings.close}>
                        Cancelar
                      </button>
                      <button
                        type="submit"
                        disabled={
                          setting === "link" &&
                          !!draft.trim() &&
                          !validImageHref(draft.trim())
                        }
                      >
                        <Check />
                        Salvar
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </div>
          )}
          {(caption || captionDraft !== undefined) && (
            <figcaption>
              {captionDraft !== undefined && editable ? (
                <textarea
                  ref={label}
                  rows={1}
                  value={captionDraft}
                  maxLength={1000}
                  aria-label="Legenda da imagem"
                  placeholder="Escreva uma legenda…"
                  onChange={(e) => editCaption(e.target.value)}
                  onBlur={finishCaption}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      e.preventDefault();
                      editCaption(undefined);
                    }
                    if (
                      e.key === "Enter" &&
                      !e.shiftKey &&
                      !e.nativeEvent.isComposing
                    ) {
                      e.preventDefault();
                      finishCaption();
                    }
                  }}
                />
              ) : editable ? (
                <button type="button" onClick={() => run("caption")}>
                  {caption}
                </button>
              ) : (
                caption
              )}
            </figcaption>
          )}
          {(loading || error) && (
            <output role="status">
              {loading ? "Preparando imagem…" : error}
            </output>
          )}
        </div>
        {large && (
          <dialog
            className="pim-viewer"
            ref={viewer}
            aria-label="Imagem em tela cheia"
            onClose={() => {
              zoom(false);
              frame.current?.focus({ preventScroll: true });
            }}
          >
            <div className="pim-viewer-bar">
              <button
                type="button"
                title={original ? "Ajustar" : "Ampliar"}
                aria-label={original ? "Ajustar" : "Ampliar"}
                onClick={() => enlarge(!original)}
              >
                {original ? <ZoomOut /> : <ZoomIn />}
              </button>
              <button
                type="button"
                title="Baixar"
                aria-label="Baixar"
                onClick={() => run("download")}
              >
                <Download />
              </button>
              <button
                type="button"
                title="Fechar"
                aria-label="Fechar"
                onClick={() => viewer.current?.close()}
              >
                <X />
              </button>
            </div>
            <div
              className="pim-canvas"
              onClick={(e) => {
                if (e.target === e.currentTarget) viewer.current?.close();
              }}
            >
              <div
                style={{
                  width: original
                    ? "max(" +
                      Math.round((image.width * area[2]) / 100) +
                      "px, min(180vw, " +
                      ratio * 160 +
                      "dvh))"
                    : "min(94vw, " + ratio * 80 + "dvh)",
                }}
              >
                {picture(false)}
              </div>
            </div>
            {caption && <div className="pim-viewer-caption">{caption}</div>}
          </dialog>
        )}
      </figure>
    </NodeViewWrapper>
  );
}
