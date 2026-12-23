import {loadPageImage} from "./PageImageFile";
import {addColumns} from "./PageColumns";
import { initialLink } from "../../../../packages/contracts/linked-view";
import { startSubpage } from "./Subpage";
import { type PageHeading } from "../../../../packages/content/page-preview";
import { lookupObjects } from "./ObjectLookup";
import { Extension, type Editor, type Range } from "@tiptap/core";
import { Plugin } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import {
  AtSign,
  Image,
  Info,
  ListTree,
  ChevronRight,
  CodeXml,
  Sparkles,
  Columns3,
  FileText,
  Heading1,
  Heading2,
  Heading3,
  Heading4,
  Heading5,
  Heading6,
  Link2,
  List,
  ListChecks,
  ListOrdered,
  Minus,
  Quote,
  Table2,
  Type,
} from "lucide-react";
import { useEffect, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { layouts } from "./CollectionViews";
import { insertCollection } from "./Collection";
import { collectionNode } from "./CollectionData";
import {
  mentionKinds,
  mentionNode,
  type Mention,
  type MentionKind,
} from "./KnowledgeMentions";
import { isReferenceKind, referenceKinds, type Room } from "./PageReferences";
import { referenceNode } from "./reference";
type Command = {
  aliases?: string[];
  id: string;
  label: string;
  detail?: string;
  Icon: typeof FileText;
  explore?: string;
  run: (editor: Editor, range: Range) => boolean;
};

const blockCommands: Command[] = [
  {
    id: "text",
    detail: "Comece um parágrafo",
    label: "Texto",
    Icon: Type,
    run: (editor, range) =>
      editor.chain().focus().deleteRange(range).setParagraph().run(),
  },
  {
    id: "heading1",
    detail: "Seção principal",
    label: "Título 1",
    Icon: Heading1,
    run: (editor, range) =>
      editor.chain().focus().deleteRange(range).setHeading({ level: 1 }).run(),
  },
  {
    id: "heading2",
    detail: "Subseção",
    label: "Título 2",
    Icon: Heading2,
    run: (editor, range) =>
      editor.chain().focus().deleteRange(range).setHeading({ level: 2 }).run(),
  },
  {
    id: "heading3",
    detail: "Divisão de uma subseção",
    label: "Título 3",
    Icon: Heading3,
    run: (editor, range) =>
      editor.chain().focus().deleteRange(range).setHeading({ level: 3 }).run(),
  },
  {
    id: "subpage",
    label: "Subpágina",
    detail: "Criar uma página dentro desta e inserir o vínculo",
    Icon: FileText,
    run: startSubpage,
  },
  {
    id: "image",
    label: "Imagem",
    aliases: ["image", "foto", "png", "jpeg", "webp"],
    detail: "Escolher uma imagem deste dispositivo",
    Icon: Image,
    run: (editor,range)=>loadPageImage(editor,range),
  },
  {
    id: "heading4",
    detail: "Título menor",
    label: "Título 4",
    Icon: Heading4,
    run: (editor, range) =>
      editor.chain().focus().deleteRange(range).setHeading({ level: 4 }).run(),
  },
  ...([5,6] as const).map((level):Command=>({
    id:"heading"+level,
    label:"Título "+level,
    detail:level===5?"Subdivisão detalhada":"Último nível do sumário",
    Icon:level===5?Heading5:Heading6,
    run:(editor,range)=>editor.chain().focus().deleteRange(range).setHeading({level}).run()
  })),
  {
    id: "bullet",
    detail: "Itens sem ordem definida",
    label: "Lista com marcadores",
    Icon: List,
    run: (editor, range) =>
      editor.chain().focus().deleteRange(range).toggleBulletList().run(),
  },
  {
    id: "numbered",
    detail: "Etapas em sequência",
    label: "Lista numerada",
    Icon: ListOrdered,
    run: (editor, range) =>
      editor.chain().focus().deleteRange(range).toggleOrderedList().run(),
  },
  {
    id: "quote",
    detail: "Dê destaque a uma passagem",
    label: "Citação",
    Icon: Quote,
    run: (editor, range) =>
      editor.chain().focus().deleteRange(range).toggleBlockquote().run(),
  },
  {
    id: "tasks",
    detail: "Marque as tarefas concluídas",
    label: "Lista de tarefas",
    Icon: ListChecks,
    run: (editor, range) =>
      editor.chain().focus().deleteRange(range).toggleTaskList().run(),
  },
  {
    id: "divider",
    detail: "Separe partes da página",
    label: "Divisor",
    Icon: Minus,
    run: (editor, range) =>
      editor.chain().focus().deleteRange(range).setHorizontalRule().run(),
  },
  {
    id: "code",
    detail: "Preserve a formatação do código",
    label: "Bloco de código",
    Icon: CodeXml,
    run: (editor, range) =>
      editor.chain().focus().deleteRange(range).setCodeBlock().run(),
  },
  ...layouts.map(([layout, label, Icon]): Command => ({
    id: "view-"+layout,
    label: layout === "table" ? "Base de dados" : layout==="list" ? "Lista de objetos" : label,
    aliases: layout==="table"?["coleção","base","tabela de dados"]:layout==="calendar"?["agenda"]:layout==="timeline"?["timeline"]:layout==="board"?["cartões"]:layout==="list"?["lista"]:[],
    detail: "Nova base de dados · "+label,
    Icon,
    run(editor,range){
      const extension = editor.extensionManager.extensions.find(
        (item) => item.name === collectionNode,
      );
      return extension ? insertCollection(editor,range,extension.options.doc,extension.options.notify,layout) : false;
    }
  })),
  {
    id: "table",
    label: "Tabela",
    detail: "Tabela simples de texto",
    Icon: Table2,
    run: (editor, range) =>
      editor
        .chain()
        .focus()
        .deleteRange(range)
        .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
        .run(),
  },
  {
    id: "callout",
    label: "Destaque",
    detail: "Informação, ideia ou atenção",
    Icon: Info,
    run: (editor, range) =>
      editor.chain().focus().deleteRange(range).wrapIn("pageCallout").run(),
  },
  {
    id: "fold",
    label: "Seção recolhível",
    detail: "Abra e feche o conteúdo abaixo do título",
    Icon: ChevronRight,
    run: (editor, range) =>
      editor.chain().focus().deleteRange(range).wrapIn("pageFold").run(),
  },
  {
    id: "outline",
    label: "Sumário",
    detail: "Navegue pelos títulos da página",
    Icon: ListTree,
    run: (editor, range) =>
      editor
        .chain()
        .focus()
        .insertContentAt(range, { type: "pageOutline" })
        .run(),
  },
  {
    id: "mention",
    label: "Menção",
    detail: "Página, canal, quadro ou estrutura",
    Icon: AtSign,
    run: (editor, range) =>
      editor.chain().focus().insertContentAt(range, "@").run(),
  },
  {
    id: "reference",
    label: "Referência",
    detail: "Página, quadro ou canal",
    Icon: Link2,
    run: (editor, range) =>
      editor.chain().focus().insertContentAt(range, "/referência ").run(),
  },
];

const normalize = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("pt-BR");

const shortcuts:Record<string,string[]>={
 text:["paragrafo","paragraph","text"],subpage:["page","pagina","nova pagina"],
 tasks:["todo","checklist","tarefas"],bullet:["bullet","bulleted"],numbered:["numbered"],
 quote:["quote"],divider:["divider","linha"],code:["code"],fold:["toggle"],callout:["callout"],
 outline:["toc","indice"],table:["table"],"view-board":["board"],"view-gallery":["gallery"]
}
function names(command:Command){
 return [command.label,...(command.aliases??[]),...(shortcuts[command.id]??[]),
 ...(command.id.startsWith("heading")?["h"+command.id.slice(-1),"heading "+command.id.slice(-1)]:[])]
}
const sections = [
  "Texto e títulos",
  "Páginas e incorporações",
  "Listas",
  "Estrutura e destaque",
  "Bases de dados",
  "Menções e referências",
] as const;

function sectionFor(id: string) {
  if (id === "text" || id.startsWith("heading")) return sections[0];
  if (["subpage", "image", "htmlEmbed", "aiBlock"].includes(id)) return sections[1];
  if (["bullet", "numbered", "tasks"].includes(id)) return sections[2];
  if (id.startsWith("view-") || id === "linked") return sections[4];
  if (id === "mention" || id === "reference") return sections[5];
  return sections[3];
}

function findCommands(menu: SlashMenu, rooms: Room[], mentions: Mention[]) {
  const search = normalize(menu.query).trimStart();
  if (menu.trigger === "@") {
    const parent = menu.trail?.at(-1);
    const commands = lookupObjects(
      parent ? "" : search,
      [...rooms, ...mentions],
      parent,
    ).map(({ target, path, hasChildren }): Command => {
      const { id, title } = target;
      if (isReferenceKind(target.kind)) {
        const { Icon, label } = referenceKinds[target.kind];
        return {
          id: target.kind + ":" + id,
          explore: (hasChildren || (target.kind === "page" && !!menu.readHeadings)) &&
            !menu.trail?.includes(id) ? id : undefined,
          label: title,
          Icon,
          detail: [label, ...path].join(" › "),
          run: (editor, range) =>
            editor
              .chain()
              .focus()
              .deleteRange(range)
              .insertContent([
                { type: referenceNode, attrs: { roomId: id } },
                { type: "paragraph" },
              ])
              .run(),
        };
      }
      const kind = target.kind as MentionKind;
      const { label, Icon } = mentionKinds[kind];
      return {
        id: kind + ":" + id,
        label: title,
        detail: label,
        Icon,
        run: (editor, range) =>
          editor
            .chain()
            .focus()
            .insertContentAt(range, [
              { type: mentionNode, attrs: { id, kind } },
              { type: "text", text: " " },
            ])
            .run(),
      };
    });
    const page = rooms.find(room => room.id === parent && room.kind === "page");
    if (page && menu.headings) {
      commands.push(...menu.headings.map(({ anchor, title }): Command => ({
        id: "section:" + anchor,
        label: title,
        Icon: ListTree,
        detail: "Seção › " + page.title,
        run: (editor, range) => editor.chain().focus().deleteRange(range)
          .insertContent([
            { type: referenceNode, attrs: { roomId: page.id, sectionAnchor: anchor } },
            { type: "paragraph" },
          ]).run(),
      })));
    }
    return commands;
  }
  const linked=search.startsWith("vincular ");
  if (!linked && !search.startsWith("referencia ")) {
    const term=search.trim();
    const matches=blockCommands.filter(command=>names(command).some(label=>normalize(label).includes(term)));
    if (rooms.some(r=>r.pageStudio)){
      for (const ai of [false,true]){
        const label = ai?"Bloco de IA":"HTML";
        if(![label, ...(ai?["ai","ia","ai block"]:["embed","incorporar"])].some(s=>normalize(s).includes(term)))continue;
        matches.push({id:ai?"aiBlock":"htmlEmbed",aliases:ai?["ia","ai","ai block"]:["html","embed"],label,detail:ai?"Instrução e HTML manual · sem geração":"HTML, CSS e JavaScript",Icon:ai?Sparkles:CodeXml,run:(editor,range)=>editor.chain().focus().insertContentAt(range,[{type:"htmlEmbed",attrs:{code:"",prompt:ai?"":null}},{type:"paragraph"}]).run()})
      }
    }
    if (rooms.some(r => r.supportsPageProperties)) {
      for(const n of [2,3,4,5,6]){
        if (!term && n !== 2) continue;
        if (![`colunas ${n}`, `${n} colunas`].some(label => label.includes(term))) continue;
        matches.push({id:"cols-"+n,label:n+" colunas",detail:"Digite /colunas 2 a 6 em um parágrafo vazio",Icon:Columns3,run:(editor,range)=>addColumns(editor,range,n)})
      }
    }
    if(rooms.some(r=>r.supportsPageProperties) && (!term || ["vincular","base vinculada"].some(q=>q.includes(term))))matches.push({
      id:"linked",label:"Base vinculada",detail:"Escolha a página de origem e depois a base",Icon:Link2,
      run:(editor,range)=>editor.chain().focus().insertContentAt(range,"/vincular ").run()
    })
    if (rooms.some(r => r.kind === "page" && r.supportsPageProperties)) {
      for (const [key, label, aliases] of [
        ["tabela", "Tabela", ["tabela"]],
        ["agenda", "Agenda", ["agenda"]],
        ["cartoes", "Cartões", ["cartões", "kanban"]],
      ] as const) {
        if (term && aliases.some(alias => normalize(alias).includes(term)))
          matches.push({
            id: "view-link-" + key, label: label + " · base existente",
            detail: "Escolha a página de origem", Icon: Link2, aliases: [...aliases],
            run: (editor, range) => editor.chain().focus().insertContentAt(range, "/vincular :" + key + " ").run(),
          });
      }
    }
    // Rank once for both the keyboard handler and the rendered groups.
    matches.sort((a,b)=>Number(names(b).some(x=>normalize(x)===term))-Number(names(a).some(x=>normalize(x)===term)));
    const order = term ? [...new Set(matches.map(c=>sectionFor(c.id)))] : sections;
    return order.flatMap(section=>matches.filter(c=>sectionFor(c.id)===section));
  }

  const prefix = linked && /^vincular :(tabela|agenda|cartoes) /.exec(search);
  const layout = prefix ? ({ tabela: "table", agenda: "agenda", cartoes: "board" } as const)[prefix[1] as "tabela"|"agenda"|"cartoes"] : initialLink.layout;
  const destination = search.slice(prefix ? prefix[0].length : (linked?"vincular ":"referencia ").length).trim();
  return rooms.flatMap((room): Command[] => {
    if (
      (linked && (room.kind!=="page" || !room.supportsPageProperties)) ||
      !isReferenceKind(room.kind) ||
      !normalize(room.title).includes(destination)
    )
      return [];
    const { Icon, label } = referenceKinds[room.kind];
    return [
      {
        id: room.id,
        label: room.title,
        detail: label,
        Icon,
        run: (editor, range) =>
          editor
            .chain()
            .focus()
            .deleteRange(range)
            .insertContent([
              { type: referenceNode, attrs: { roomId: room.id, ...(linked?{databaseView:JSON.stringify({...initialLink,layout})}:{}) } },
              { type: "paragraph" },
            ])
            .run(),
      },
    ];
  });
}

type SlashMenu = {
  trail?: string[];
  headings?: PageHeading[];
  readHeadings?: boolean;
  explore?: (id?: string) => void;
  trigger: "/" | "@";
  range: Range;
  query: string;
  index: number;
};

function slashAtCursor(view: EditorView, index = 0): SlashMenu | null {
  const { selection } = view.state;
  const { $from } = selection;
  if (
    !selection.empty ||
    !$from.parent.isTextblock ||
    $from.parent.type.spec.code
  )
    return null;
  const before = $from.parent.textBetween(0, $from.parentOffset, "\n", "\n");
  const slash = /^\/([^/\n]*)$/.exec(before);
  if (slash)
    return {
      trigger: "/",
      range: { from: $from.start(), to: $from.pos },
      query: slash[1],
      index,
    };
  const mention = /(?:^|[\s(])@([^@\n]{0,90})$/.exec(before);
  if (!mention) return null;
  return {
    trigger: "@",
    range: { from: $from.pos - mention[1].length - 1, to: $from.pos },
    query: mention[1],
    index,
  };
}

function createSlashExtension(
  publish: (menu: SlashMenu | null) => void,
  getRooms: () => Room[],
  getMentions: () => Mention[],
  readHeadings?: (id: string, signal: AbortSignal) => Promise<PageHeading[]>,

) {
  return Extension.create({
    name: "pageSlashMenu",
    priority: 1000,
    addProseMirrorPlugins() {
      const editor = this.editor;
      let menu: SlashMenu | null = null;
      let request: AbortController | undefined;
      function cancel() {
        request?.abort();
        request = undefined;
      }
      let dismissed: Pick<SlashMenu, "range" | "trigger"> | undefined;

      function update(view: EditorView) {
        const next = slashAtCursor(view);
        if (
          next &&
          next.range.from === dismissed?.range.from &&
          next.trigger === dismissed.trigger
        )
          return;
        dismissed = undefined;
        if (
          next?.range.from === menu?.range.from &&
          next?.trigger === menu?.trigger &&
          next?.query === menu?.query
        )
          return;
        cancel();
        if (next?.trigger === "@") {
          next.readHeadings = !!readHeadings;
          next.explore = (id) => {
            if (!menu || menu.explore !== next.explore) return;
            const trail = menu.trail ?? [];
            menu = {
              ...menu,
              index: 0,
              trail: id ? [...trail, id] : trail.slice(0, -1),
            };
            cancel();
            menu.headings = undefined;
            publish(menu);
            const parent = menu.trail?.at(-1);
            if (parent && getRooms().some(room => room.id === parent && room.kind === "page") && readHeadings) {
              const controller = (request = new AbortController());
              void readHeadings(parent, controller.signal).then(headings => {
                if (!menu || controller.signal.aborted || request !== controller) return;
                menu = { ...menu, headings };
                publish(menu);
              }).catch(() => {});
            }
          };
        }
        menu = next;
        publish(menu);
      }

      return [
        new Plugin({
          props: {
            handleDOMEvents: {
              focus: (view) => {
                update(view);
                return false;
              },
              blur: () => {
                cancel();
                menu = null;
                dismissed = undefined;
                publish(null);
                return false;
              },
            },
            handleKeyDown(view, event) {
              if (!menu || event.isComposing) return false;
              const commands = findCommands(menu, getRooms(), getMentions());
              if (event.key === "Escape") {
                cancel();
                dismissed = menu;
                menu = null;
                publish(null);
                return true;
              }
              if (event.key === "ArrowLeft" && menu.trail?.length) {
                menu.explore?.();
                return true;
              }
              if (!commands.length) return false;
              const index = Math.min(menu.index, commands.length - 1);
              if (event.key === "ArrowRight" && commands[index].explore) {
                menu.explore?.(commands[index].explore);
                return true;
              }
              if (menu.trigger==="/" && !/^(referencia|vincular) /.test(normalize(menu.query).trimStart()) &&
                  ["PageDown","PageUp"].includes(event.key) && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
                const starts=commands.flatMap((c,i)=>i===0||sectionFor(c.id)!==sectionFor(commands[i-1].id)?[i]:[])
                const group=starts.filter(i=>i<=index).length-1
                const step=event.key==="PageDown"?1:-1
                menu={...menu,index:starts[(group+step+starts.length)%starts.length]}
                publish(menu)
                return true
              }
              if (event.key === "ArrowUp" || event.key === "ArrowDown") {
                const step = event.key === "ArrowUp" ? -1 : 1;
                menu = {
                  ...menu,
                  index: (index + step + commands.length) % commands.length,
                };
                publish(menu);
                return true;
              }
              if (event.key !== "Enter") return false;
              commands[index].run(editor, menu.range);
              return true;
            },
          },
          view: () => ({
            destroy: cancel,
            update: (view) => {
              if (view.hasFocus()) update(view);
            },
          }),
        }),
      ];
    },
  });
}

function SlashOptions({
  editor,
  menu,
  rooms,
  mentions,
  id,
}: {
  editor: Editor;
  menu: SlashMenu;
  rooms: Room[];
  mentions: Mention[];
  id: string;
}) {
  const popup = useRef<HTMLDivElement>(null);
  const active = useRef<HTMLDivElement>(null);
  const { from } = menu.range;
  const commands = findCommands(menu, rooms, mentions);
  const grouped = menu.trigger !== "@" && !/^(referencia|vincular) /.test(normalize(menu.query).trimStart());
  const kinds: Record<string,string> = {page:"Páginas",board:"Quadros",channel:"Canais",circle:"Círculos",role:"Papéis",restriction:"Restrições"};
  const groups: {name: string; start:number; entries:Command[]}[] = [];
  commands.forEach((command,item)=>{
    // Keep relevance and keyboard order from the shared lookup, even for homonyms.
    const name=grouped ? sectionFor(command.id) : menu.trigger==="@" && !menu.query.trim() && !menu.trail?.length ? kinds[command.id.split(":")[0]]??"" : "";
    if(groups.at(-1)?.name!==name) groups.push({name,start:item,entries:[]});
    groups[groups.length-1].entries.push(command);
  });
  const index = Math.min(menu.index, commands.length - 1);

  const sectionNumber = groups.filter(group => group.start <= index).length;
  const resetQuery = grouped && menu.query.trim() ? (
    <button type="button" className="slash-reset" onClick={()=>{
                  const current=slashAtCursor(editor.view)
                  if(current?.trigger==="/"&&current.range.from===menu.range.from&&current.query===menu.query)
                    editor.chain().focus().deleteRange({from:current.range.from+1,to:current.range.to}).run()
                }}>Ver todos os blocos</button>
  ) : null;

  useLayoutEffect(() => {
    function place(event?: Event) {
      if (event?.target === popup.current?.querySelector('[role="listbox"]')) return;
      if (
        !popup.current ||
        editor.isDestroyed ||
        from > editor.state.doc.content.size
      )
        return;
      const { left, top, bottom } = editor.view.coordsAtPos(from);
      const list = popup.current.querySelector<HTMLElement>('[role="listbox"]')!;
      list.style.maxHeight = "";
      const { width, height } = popup.current.getBoundingClientRect();
      popup.current.style.left = `${Math.max(8, Math.min(left, window.innerWidth - width - 8))}px`;
      const below = window.innerHeight - bottom;
      const above = below < height + 14 && top > below;
      const space = (above ? top : below) - 14;
      if (space < height) list.style.maxHeight = Math.max(44, space - height + list.offsetHeight) + "px";
      popup.current.style.top = `${above ? Math.max(8,top - popup.current.offsetHeight - 6) : bottom + 6}px`;
    }
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [editor, from, commands.length, menu.query]);

  useEffect(() => {
    if (index === 0 && popup.current) popup.current.querySelector('[role="listbox"]')!.scrollTop = 0;
    else if(grouped && active.current){
      const list=popup.current?.querySelector<HTMLElement>('[role="listbox"]')
      const row=active.current
      const parent=row.parentElement
      if(list&&parent){
        const heading=parent.querySelector<HTMLElement>(".collab-page-slash-section")
        const visible=list.getBoundingClientRect()
        const rect=row.getBoundingClientRect()
        const top=visible.top+(heading?.offsetHeight??0)
        if(heading?.nextElementSibling===row)list.scrollTop+=parent.getBoundingClientRect().top-visible.top
        else if(rect.top<top)list.scrollTop-=top-rect.top
        else if(rect.bottom>visible.bottom)list.scrollTop+=rect.bottom-visible.bottom
      }
    }else active.current?.scrollIntoView?.({ block: "nearest" });
  }, [index,menu.query]);

  useEffect(() => {
    const element = editor.view.dom;
    element.setAttribute("aria-controls", id);
    if (index >= 0)
      element.setAttribute("aria-activedescendant", `${id}-${index}`);
    return () => {
      element.removeAttribute("aria-controls");
      element.removeAttribute("aria-activedescendant");
    };
  }, [editor, id, index]);

  return createPortal(
    <div
      className="collab-page-slash"
      data-lookup={menu.trigger === "@" || undefined}
      ref={popup}
      onPointerDown={(event) => event.preventDefault()}
    >
      {(!grouped || !commands.length) && <div className="collab-page-slash-label">
        {menu.trigger === "@" ? (
          menu.trail?.length ? (
            <button
              type="button"
              className="lookup-back"
              onClick={() => menu.explore?.()}
            >
              ←{" "}
              {rooms.find((r) => r.id === menu.trail?.at(-1))?.title ??
                "Voltar"}
            </button>
          ) : (
            "Mencionar ou vincular"
          )
        ) : normalize(menu.query).startsWith("referencia ") ? (
          "Vincular a"
        ) : (
          "Inserir bloco"
        )}
      </div>}
      <div
        className="collab-page-slash-options"
        role="listbox"
        id={id}
        aria-label={
          menu.trigger === "@" ? "Menções disponíveis" : "Blocos disponíveis"
        }
      >
        {groups.map(({name,start,entries})=>(
          <div key={start} role={name?"group":"presentation"} aria-label={name||undefined}>
            {name && <div className="collab-page-slash-section" aria-hidden="true">{name}</div>}
            {entries.map(({ id: commandId, label, detail, Icon, run, explore }, offset) => {
              const item=start+offset;
              return (
            <div
              key={commandId}
              role="option"
              id={`${id}-${item}`}
              aria-label={menu.trigger==="@" ? undefined : label}
              aria-selected={index === item}
              ref={index === item ? active : undefined}
              onClick={() => run(editor, menu.range)}
            >
              <span className="collab-page-slash-icon">
                <Icon size={17} aria-hidden="true" />
              </span>
              <span>
                {explore && (
                  <button
                    type="button"
                    tabIndex={-1}
                    className="lookup-drill"
                    aria-label={"Explorar " + label}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      menu.explore?.(explore);
                    }}
                  >
                    <ChevronRight size={16} />
                  </button>
                )}
                {label}
                {detail && <small>{detail}</small>}
              </span>
            </div>
          );})}
          </div>
        ))}
      </div>
      {grouped && groups.length>1 && <div className="object-lookup-hint slash-jump">
        <button type="button" aria-label="Seção anterior" onClick={()=>editor.commands.keyboardShortcut("PageUp")}>↑</button>
        <span>Seção {sectionNumber} de {groups.length}<span className="slash-keys"> · PgUp / PgDn</span></span>
        <button type="button" aria-label="Próxima seção" onClick={()=>editor.commands.keyboardShortcut("PageDown")}>↓</button>
      </div>}
      {commands.length > 0 && resetQuery && (
        <div className="slash-filter-tools">
          {resetQuery}
          <span>Enter para inserir</span>
        </div>
      )}
      {!commands.length && (
        <div className="collab-page-slash-empty" role="status">
          {menu.trigger === "@"
            ? "Nenhum objeto encontrado. Tente outra palavra."
            : grouped ? <>
                Nenhum bloco encontrado.
                <small>Tente “título”, “lista” ou “página”.</small>
                {resetQuery}
              </> : "Nenhum resultado"}
        </div>
      )}
      {menu.trigger === "@" && (
        <div className="object-lookup-hint">
          {menu.trail?.length
            ? "← Voltar · Enter para vincular"
            : commands.some((c) => c.explore)
              ? "→ Explorar · Enter para vincular"
              : "Use / entre níveis · Ex. Projeto / Etapa"}
        </div>
      )}
    </div>,
    editor.view.dom.closest(".collab-page") ?? document.body,
  );
}

export { createSlashExtension, SlashOptions, type SlashMenu };
