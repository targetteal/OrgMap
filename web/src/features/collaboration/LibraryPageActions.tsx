import { usePageAutomationLaunch } from "./PageAutomationLaunch";
import { useState } from "react";
import {
  ArrowLeft,
  ChevronRight,
  ArrowUpRight,
  Check,
  Ellipsis,
  FilePlus2,
  FolderOpen,
  FolderPlus,
  Link2,
  Pencil,
  Settings2,
  Star,
  Zap,
} from "lucide-react";
import type { FeatureContext } from "../../feature-contract";
import type { Room } from "./model";
import { urlFor } from "./metadata";
import { useLibraryPopover } from "./LibraryPopover";

export type SidebarPageActions = {
  favorite?: {
    active: boolean;
    disabled: boolean;
    toggle: () => Promise<void>;
  };
  subpage?: () => void;
  sections?: { id: string; label: string; added: boolean; add: () => void }[];
  newSection?: () => void;
};

export function LibraryPageActions({
  c,
  room,
  actions,
  rename,
  manage,
}: {
  c: FeatureContext;
  room: Room;
  actions: SidebarPageActions;
  rename?: () => void;
  manage?: () => void;
}) {
  const popup = useLibraryPopover();
  const launch = usePageAutomationLaunch();
  const [sections, showSections] = useState(false);
  const link = new URL(urlFor(room), location.origin).href;

  function run(action: () => void) {
    popup.close();
    action();
  }
  function view(sectionList: boolean,restore=false) {
    showSections(sectionList);
    requestAnimationFrame(() =>
      popup.panel.current
        ?.querySelector<HTMLButtonElement>(restore?"[data-section-trigger]":"[data-popover-option]")
        ?.focus(),
    );
  }
  return (
    <>
      <button
        className="library-icon-button library-page-actions"
        type="button"
        ref={popup.trigger}
        title="Ações da página"
        aria-label={"Ações de " + room.title}
        aria-expanded={popup.open}
        aria-controls={popup.id}
        popoverTarget={popup.id}
        aria-haspopup="dialog"
        onClick={(event) => {
          event.preventDefault();
          popup.toggle();
          if (!popup.open) view(false);
        }}
      >
        <Ellipsis size={17} aria-hidden />
      </button>
      <div
        className="library-popover"
        popover="auto"
        id={popup.id}
        ref={popup.panel}
        role="dialog"
        aria-label={"Ações de " + room.title}
        onToggle={popup.sync}
        onKeyDown={event=>{
          if(sections&&(event.key==="Escape"||event.key==="ArrowLeft")){
            event.preventDefault();event.stopPropagation();view(false,true);return;
          }
          if(!sections&&event.key==="ArrowRight"&&(event.target as HTMLElement).closest("[data-section-trigger]")){
            event.preventDefault();event.stopPropagation();view(true);return;
          }
          popup.navigate(event);
        }}
      >
        <div className="library-popover-heading" title={room.title}>
          {room.title}
        </div>
        {sections ? (
          <>
            <button
              className="library-popover-option"
              type="button"
              data-popover-option
              onClick={() => view(false,true)}
            >
              <ArrowLeft size={15} aria-hidden />
              <span>Adicionar à seção</span>
            </button>
            <div className="library-popover-group">
              {actions.sections?.map((section) => (
                <button
                  key={section.id}
                  className="library-popover-option"
                  type="button"
                  data-popover-option
                  disabled={section.added}
                  onClick={() => run(section.add)}
                >
                  <FolderOpen size={15} aria-hidden />
                  <span>{section.label}</span>
                  {section.added && (
                    <Check size={15} aria-label="Já adicionada" />
                  )}
                </button>
              ))}
              {actions.newSection && (
                <button
                  className="library-popover-option"
                  type="button"
                  data-popover-option
                  onClick={() => run(actions.newSection!)}
                >
                  <FolderPlus size={15} aria-hidden />
                  <span>Nova seção</span>
                </button>
              )}
            </div>
          </>
        ) : (
          <>
            <button
              className="library-popover-option"
              type="button"
              data-popover-option
              onClick={() =>
                run(() => window.open(link, "_blank", "noopener,noreferrer"))
              }
            >
              <ArrowUpRight size={15} aria-hidden />
              <span>Abrir em nova aba</span>
            </button>
            <button
              className="library-popover-option"
              type="button"
              data-popover-option
              onClick={() =>
                run(async () => {
                  try {
                    await navigator.clipboard.writeText(link);
                    c.notify("Link copiado.");
                  } catch {
                    c.notify("Não foi possível copiar o link.");
                  }
                })
              }
            >
              <Link2 size={15} aria-hidden />
              <span>Copiar link</span>
            </button>
            {room.kind === "page" &&
              !room.personal &&
              c.bootstrap.membership.orgRole === "OWNER" && (
                <button
                  type="button"
                  className="library-popover-option"
                  data-popover-option
                  onClick={() =>
                    run(() => {
                      launch.request(room.id);
                      if (c.path.split("?")[0] !== urlFor(room))
                        c.navigate(urlFor(room));
                    })
                  }
                >
                  <Zap size={15} aria-hidden />
                  <span>Automações e webhooks</span>
                </button>
              )}
            {(actions.favorite || actions.newSection) && (
              <div className="library-popover-group">
                {actions.favorite && (
                  <button
                    className="library-popover-option"
                    type="button"
                    data-popover-option
                    disabled={actions.favorite.disabled}
                    onClick={() => run(() => void actions.favorite?.toggle())}
                  >
                    <Star
                      size={15}
                      fill={actions.favorite.active ? "currentColor" : "none"}
                      aria-hidden
                    />
                    <span>
                      {actions.favorite.active
                        ? "Remover dos favoritos"
                        : "Adicionar aos favoritos"}
                    </span>
                  </button>
                )}
                {actions.newSection && (
                  <button
                    className="library-popover-option"
                    type="button"
                    data-popover-option
                    data-section-trigger
                    onClick={() => view(true)}
                  >
                    <FolderPlus size={15} aria-hidden />
                    <span>Adicionar à seção</span>
                    <ChevronRight size={14} aria-hidden />
                  </button>
                )}
              </div>
            )}
            {(rename || actions.subpage || manage) && (
              <div className="library-popover-group">
                {rename && (
                  <button
                    className="library-popover-option"
                    type="button"
                    data-popover-option
                    onClick={() => run(rename)}
                  >
                    <Pencil size={15} aria-hidden />
                    <span>Renomear</span>
                    <kbd>F2</kbd>
                  </button>
                )}
                {actions.subpage && (
                  <button
                    className="library-popover-option"
                    type="button"
                    data-popover-option
                    onClick={() => run(actions.subpage!)}
                  >
                    <FilePlus2 size={15} aria-hidden />
                    <span>Criar subpágina</span>
                  </button>
                )}
                {manage && (
                  <button
                    className="library-popover-option"
                    type="button"
                    data-popover-option
                    onClick={() => run(manage)}
                  >
                    <Settings2 size={15} aria-hidden />
                    <span>Gerenciar página</span>
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
}
