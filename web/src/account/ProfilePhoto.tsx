import { useEffect, useRef, useState } from "react";
import { request, RequestError } from "../api";
import { useLocalization, formatError } from "../localization";
import { PersonAvatar, PHOTO_CHANGED } from "../PersonAvatar";
import { Button, Notice } from "../ui";
import { photoTranslator } from "./photo-messages";

type Photo = { state: "EMPTY" | "ACTIVE" | "DELETED"; version: number };
export type PhotoSummary = { ready: boolean; photo: Photo };
const maxBytes = 2 * 1024 * 1024;
const allowed = ["image/png", "image/jpeg", "image/webp"];

export function squareCrop(width: number, height: number, position: number) {
  const side = Math.min(width, height);
  return { x: Math.round((width - side) * position / 100), y: Math.round((height - side) * position / 100), width: side, height: side };
}

export function ProfilePhoto({ name, summary, onChanged, disabled }: {
  name: string; summary: PhotoSummary; onChanged: (photo: Photo) => void; disabled: boolean;
}) {
  const { locale, t } = useLocalization();
  const label = photoTranslator(locale);
  const [draft, setDraft] = useState<{ file: File; url: string }>();
  const [size, setSize] = useState<{ width: number; height: number }>();
  const [position, setPosition] = useState(50);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const attempt = useRef<{ signature: string; key: string } | undefined>(undefined);
  const active = useRef<AbortController | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const photo = summary.photo;
  const crop = size && squareCrop(size.width, size.height, position);
  useEffect(() => () => { if (draft) URL.revokeObjectURL(draft.url); }, [draft]);
  useEffect(() => () => active.current?.abort(), []);

  function select(file?: File) {
    setDraft(undefined);
    setSize(undefined);
    setPosition(50);
    setError("");
    setSaved(false);
    attempt.current = undefined;
    if (!file) {
      if (fileInput.current) fileInput.current.value = "";
      return;
    }
    if (!allowed.includes(file.type) || file.size < 1 || file.size > maxBytes) {
      if (fileInput.current) fileInput.current.value = "";
      setError(label("invalidFile"));
      return;
    }
    setDraft({ file, url: URL.createObjectURL(file) });
  }

  async function mutate(remove: boolean) {
    if (active.current || (!remove && (!draft || !crop))) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setError("");
    setSaved(false);
    const signature = JSON.stringify([photo.version, remove, crop]);
    if (attempt.current?.signature !== signature) attempt.current = { signature, key: crypto.randomUUID() };
    try {
      let body;
      if (!remove && draft && crop) {
        const base64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result).split(",", 2)[1]);
          reader.onerror = reject;
          reader.readAsDataURL(draft.file);
        });
        body = { base64, crop };
      }
      const result = await request<{ media: Photo }>("/account/media/photo", {
        method: remove ? "DELETE" : "POST", body, version: photo.version, key: attempt.current.key, signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      select();
      onChanged(result.data.media);
      setSaved(true);
      window.dispatchEvent(new Event(PHOTO_CHANGED));
    } catch (cause) {
      if (controller.signal.aborted) return;
      if (cause instanceof RequestError && cause.code === "VERSION_CONFLICT") {
        const current = await request<PhotoSummary>("/account/media", { signal: controller.signal }).catch(() => null);
        if (controller.signal.aborted) return;
        if (current) {
          onChanged(current.data.photo);
          window.dispatchEvent(new Event(PHOTO_CHANGED));
        }
      }
      setError(formatError(cause, locale));
    } finally {
      active.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return <section className="account-section edit-form account-photo">
    <h2>{label("title")}</h2>
    <PersonAvatar className="mare-member-avatar large" own name={name} version={photo.version}/>
    {!summary.ready ? <p>{label("unavailable")}</p> : <>
      <label className="field">{photo.state === "ACTIVE" ? label("replace") : label("choose")}
        <input ref={fileInput} type="file" accept={allowed.join(",")} disabled={disabled || busy}
          onChange={event => select(event.currentTarget.files?.[0])}/>
        <small>PNG, JPEG, WebP · 2 MB</small>
      </label>
      {draft && <>
        <div className="account-photo-preview">
          <img src={draft.url} alt={label("preview")}
            style={{ objectPosition: `${position}% ${position}%` }}
            onLoad={event => {
              const { naturalWidth: width, naturalHeight: height } = event.currentTarget;
              if (!width || !height || width * height > 24_000_000) {
                select();
                setError(label("dimensions"));
              } else setSize({ width, height });
            }} onError={() => {
              select();
              setError(label("invalidImage"));
            }}/>
        </div>
        {size && size.width !== size.height && <label className="field">{label("cropPosition")}
          <input type="range" min={0} max={100} value={position} disabled={busy} onChange={event => setPosition(Number(event.target.value))}/>
        </label>}
      </>}
      <div className="form-actions">
        {draft && <><Button disabled={busy} onClick={() => select()}>{t("common.cancel")}</Button>
          <Button className="primary" disabled={disabled || busy || !crop} onClick={() => void mutate(false)}>{label("save")}</Button></>}
        {!draft && photo.state === "ACTIVE" && <Button disabled={disabled || busy} onClick={() => void mutate(true)}>{label("remove")}</Button>}
      </div>
    </>}
    {busy && <p role="status">{label("saving")}</p>}
    {saved && <p role="status">{label("saved")}</p>}
    {error && <Notice>{error}</Notice>}
  </section>;
}
