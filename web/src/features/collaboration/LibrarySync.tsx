import { availableOnly, reserveLinks, restoreLinks } from "./LibraryRecovery";
import { useEffect, useRef, useState } from "react";
import type { FeatureContext } from "../../feature-contract";
import { service } from "./model";
import type { Layout } from "./LibraryShelves";
import { Cloud, CloudAlert } from "lucide-react";

type Snapshot = {
  available: boolean;
  visibility: string;
  version: number;
  layout: Layout | null;
};
type Mode =
  | "revoked"
  | "pending"
  | "local"
  | "offer"
  | "cloud"
  | "writing"
  | "conflict"
  | "failed";

export function keepBoth(account: Layout, local: Layout): Layout {
  const books = [...account.books];
  let active = account.active;
  for (const book of local.books) {
    const other = account.books.find((b) => b.id === book.id);
    const changed = other && canonical(other) !== canonical(book);
    const id = changed ? crypto.randomUUID() : book.id;
    if (book.id === local.active) active = id;
    if (other && !changed) continue;
    const sectionIds = new Map(
      book.sections.map((s) => [s.id, crypto.randomUUID()]),
    );
    books.push({
      ...book,
      id,
      label: changed
        ? book.label.slice(0, 50).replace(/[\uD800-\uDBFF]$/, "") + " · cópia"
        : book.label,
      sections: book.sections.map((s) => ({
        ...s,
        id: sectionIds.get(s.id)!,
        ...(s.parentId ? { parentId: sectionIds.get(s.parentId) } : {}),
      })),
    });
  }
  return { books, active, compact: local.compact };
}

// JSONB may reorder keys. Array order, especially shortcut order, is significant.
function canonical(layout: Layout | Layout["books"][number]) {
  return JSON.stringify(layout, [
    "active",
    "compact",
    "books",
    "id",
    "label",
    "sections",
    "parentId",
    "color",
    "folded",
    "favorite",
    "links",
    "icon",
  ]);
}

