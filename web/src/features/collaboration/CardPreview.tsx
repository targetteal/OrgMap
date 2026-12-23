import {
  useContext,
  useEffect,
  useState,
  useRef,
  type CSSProperties,
} from "react";
import type { Column } from "./ViewEngine";
import type { Row, Field } from "./CollectionData";
import { RecordContext } from "./RecordContext";
import { useGalleryRecordCover } from "./GalleryRecordCover";
export function cardTint(column: Column | undefined, row: Row) {
  const raw = column?.raw(row);
  if (!raw) return {};
  const palette = [
    "#34877a",
    "#b16c24",
    "#8654af",
    "#376fae",
    "#b55256",
    "#708239",
  ];
  const index =
    column?.options?.findIndex((o) => o.id === raw.split(",")[0]) ?? -1;
  if (index < 0) return {};
  return {
    "data-tinted": "true",
    style: { "--card-color": palette[index % palette.length] } as CSSProperties,
  };
}
export function AttachmentPreview({
  row,
  field,
  resource,
}: {
  row: Row;
  field: Field;
  resource?: string;
}) {
  const context = useContext(RecordContext)?.context;
  const ids = row.cells[field.id];
  const key = [
    context?.organizationId,
    context?.bootstrap.membership.id,
    context?.bootstrap.authorizationRevision,
    resource,
    ids,
  ].join(":");
  const [image, set] = useState<{ key: string; url: string }>();
  const anchor = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (
      !ids ||
      !context ||
      !resource ||
      !anchor.current ||
      context.bootstrap.modules.platform === false
    )
      return;
    const controller = new AbortController(),
      signal = controller.signal;
    const base = "/organizations/" + context.organizationId + "/platform";
    let url = "";
    async function fetchImage() {
      const files = await context!.api<{
        items: { id: string; name: string }[];
      }>(
        base +
          "/resources/collection-record/" +
          resource +
          "/files?ids=" +
          encodeURIComponent(ids),
        { signal },
      );
      const file = files.data.items.find(
        (f) =>
          /\.(png|jpe?g|webp|gif)$/i.test(f.name) &&
          ids.split(",").includes(f.id),
      );
      if (signal.aborted || !file) return;
      const { data } = await context!.api<{ base64: string }>(
        base + "/files/" + file.id + "/download",
        { signal },
      );
      if (signal.aborted) return;
      const type = file.name
        .split(".")
        .at(-1)!
        .toLowerCase()
        .replace(/^jpg$/, "jpeg");
      url = URL.createObjectURL(
        new Blob([Uint8Array.from(atob(data.base64), (s) => s.charCodeAt(0))], {
          type: "image/" + type,
        }),
      );
      set({ key, url });
    }
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          io.disconnect();
          void fetchImage().catch(() => {});
        }
      },
      { rootMargin: "150px" },
    );
    io.observe(anchor.current);
    return () => {
      io.disconnect();
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [key]);
  return (
    <span ref={anchor} className="vq-file">
      {image?.key === key && <img alt="" src={image.url} />}
    </span>
  );
}
export function BoardPreview({
  row,
  cover,
  field,
  resource,
  text,
}: {
  text?: string;
  row: Row;
  cover: string;
  field?: Field;
  resource?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const preview = useGalleryRecordCover(
    ref,
    row,
    cover === "page" || cover === "content",
    cover === "content",
  );
  if (field?.spec?.kind === "files")
    return <AttachmentPreview {...{ row, field, resource }} />;
  if (text) return <span className="vq-excerpt">{text}</span>;
  return (
    <span ref={ref}>
      {preview?.excerpt ? (
        <span className="vq-excerpt">{preview.excerpt}</span>
      ) : preview?.cover ? (
        <span
          className="cg-page-cover"
          data-cover={
            preview.cover.startsWith("data:") ? "custom" : preview.cover
          }
          style={{
            backgroundImage: preview.cover.startsWith("data:")
              ? 'url("' + preview.cover + '")'
              : undefined,
            backgroundPosition: "center " + (preview.position ?? "50") + "%",
          }}
        />
      ) : null}
    </span>
  );
}

// The card's title is the keyboard target. Blank space and read-only metadata
// open the same item, while property controls and drag gestures stay local.
export function openCardBody(event: React.MouseEvent<HTMLElement>, open: () => void) {
  if (event.defaultPrevented || event.button !== 0) return;
  const target = event.target as Element;
  const control = target.closest("button, a, input, select, textarea, label, details, [popover], [role=button], [contenteditable=true]");
  if (control && event.currentTarget.contains(control)) return;
  const selection = window.getSelection();
  if (selection && !selection.isCollapsed && event.currentTarget.contains(selection.anchorNode)) return;
  open();
}
