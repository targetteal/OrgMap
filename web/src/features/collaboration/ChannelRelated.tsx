import { useId, useRef, useState } from "react";
import { ChevronDown, FileText, BookOpen, PanelsTopLeft } from "lucide-react";
import { channelReturn } from "../../../../packages/contracts/channel-link";
import type { FeatureContext } from "../../feature-contract";
import { urlFor } from "./metadata";
import type { Room } from "./model";
import { useBacklinks } from "./useBacklinks";
import "./ChannelRelated.css";

type Props = {
  context: FeatureContext;
  path: string;
  close: () => void;
};

export function ChannelRelated({ context, path, close }: Props) {
  const id = channelReturn(path)?.split("?")[0].split("/")[2];
  if (!id) return null;
  return (
    <RelatedList
      key={[
        context.organizationId,
        context.bootstrap.membership.id,
        context.bootstrap.authorizationRevision,
        id,
      ].join(":")}
      context={context}
      channelId={id}
      close={close}
    />
  );
}

function RelatedList({
  context,
  channelId,
  close,
  via,
}: Omit<Props, "path"> & {
  channelId: string;
  via?: Room;
}) {
  const panel = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const [expanded, setExpanded] = useState(false);
  const { sources, busy, error, after, load, reset } = useBacklinks(
    context,
    { id: channelId },
    via?.id,
  );

  function collapse() {
    reset();
    setExpanded(false);
    trigger.current?.focus({ preventScroll: true });
  }
  function open(room: Room, cardId?: string) {
    close();
    context.navigate(urlFor(room, cardId));
  }
  return (
    <div
      className={via ? "channel-related-boards" : "channel-related"}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !expanded) return;
        event.preventDefault();
        event.stopPropagation();
        collapse();
      }}
    >
      <button
        ref={trigger}
        type="button"
        aria-label={
          via ? "Quadros com a página " + via.title : "Referências do canal"
        }
        aria-expanded={expanded}
        aria-controls={expanded ? panel : undefined}
        onClick={() => {
          if (expanded) return collapse();
          setExpanded(true);
          void load();
        }}
      >
        {via ? <PanelsTopLeft size={14} /> : <BookOpen size={18} />}
        {via ? "Ver nos quadros" : "Referências do canal"}
        <ChevronDown size={14} aria-hidden="true" />
      </button>
      {expanded && (
        <div className="channel-related-list" id={panel}>
          {sources.map((source) => {
            if (!via && source.kind === "page")
              return (
                <div key={source.id} className="channel-related-source">
                  <button type="button" onClick={() => open(source)}>
                    <FileText size={15} />
                    <span>
                      {source.title}
                      <small>
                        {source.personal ? "Base · Só você" : "Base"}
                      </small>
                    </span>
                  </button>
                  <RelatedList
                    context={context}
                    channelId={channelId}
                    close={close}
                    via={source}
                  />
                </div>
              );
            if (via && source.kind === "board")
              return source.hits?.map((hit, i) => (
                <button
                  key={source.id + hit.cardId}
                  type="button"
                  onClick={() => open(source, hit.cardId)}
                >
                  <PanelsTopLeft size={15} />
                  <span>
                    {source.title}
                    <small>
                      {hit.frame || "Quadro"}
                      {source.personal && " · Só você"}
                      {source.hits!.length > 1 &&
                        " · " + (i + 1) + "/" + source.hits!.length}
                    </small>
                  </span>
                </button>
              ));
            return null;
          })}
          {busy ? (
            <p role="status">Buscando referências…</p>
          ) : error ? (
            <>
              <p role="alert">Não foi possível consultar as referências.</p>
              <button type="button" onClick={() => void load()}>
                Tentar novamente
              </button>
            </>
          ) : after ? (
            <button type="button" onClick={() => void load(after)}>
              Continuar busca
            </button>
          ) : !sources.length ? (
            <p role="status">
              {via
                ? "Nenhum quadro acessível usa esta página."
                : "Nenhuma página acessível cita este canal."}
            </p>
          ) : null}
        </div>
      )}
    </div>
  );
}