export function useLibrarySync(
  context: FeatureContext | undefined,
  scope: string,
  circle: string | null,
  apply: (value: Layout) => void,
  load: (key: string) => Layout,
  root: React.RefObject<HTMLDivElement | null>,
) {
  // Preserve the target book and focus while a section or library has unsent text.
  function editing() {
    const element = root.current;
    return (
      !!element &&
      (element.querySelector(".ls-rename") !== null ||
        Array.from(
          element.querySelectorAll<HTMLInputElement>("dialog[open] form input"),
        ).some((input) => input.value !== ""))
    );
  }
  const path = "/library-layout/" + (circle || "all");
  const [mode, display] = useState<Mode>("local");
  const modeRef = useRef<Mode>("local");
  const [resolved, resolve] = useState(!context);
  const version = useRef(0);
  const draft = useRef<Layout | null>(null);
  const current = useRef<AbortController | null>(null);
  const account = useRef<Snapshot | null>(null);
  const api = useRef(context);
  api.current = context;
  const reload = useRef<() => Promise<void>>(async () => {});
  const announce = (value: Mode) => {
    modeRef.current = value;
    display(value);
  };
  function lostAccess(error: unknown) {
    return [
      "RESOURCE_NOT_FOUND",
      "MODULE_DISABLED",
      "UNAUTHENTICATED",
      "ACTION_DENIED",
      "CREDENTIAL_SCOPE_DENIED",
    ].includes((error as { code?: string })?.code ?? "");
  }
  function revoke() {
    current.current?.abort();
    account.current = null;
    announce("revoked");
  }
  const baseKey = scope + ":base-version";
  function pending() {
    try {
      const layout =
        draft.current ??
        (localStorage.getItem(scope) !== null ? load(scope) : null);
      return { layout, version: localStorage.getItem(baseKey) };
    } catch {
      return { layout: draft.current, version: null };
    }
  }
  useEffect(() => {
    if (!context) return;
    function sync(e: StorageEvent) {
      if (e.key === scope + ":saved" || e.key === null) void read();
    }
    async function read() {
      if (!api.current || modeRef.current === "writing") return;
      current.current?.abort();
      const req = (current.current = new AbortController());
      try {
        const value = await service(api.current).get<Snapshot>(
          path,
          req.signal,
        );
        if (req.signal.aborted || !value.available) return;
        if (
          account.current &&
          editing() &&
          (modeRef.current === "cloud" || modeRef.current === "offer")
        )
          return;
        account.current = value;
        if (!value.layout) {
          announce("offer");
          return;
        }
        const copy = pending();
        if (copy.layout) {
          if (canonical(copy.layout) !== canonical(value.layout)) {
            apply(copy.layout);
            announce(
              copy.version === value.version + "." + value.visibility
                ? "pending"
                : "conflict",
            );
            return;
          }
          draft.current = null;
          try {
            if (localStorage.getItem(scope) === JSON.stringify(copy.layout)) {
              localStorage.removeItem(scope);
              localStorage.removeItem(baseKey);
            }
          } catch {}
        }
        version.current = value.version;
        apply(value.layout);
        announce("cloud");
      } catch (error) {
        if (req.signal.aborted) return;
        if (
          lostAccess(error) &&
          (account.current ||
            (error as { code?: string }).code !== "RESOURCE_NOT_FOUND")
        )
          revoke();
        else if (account.current) announce("failed");
      } finally {
        if (!req.signal.aborted) resolve(true);
      }
    }
    reload.current = read;
    void read();
    window.addEventListener("storage", sync);
    window.addEventListener("online", read);
    window.addEventListener("focus", read);
    return () => {
      current.current?.abort();
      window.removeEventListener("storage", sync);
      window.removeEventListener("online", read);
      window.removeEventListener("focus", read);
    };
  }, [scope, path, !!context, apply, load]);
  useEffect(() => {
    if (!context || (mode !== "cloud" && mode !== "offer")) return;
    let stopped = false;
    let request: AbortController | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let delay = 1000;
    async function watch() {
      if (
        stopped ||
        document.hidden ||
        !api.current ||
        !account.current ||
        request
      )
        return;
      const ctrl = (request = new AbortController());
      let next = 200;
      try {
        const result = await service(api.current).get<{ changed: boolean }>(
          path + "/changes?since=" + account.current.version,
          ctrl.signal,
        );
        if (ctrl.signal.aborted) return;
        if (result.changed) {
          if (editing()) {
            // Wait locally for confirmation or cancellation. Never pull on each keystroke.
            const resume = () => {
              if (stopped || document.hidden || ctrl.signal.aborted) return;
              if (editing()) timer = setTimeout(resume, 500);
              else void watch();
            };
            timer = setTimeout(resume, 500);
            next = 0;
          } else await reload.current();
        }
        delay = 1000;
      } catch (error) {
        if (ctrl.signal.aborted) return;
        if (lostAccess(error)) {
          ctrl.abort();
          revoke();
          return;
        }
        next = delay;
        delay = Math.min(delay * 2, 30000);
      } finally {
        if (request === ctrl) request = undefined;
        if (next && !stopped && !ctrl.signal.aborted && !document.hidden)
          timer = setTimeout(watch, next);
      }
    }
    function visibility() {
      clearTimeout(timer);
      request?.abort();
      request = undefined;
      if (!document.hidden) void watch();
    }
    document.addEventListener("visibilitychange", visibility);
    void watch();
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", visibility);
      clearTimeout(timer);
      request?.abort();
    };
  }, [scope, path, !!context, mode]);
  async function write(layout: Layout, expected: number) {
    if (!api.current || modeRef.current === "writing") return;
    current.current?.abort();
    const req = (current.current = new AbortController());
    try {
      localStorage.setItem(
        baseKey,
        expected + "." + account.current?.visibility,
      );
    } catch {}
    announce("writing");
    try {
      const { data } = await api.current.api<{
        version: number;
        visibility: string;
      }>(
        "/organizations/" +
          api.current.organizationId +
          "/collaboration" +
          path,
        {
          method: "POST",
          body: {
            version: expected,
            layout,
            visibility: account.current?.visibility,
          },
          signal: req.signal,
        },
      );
      if (req.signal.aborted) return;
      if (data.version !== expected + 1) throw Error("Unconfirmed layout");
      version.current = data.version;
      account.current = {
        available: true,
        visibility: data.visibility,
        version: data.version,
        layout,
      };
      announce("cloud");
      if (draft.current && draft.current !== layout) {
        void write(draft.current, data.version);
        return;
      }
      draft.current = null;
      apply(layout);
      try {
        const raw = localStorage.getItem(scope);
        if (raw === JSON.stringify(layout)) {
          localStorage.removeItem(scope);
          localStorage.removeItem(baseKey);
        }
        localStorage.setItem(scope + ":saved", crypto.randomUUID());
      } catch {}
    } catch (error) {
      if (req.signal.aborted) return;
      // A missing shortcut on POST is not itself a revocation of the library.
      if (
        lostAccess(error) &&
        (error as { code?: string }).code !== "RESOURCE_NOT_FOUND"
      ) {
        revoke();
        return;
      }
      announce("failed");
      if ((error as { code?: string }).code === "VERSION_CONFLICT")
        reload.current();
    }
  }
  function edit(next: Layout) {
    if (!context) return;
    if (modeRef.current === "cloud" || modeRef.current === "writing") {
      draft.current = next;
      void write(next, version.current);
    } else if (
      modeRef.current === "failed" ||
      modeRef.current === "pending" ||
      modeRef.current === "conflict"
    )
      draft.current = next;
  }
  const reserveKey = scope + ":unavailable";
  const [storageFailure, storageError] = useState(false);
  function controls(layout: Layout, rooms: { has(id: string): boolean }) {
    if (mode === "local") return null;
    const remote = account.current;
    let saved: Layout | null = null;
    try {
      if (localStorage.getItem(reserveKey)) saved = load(reserveKey);
    } catch {}
    const recovered =
      mode === "cloud" && saved ? restoreLinks(layout, saved, rooms) : null;
    const missing =
      ["offer", "pending", "conflict"].includes(mode) &&
      layout.books.some((b) =>
        b.sections.some((s) => s.links.some((l) => !rooms.has(l.id))),
      );
    function submit(next: Layout, expected: number) {
      if (missing) {
        try {
          const backup = reserveLinks(next, rooms, saved);
          next = availableOnly(next, rooms);
          localStorage.setItem(reserveKey, JSON.stringify(backup));
          localStorage.setItem(scope, JSON.stringify(next));
          storageError(false);
        } catch {
          storageError(true);
          return;
        }
      } else {
        try {
          localStorage.setItem(scope, JSON.stringify(next));
        } catch {}
      }
      draft.current = next;
      apply(next);
      void write(next, expected);
    }
    if (missing && remote) {
      return (
        <div className="ls-cloud" data-mode="pending" role="status">
          <CloudAlert size={16} />
          <span>
            {storageFailure
              ? "Não foi possível guardar os atalhos indisponíveis. Nada foi enviado."
              : "Alguns atalhos estão indisponíveis. Guarde-os neste navegador para recuperar quando o acesso voltar. " +
                (mode === "conflict"
                  ? "As bibliotecas divergentes serão copiadas."
                  : "")}
          </span>
          <button
            type="button"
            onClick={() =>
              submit(
                mode === "conflict" && remote.layout
                  ? keepBoth(remote.layout, layout)
                  : layout,
                remote.version,
              )
            }
          >
            Enviar só os disponíveis
          </button>
        </div>
      );
    }
    return (
      <div className="ls-cloud" role="status" data-mode={mode}>
        {mode === "failed" || mode === "conflict" ? (
          <CloudAlert size={16} />
        ) : (
          <Cloud size={16} />
        )}
        {mode === "offer" ? (
          <button
            type="button"
            onClick={() => {
              draft.current = layout;
              void write(layout, 0);
            }}
          >
            Salvar bibliotecas na conta
          </button>
        ) : mode === "pending" ? (
          <>
            <span>
              Alterações salvas neste navegador. Falta enviar para a conta.
            </span>
            <button
              type="button"
              onClick={() => {
                draft.current = layout;
                void write(layout, remote!.version);
              }}
            >
              Enviar alterações
            </button>
          </>
        ) : mode === "cloud" ? (
          <>
            <span>Bibliotecas salvas na sua conta</span>
            {saved &&
              (recovered ? (
                <button
                  type="button"
                  onClick={() => {
                    try {
                      localStorage.setItem(scope, JSON.stringify(recovered));
                      if (
                        localStorage.getItem(reserveKey) ===
                        JSON.stringify(saved)
                      )
                        localStorage.removeItem(reserveKey);
                    } catch {
                      storageError(true);
                      return;
                    }
                    storageError(false);
                    submit(recovered, version.current);
                  }}
                >
                  Recuperar atalhos
                </button>
              ) : (
                <span>Atalhos indisponíveis guardados neste navegador.</span>
              ))}
            {storageFailure && (
              <span>O navegador não conseguiu guardar a recuperação.</span>
            )}
          </>
        ) : mode === "writing" ? (
          <span>Salvando bibliotecas…</span>
        ) : mode === "failed" ? (
          <>
            <span>Não foi possível sincronizar.</span>
            <button type="button" onClick={() => reload.current()}>
              Consultar novamente
            </button>
          </>
        ) : (
          <>
            <span>
              A biblioteca mudou em outra sessão. Seus atalhos locais ficarão em
              uma cópia separada.
            </span>
            <button
              type="button"
              onClick={() => {
                if (!remote?.layout) return;
                submit(keepBoth(remote.layout, layout), remote.version);
              }}
            >
              Manter as duas versões
            </button>
          </>
        )}
      </div>
    );
  }
  return { mode, edit, controls, resolved };
}
