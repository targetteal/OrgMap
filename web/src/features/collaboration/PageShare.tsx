import { useEffect, useRef, useState } from "react";
import * as Y from "yjs";
import { Copy, Globe2, Link2, Share2, X } from "lucide-react";
import type { FeatureContext } from "../../feature-contract";
import type { Room } from "./model";
import {
  inspectEdition,
  publicEdition,
  type Edition,
} from "./PagePublicEdition";
import "./PageShare.css";

type Row = {
  id: string;
  version: number;
  value: Edition;
  publication?: { active: boolean; token: string; slug: string };
  capabilities?: { update: boolean };
};
type Pages = { items: Row[]; capabilities: { create: boolean } };

export function PageShare({
  c,
  doc,
  room,
  saved,
}: {
  c: FeatureContext;
  doc: Y.Doc;
  room: Room;
  saved: boolean;
}) {
  const modal = useRef<HTMLDialogElement>(null);
  const [row, select] = useState<Row>();
  const [slugId, bind] = useState("");
  const [info, describe] = useState<ReturnType<typeof inspectEdition>>();
  const edition = info?.edition;
  const [web, showWeb] = useState(false);
  const [managed, manage] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, say] = useState("");
  const [url, link] = useState("");
  const [revoking, askRevoke] = useState(false);
  const revokeTrigger = useRef<HTMLButtonElement>(null);
  const [comparison, compare] = useState("");
  useEffect(() => {
    compare("");
    if (!url || !web || !edition) return;
    const request = new AbortController();
    const token = new URL(url).pathname.split("/")[3];
    const timer = window.setTimeout(() => {
      void fetch("/api/v1/public/pages/" + encodeURIComponent(token), {
        credentials: "omit",
        cache: "no-store",
        signal: request.signal,
      })
        .then(async (response) => {
          if (!response.ok) throw Error();
          const { data: live }: { data: Edition } = await response.json();
          const same =
            live.title === edition.title &&
            live.slug === edition.slug &&
            live.sections.length === edition.sections.length &&
            live.sections.every(
              (s, i) =>
                s.heading === edition.sections[i].heading &&
                s.text === edition.sections[i].text &&
                s.link === null,
            );
          if (!request.signal.aborted)
            compare(
              same
                ? "Esta cópia já está na web."
                : "A prévia é diferente da versão pública.",
            );
        })
        .catch(() => {
          if (!request.signal.aborted)
            compare("Não foi possível conferir a versão pública.");
        });
    }, 300);
    return () => {
      window.clearTimeout(timer);
      request.abort();
    };
  }, [web, url, edition]);
  const [ready, confirm] = useState(false);
  const base = "/organizations/" + c.organizationId + "/administration/pages";
  const local = new URL("/knowledge/" + room.id, location.origin).href;
  useEffect(() => {
    if (!web || !slugId) return;
    const check = () => {
      const next = inspectEdition(doc, room, slugId);
      if (JSON.stringify(next) === JSON.stringify(info)) return;
      confirm(false);
      describe(next);
      say("A página mudou. Revise a nova cópia antes de publicar.");
    };
    check();
    doc.on("update", check);
    return () => {
      doc.off("update", check);
    };
  }, [doc, room.title, room.personal, slugId, info, web]);
  // The room and the public edition have separate authorities. A revoked
  // publishing grant must not leave a token or consent in an open dialog.
  useEffect(() => {
    if (!managed || busy || !slugId || !modal.current?.open) return;
    let disposed = false,
      inFlight = false;
    const reset = (message: string) => {
      confirm(false);
      askRevoke(false);
      showWeb(false);
      manage(false);
      bind("");
      describe(undefined);
      link("");
      select(undefined);
      say(message);
      modal.current?.querySelector<HTMLButtonElement>("header button")?.focus();
    };
    async function checkAccess() {
      if (disposed || inFlight || document.hidden || !modal.current?.open)
        return;
      inFlight = true;
      try {
        const { data } = await c.api<Pages>(base);
        if (disposed || !modal.current?.open) return;
        const matches = data.items.filter(
          (r) => r.value.slug === slugId || r.publication?.slug === slugId,
        );
        const current = matches[0];
        if (
          matches.length > 1 ||
          (current && current.value.slug !== slugId) ||
          (current ? !current.capabilities?.update : !data.capabilities.create)
        ) {
          reset(
            "O acesso à publicação mudou. O link interno continua disponível.",
          );
        } else if (
          current?.id !== row?.id ||
          current?.version !== row?.version
        ) {
          reset(
            "A publicação mudou em outra sessão. Reabra o compartilhamento para revisar a versão atual.",
          );
        }
      } catch {
        if (!disposed && modal.current?.open)
          reset(
            "Não foi possível verificar o acesso. Reabra o compartilhamento para tentar novamente.",
          );
      } finally {
        inFlight = false;
      }
    }
    const timer = window.setInterval(checkAccess, 15000);
    document.addEventListener("visibilitychange", checkAccess);
    window.addEventListener("focus", checkAccess);
    return () => {
      disposed = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", checkAccess);
      window.removeEventListener("focus", checkAccess);
    };
  }, [managed, busy, slugId, base, c.api, row?.id, row?.version]);
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      say("Link copiado.");
    } catch {
      say("Selecione o endereço para copiar.");
    }
  }
  async function load() {
    setBusy(true);
    say("");
    askRevoke(false);
    select(undefined);
    describe(undefined);
    bind("");
    link("");
    manage(false);
    showWeb(false);
    confirm(false);
    try {
      if (room.personal) return;
      const hash = await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(room.id),
      );
      const slug =
        "base-" +
        Array.from(new Uint8Array(hash), (n) =>
          n.toString(16).padStart(2, "0"),
        ).join("");
      const { data } = await c.api<Pages>(base);
      const matches = data.items.filter(
        (r) => r.value.slug === slug || r.publication?.slug === slug,
      );
      if (matches.length > 1 || matches.some((r) => r.value.slug !== slug)) {
        say("Confira as edições vinculadas na Administração.");
        return;
      }
      const current = matches[0];
      if (!(current ? current.capabilities?.update : data.capabilities.create))
        return;
      select(current);
      manage(true);
      const inspected = inspectEdition(doc, room, slug);
      describe(inspected);
      bind(slug);
      if (current?.publication?.active)
        link(
          new URL(
            "/public/pages/" +
              current.publication.token +
              "/" +
              current.publication.slug,
            location.origin,
          ).href,
        );
    } catch {
      say("A publicação está indisponível. Confira suas permissões.");
    } finally {
      setBusy(false);
    }
  }
  async function publish() {
    if (
      !edition ||
      busy ||
      !saved ||
      !ready ||
      revoking ||
      !web ||
      room.personal
    )
      return;
    setBusy(true);
    say("");
    try {
      if (
        JSON.stringify(publicEdition(doc, room, edition.slug)) !==
        JSON.stringify(edition)
      )
        throw Error();
      const target = base + (row ? "/" + row.id : "");
      const savedEdition = (
        await c.api<Row>(target, {
          method: row ? "PUT" : "POST",
          version: row?.version,
          body: { value: edition },
        })
      ).data;
      const path = base + "/" + savedEdition.id;
      const approved = (
        await c.api<{ revision: number; snapshot: Edition }>(
          path + "/preview",
          { method: "POST", version: savedEdition.version, body: {} },
        )
      ).data;
      const current = approved.snapshot;
      if (
        current.title !== edition.title ||
        current.slug !== edition.slug ||
        current.sections.length !== edition.sections.length ||
        current.sections.some(
          (s, i) =>
            s.heading !== edition.sections[i].heading ||
            s.text !== edition.sections[i].text ||
            s.link !== null,
        )
      )
        throw Error();
      if (
        JSON.stringify(publicEdition(doc, room, edition.slug)) !==
        JSON.stringify(edition)
      )
        throw Error();
      const { data } = await c.api<{ page: Row; url: string }>(
        path + "/publish",
        {
          method: "POST",
          version: savedEdition.version,
          body: { approvedRevision: approved.revision },
        },
      );
      select(data.page);
      link(new URL(data.url, location.origin).href);
      confirm(false);
      say("Versão publicada. As próximas edições continuam internas.");
    } catch {
      await load();
      say(
        "Não foi possível confirmar a publicação. Confira a versão e o link antes de repetir.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function revoke() {
    if (!row || busy) return;
    setBusy(true);
    try {
      const { data } = await c.api<{ revoked: boolean; page: Row }>(
        base + "/" + row.id + "/unpublish",
        { method: "POST", body: {}, version: row.version },
      );
      if (!data.revoked) throw Error();
      select(data.page);
      link("");
      confirm(false);
      askRevoke(false);
      say("Link revogado.");
    } catch {
      await load();
      say(
        "Não foi possível confirmar a revogação. Confira o estado da publicação.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button
        className="ps-share"
        aria-label="Compartilhar página"
        title="Compartilhar página"
        onClick={() => {
          showWeb(false);
          modal.current?.showModal();
          void load();
        }}
      >
        <Share2 size={16} />
        <span>Compartilhar</span>
      </button>
      <dialog
        className="ps-sharing"
        ref={modal}
        aria-label="Compartilhar página"
        onClose={() => {
          manage(false);
          link("");
          select(undefined);
          describe(undefined);
          bind("");
          showWeb(false);
          confirm(false);
        }}
        onCancel={(e) => {
          if (busy) e.preventDefault();
          else if (revoking) {
            e.preventDefault();
            askRevoke(false);
            revokeTrigger.current?.focus();
          }
        }}
      >
        <header>
          <strong>Compartilhar página</strong>
          <button
            disabled={busy}
            aria-label="Fechar compartilhamento"
            onClick={() => modal.current?.close()}
          >
            <X size={18} />
          </button>
        </header>
        <div className="ps-sharing-body">
          <output aria-live="polite" role="status">
            {busy ? "Aguarde…" : notice}
          </output>
          {managed && (
            <div
              className="ps-audience"
              role="group"
              aria-label="Acesso à página"
            >
              <button
                disabled={busy}
                aria-pressed={!web}
                onClick={() => {
                  showWeb(false);
                  askRevoke(false);
                  confirm(false);
                  say("");
                }}
              >
                <Link2 size={15} />
                Interno
              </button>
              <button
                disabled={busy}
                aria-pressed={web}
                onClick={() => {
                  showWeb(true);
                  say("");
                }}
              >
                <Globe2 size={15} />
                Na web{url && <span>Ativo</span>}
              </button>
            </div>
          )}
          {!web && (
            <>
              <h3>
                <Link2 size={16} />
                Link interno
              </h3>
              <p>
                {room.personal
                  ? "Esta página é pessoal. Só você pode abri-la."
                  : "Apenas quem já tem acesso pode abrir este link."}
              </p>
              <div>
                <input
                  aria-label="Endereço interno"
                  readOnly
                  value={local}
                  onFocus={(e) => e.target.select()}
                />
                <button
                  aria-label="Copiar link interno"
                  onClick={() => copy(local)}
                >
                  <Copy size={15} />
                  Copiar
                </button>
              </div>
            </>
          )}
          {managed && web && (
            <>
              <h3>
                <Globe2 size={16} />
                {url ? "Versão pública ativa" : "Publicar na web"}
              </h3>
              {url && (
                <>
                  <div>
                    <input
                      readOnly
                      spellCheck={false}
                      aria-label="Endereço público"
                      value={url}
                      onFocus={(e) => e.target.select()}
                    />
                    <button
                      aria-label="Copiar link público"
                      onClick={() => copy(url)}
                    >
                      <Copy size={15} />
                      Copiar
                    </button>
                  </div>
                  <div>
                    <a href={url} rel="noreferrer" target="_blank">
                      Abrir versão pública
                    </a>
                    <button
                      ref={revokeTrigger}
                      disabled={busy}
                      onClick={() => {
                        askRevoke(true);
                        confirm(false);
                        say("");
                      }}
                    >
                      Revogar link
                    </button>
                  </div>
                  {revoking && (
                    <section
                      className="ps-revoke"
                      aria-label="Confirmar revogação"
                    >
                      <strong>Desativar este link?</strong>
                      <p>
                        Novas visitas serão bloqueadas. Quem já abriu a página
                        pode ter guardado uma cópia.
                      </p>
                      <div>
                        <button
                          disabled={busy}
                          autoFocus
                          onClick={() => {
                            askRevoke(false);
                            revokeTrigger.current?.focus();
                          }}
                        >
                          Cancelar
                        </button>
                        <button disabled={busy} onClick={revoke}>
                          Confirmar revogação
                        </button>
                      </div>
                    </section>
                  )}
                </>
              )}
              {!revoking && (
                <p>
                  O link é público até a revogação, mesmo se arquivar a página.
                  As versões enviadas ficam na Administração.
                </p>
              )}
              {!revoking &&
                (edition ? (
                  <>
                    <p>
                      Só o texto abaixo será publicado. Propriedades,
                      comentários, anexos, HTML e blocos vinculados ficam de
                      fora.
                    </p>
                    {url && comparison && (
                      <p role="status" className="ps-comparison">
                        {comparison}
                      </p>
                    )}
                    <div className="ps-summary">
                      <strong>
                        {edition.sections.length === 1
                          ? "1 seção"
                          : edition.sections.length + " seções"}
                      </strong>
                      {!!info?.omitted && (
                        <span>
                          {info.omitted === 1
                            ? "1 bloco ou referência omitido"
                            : info.omitted + " blocos ou referências omitidos"}
                        </span>
                      )}
                    </div>
                    <article tabIndex={0} aria-label="Prévia pública">
                      <h2>{edition.title}</h2>
                      {edition.sections.map((section, i) => (
                        <section key={i}>
                          <h3>{section.heading}</h3>
                          <p>{section.text}</p>
                        </section>
                      ))}
                    </article>
                    <label>
                      <input
                        type="checkbox"
                        checked={ready}
                        onChange={(e) => confirm(e.target.checked)}
                      />
                      {url
                        ? "Revisei a cópia e autorizo a troca. O link anterior deixará de funcionar."
                        : "Revisei esta cópia e autorizo o acesso público."}
                    </label>
                    <button
                      className="ps-publish"
                      disabled={busy || !ready || !saved}
                      onClick={publish}
                    >
                      {url
                        ? "Publicar e substituir o link"
                        : "Publicar versão revisada"}
                    </button>
                    {!saved && (
                      <p>Aguarde a sincronização antes de publicar.</p>
                    )}
                  </>
                ) : (
                  <p>{info?.issue}</p>
                ))}
            </>
          )}
          {!managed && !room.personal && !busy && !notice && (
            <p>Você precisa da permissão de gerenciar páginas públicas.</p>
          )}
        </div>
      </dialog>
    </>
  );
}
