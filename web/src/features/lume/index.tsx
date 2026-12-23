import { MemoryPanel } from "./memory-panel";
import { createPortal } from "react-dom";
import { useLayoutEffect, useEffect, useRef, useState } from "react";
import {
  AudioLines,
  ChevronDown,
  ArrowUp,
  ArrowUpRight,
  ChevronLeft,
  Maximize2,
  Minimize2,
  Mic,
  MicOff,
  Minus,
  MousePointer2,
  PhoneOff,
  Square,
  X,
  MessageCircle,
  Pause,
  History,
  BookOpen,
  BookmarkPlus,
  Plus,
  Trash2,
} from "lucide-react";
import type { FeatureContext } from "../../feature-contract";
import { entityPath } from "../../model";
import {
  openLumeProposal,
  openLumeTension,
  openLumeAmendment,
} from "../governance/lume-preview";
import {
  book,
  contextPath,
  updateBook,
  linkPath,
  type ChatHeader,
  type Link,
  turn,
  transcribe,
  type Message,
  type Result,
} from "./transport";
import { ContextPanel } from "./context-panel";
import { capture } from "./voice";
const avatar = new URL("./lume.svg", import.meta.url).href;
import "./lume.css";

type View = "avatar" | "mini" | "wide" | "call";
export function Lume({ c, hidden }: { c: FeatureContext; hidden: boolean }) {
  const [modal, setModal] = useState<HTMLDialogElement | null>(null);
  useEffect(() => {
    if (!/^\/(structure\/(proposals|tensions)|meetings)\b/.test(c.path)) {
      setModal(null);
      return;
    }
    function sync() {
      const target = Array.from(
        document.querySelectorAll<HTMLDialogElement>(
          "dialog.orgmap-dialog[open]",
        ),
      ).at(-1);
      setModal(
        target?.querySelector(
          ".proposal-detail-dialog,.tension-drawer-description,.gov-form,.gov-proposal-form,.proposal-composer,.proposal-wizard",
        )
          ? target
          : null,
      );
    }
    sync();
    const changes = new MutationObserver(sync);
    changes.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["open"],
    });
    return () => changes.disconnect();
  }, [c.path]);
  const [list, setList] = useState<ChatHeader[] | null>(null),
    [ready, setReady] = useState(false),
    [confirm, setConfirm] = useState("");
  const [meeting, setMeeting] =
    useState<WindowEventMap["lume:meeting"]["detail"]>(null);
  const version = useRef(0),
    reading = useRef(0),
    origin = useRef<{ session: string; index: number } | null>(null);
  const [pointed, setPointed] = useState("");
  const [view, setView] = useState<View>("avatar"),
    [live, setLive] = useState(false),
    [control, setControl] = useState(false);
  const [text, setText] = useState(""),
    [messages, setMessages] = useState<Message[]>([]),
    [busy, setBusy] = useState(false);
  const [voice, setVoice] = useState(""),
    [words, setWords] = useState(""),
    [notice, setNotice] = useState(""),
    [bare, setBare] = useState(false);
  const [back, setBack] = useState<{
    path: string;
    view: View;
    scroll: number;
  }>();
  const session = useRef(crypto.randomUUID()),
    pending = useRef<AbortController | null>(null),
    epoch = useRef(0);
  const current = useRef(c),
    allowed = useRef(false),
    talking = useRef(false),
    previous = useRef<View>("avatar"),
    voiceEpoch = useRef(0);
  const mic = useRef<AbortController | null>(null),
    stopRecord = useRef<(() => void) | undefined>(undefined);
  const root = useRef<HTMLDivElement>(null);
  const log = useRef<HTMLDivElement>(null),
    stick = useRef(true),
    scroll = useRef(0),
    hide = useRef<number>(0),
    note = useRef<number>(0);
  const marker = useRef<HTMLElement | null>(null),
    target = useRef<{ id: string; item?: string } | undefined>(undefined);
  const focus = c.selectedEntity?.entityId || "",
    chat = view === "mini" || view === "wide",
    full = view === "call";
  const meetingPath = /^\/meetings\/[^/?]+/.test(c.path)
    ? c.path.split("?")[0]
    : "";
  const [sharedMode, setSharedMode] = useState(false);
  const [confirmedMeeting, setConfirmedMeeting] = useState("");
  const shield =
    !!meetingPath && !sharedMode && confirmedMeeting !== meetingPath;
  const sharedRef = useRef(sharedMode);
  const [memory, setMemory] = useState<{ seed?: string }>();
  const backup = useRef<
    { session: string; text: string; version: number } | undefined
  >(undefined);
  function audience(shared: boolean) {
    if (sharedRef.current === shared) return;
    if (shared)
      backup.current = {
        session: session.current,
        text,
        version: version.current,
      };
    interrupt();
    fresh(true);
    if (talking.current) setVoice("Pausada");
    setMemory(undefined);
    setContextOpen(false);
    setNotice("");
    sharedRef.current = shared;
    setSharedMode(shared);
    setReady(true);
    if (!shared) {
      setText(backup.current?.text ?? "");
      if (!backup.current || backup.current.version) {
        setReady(false);
        void loadChat(backup.current?.session);
      }
      backup.current = undefined;
    }
  }
  useLayoutEffect(() => {
    setConfirmedMeeting("");
    if (meetingPath && !sharedRef.current) {
      interrupt();
      setNotice("");
      if (talking.current) setVoice("Pausada");
      if (full) setView("mini");
    }
  }, [meetingPath]);
  function refreshHistory() {
    if (sharedRef.current || !version.current || pending.current || list)
      return;
    const token = ++reading.current;
    void book(current.current, session.current)
      .then((result) => {
        if (token === reading.current && !pending.current) {
          setMessages(result.current?.messages ?? []);
          version.current = result.current?.version ?? 0;
        }
      })
      .catch(() => {
        if (token === reading.current && !pending.current) setMessages([]);
      });
  }
  useEffect(() => {
    if (!chat || sharedMode || !ready || busy || list) return;
    window.addEventListener("focus", refreshHistory);
    const timer = window.setInterval(() => {
      if (!document.hidden && version.current) refreshHistory();
    }, 30000);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", refreshHistory);
    };
  }, [chat, sharedMode, ready, busy, list]);
  const audienceScope = [
    contextPath(c),
    c.bootstrap.authorizationRevision,
    c.bootstrap.membership.id,
  ].join("|");
  useLayoutEffect(() => {
    if (sharedRef.current) {
      interrupt();
      setMessages([]);
      setText("");
      setMemory(undefined);
    }
  }, [audienceScope]);
  const sharedRevision = messages.at(-1)?.memoryRevision;
  useEffect(() => {
    if (!sharedMode || !sharedRevision || busy) return;
    let disposed = false;
    const check = async () => {
      if (document.hidden || pending.current) return;
      const path = contextPath(current.current).replace(
        "/lume/context",
        "/lume/memory",
      );
      try {
        const response = await fetch(
          path + (path.includes("?") ? "&" : "?") + "shared=1",
          { cache: "no-store" },
        );
        if (
          response.ok &&
          (await response.json()).data.revision === sharedRevision
        )
          return;
      } catch {}
      if (!disposed && sharedRef.current && !pending.current) {
        silence();
        setMessages([]);
        inform("Confira novamente as contribuições disponíveis.");
      }
    };
    window.addEventListener("focus", check);
    const timer = window.setInterval(check, 15000);
    return () => {
      disposed = true;
      clearInterval(timer);
      window.removeEventListener("focus", check);
    };
  }, [sharedMode, sharedRevision, busy, audienceScope]);
  const [contextOpen, setContextOpen] = useState(false);
  const trail = useRef<HTMLButtonElement>(null);
  const logPosition = useRef(0);
  function toggleContext() {
    if (contextOpen) {
      setContextOpen(false);
      trail.current?.focus();
    } else {
      logPosition.current = log.current?.scrollTop ?? 0;
      setContextOpen(true);
    }
  }
  useEffect(() => {
    if (!contextOpen && log.current && !stick.current)
      log.current.scrollTop = logPosition.current;
  }, [contextOpen]);
  const stages: Record<string, string> = {
    PRESENT: "Apresentação",
    REACT: "Reações",
    ADJUST: "Ajustes",
    OBJECT: "Objeções",
    INTEGRATE: "Integração",
    APPROVED: "Decisão",
    APPLIED: "Aplicada",
    CONFLICT: "Conflito",
    PREPARE: "Preparação",
    SCHEDULED: "Pauta",
    CLOSED: "Encerrada",
  };
  const label =
    (meeting && c.path.includes(meeting.meetingId)
      ? stages[meeting.stage]
      : undefined) ||
    c.selectedEntity?.name ||
    (c.path.includes("proposals")
      ? "Propostas"
      : c.path.includes("meetings")
        ? "Reuniões"
        : c.path.includes("tensions")
          ? "Tensões"
          : c.path.includes("structure")
            ? "Mapa"
            : c.bootstrap.organization.name);
  const last = messages.at(-1);
  const suggestions = meeting
    ? ((
        {
          INTEGRATE: [
            "Que dano ainda precisamos tratar?",
            "Compare as objeções com a redação atual.",
          ],
          REACT: [
            "Que reações já apareceram?",
            "Como posso expressar minha reação?",
          ],
          OBJECT: [
            "Me ajude a testar uma possível objeção.",
            "O que mudou nesta revisão?",
          ],
          APPROVED: ["A mudança já está em vigor?", "O que falta registrar?"],
          APPLIED: [
            "Que acordo entrou em vigor?",
            "Reconstrua a decisão e as objeções.",
          ],
          CLOSED: [
            "Reconstrua o que aconteceu nesta reunião.",
            "O que ficou pendente?",
          ],
        } as Record<string, string[]>
      )[meeting.stage] ?? [
        "Qual tensão está em pauta?",
        "O que posso fazer agora?",
      ])
    : label === "Propostas"
      ? ["Qual o estado desta proposta?", "O que mudou entre as revisões?"]
      : label === "Tensões"
        ? ["Quero elaborar esta tensão.", "Qual seria o próximo passo?"]
        : null;
  current.current = c;
  function inform(s: string) {
    setNotice(s);
    clearTimeout(note.current);
    note.current = window.setTimeout(() => setNotice(""), 3400);
  }
  async function loadChat(id?: string, showList = false) {
    const ticket = ++reading.current;
    setConfirm("");
    try {
      const result = await book(current.current, id);
      if (ticket !== reading.current) return;
      if (showList) {
        setList(result.items);
        return;
      }
      session.current = (result.current?.id ??
        crypto.randomUUID()) as typeof session.current;
      version.current = result.current?.version ?? 0;
      stick.current = true;
      setMessages(result.current?.messages ?? []);
      setList(null);
      setBack(undefined);
    } catch {
      if (ticket === reading.current)
        inform("Não consegui abrir o histórico desta conta.");
    } finally {
      if (ticket === reading.current) setReady(true);
    }
  }
  useEffect(() => {
    if (!sharedRef.current && !shield) void loadChat();
    else setReady(true);
    const update = (e: WindowEventMap["lume:meeting"]) => {
      setMeeting(e.detail);
      invalidate();
    };
    const save = async (e: Event) => {
      const entry = origin.current;
      if (!entry || entry.session !== session.current) return;
      origin.current = null;
      const { id, kind } = (e as CustomEvent<Link>).detail;
      try {
        const record = await updateBook(current.current, "record", {
          ...entry,
          kind,
          id,
        });
        if (session.current === entry.session)
          setMessages((old) =>
            old.map((m, i) =>
              m.chatVersion === entry.index + 1 ? { ...m, record } : m,
            ),
          );
      } catch {
        inform("O registro foi salvo. Não consegui vinculá-lo à conversa.");
      }
    };
    window.addEventListener("lume:meeting", update);
    window.dispatchEvent(new Event("lume:sync"));
    window.addEventListener("lume:record", save);
    return () => {
      reading.current++;
      window.removeEventListener("lume:meeting", update);
      window.removeEventListener("lume:record", save);
    };
  }, []);
  function fresh(keepLive = false) {
    reading.current++;
    if (!keepLive) endLive();
    setList(null);
    setConfirm("");
    setMessages([]);
    setText("");
    setBack(undefined);
    version.current = 0;
    session.current = crypto.randomUUID();
    origin.current = null;
  }
  async function remove(h: ChatHeader) {
    if (confirm !== h.id) {
      setConfirm(h.id);
      return;
    }
    try {
      await updateBook(c, "forget", { session: h.id, version: h.version });
      if (h.id === session.current) fresh();
      void loadChat(undefined, true);
    } catch {
      inform("A conversa mudou. Confira seu histórico.");
    }
  }
  function reviewSource(l: Link, guided = false) {
    const route = linkPath(l);
    if (!route) return;
    if (!guided && talking.current) endLive();
    invalidate();
    setBack({ path: c.path, view, scroll: log.current?.scrollTop || 0 });
    setView("avatar");
    c.navigate(route);
  }
  function clearMark() {
    marker.current?.classList.remove("lume-pointed");
    marker.current = null;
    target.current = undefined;
    setPointed("");
  }
  function invalidate() {
    epoch.current++;
    clearMark();
  }
  function silence() {
    voiceEpoch.current++;
    mic.current?.abort();
    mic.current = null;
    stopRecord.current = undefined;
    if (talking.current) window.speechSynthesis?.cancel();
    setVoice("");
    setWords("");
  }
  function endLive() {
    silence();
    talking.current = false;
    setLive(false);

    invalidate();
    if (full) setView(previous.current);
  }
  function interrupt() {
    pending.current?.abort();
    pending.current = null;
    setBusy(false);
    invalidate();
    silence();
    setMessages((old) =>
      old.map((m) =>
        m.done || m.error ? m : { ...m, error: "Resposta interrompida." },
      ),
    );
  }
  useEffect(() => {
    function prepare(event:Event){
      const prompt=(event as CustomEvent).detail;
      if(hidden || sharedMode || busy || live || text.trim() || typeof prompt!=="string" || prompt.length>3000)return;
      event.preventDefault();
      setView("mini");
      setText(prompt);
      setBare(false);
      requestAnimationFrame(()=>document.querySelector<HTMLTextAreaElement>('.lu-input textarea')?.focus());
    }
    function available(event:Event){
      if(!hidden && !sharedMode && !busy && !live && !text.trim())event.preventDefault();
    }
    window.addEventListener("lume:block-ready",available);
    window.addEventListener("lume:block",prepare);
    return ()=>{
      window.removeEventListener("lume:block-ready",available);
      window.removeEventListener("lume:block",prepare);
    };
  },[hidden,sharedMode,busy,live,text]);
  function reveal() {
    clearTimeout(hide.current);
    setBare(false);
    if (talking.current)
      hide.current = window.setTimeout(() => setBare(true), 2600);
  }
  useEffect(() => {
    reveal();
    return () => clearTimeout(hide.current);
  }, [view, live]);
  useEffect(
    () => () => {
      pending.current?.abort();
      silence();
      clearMark();
      clearTimeout(note.current);
    },
    [],
  );
  useEffect(() => {
    const panel = root.current,
      drawer = document.querySelector(".mare-entity-drawer");
    if (!panel || !drawer || !focus) return;
    const resize = new ResizeObserver(() =>
      panel.style.setProperty(
        "--lu-distance",
        drawer.getBoundingClientRect().width + "px",
      ),
    );
    resize.observe(drawer);
    return () => {
      resize.disconnect();
      panel.style.removeProperty("--lu-distance");
    };
  }, [focus, hidden]);
  useEffect(() => {
    epoch.current++;
  }, [focus, c.path, c.structure.structureRevision]);
  useEffect(() => {
    marker.current?.classList.remove("lume-pointed");
    if (target.current && target.current.id !== focus) clearMark();
    if (!target.current || !allowed.current) return;
    const t = target.current;
    const timer = window.setTimeout(() => {
      if (!allowed.current || target.current !== t) return;
      const el = document.querySelector<HTMLElement>(
        t.item
          ? '.mare-entity-drawer [data-definition-id="' + t.item + '"]'
          : "#mare-entity-title",
      );
      if (!el) {
        inform("Confira a ficha. O trecho solicitado não está visível.");
        return;
      }
      marker.current = el;
      setPointed(
        t.item
          ? current.current.selectedEntity?.name + " · " + el.innerText.trim()
          : "Ficha aberta · " + el.innerText.trim(),
      );
      el.classList.add("lume-pointed");
      el.scrollIntoView({ block: "nearest" });
    }, 240);
    return () => clearTimeout(timer);
  }, [focus, c.path, c.structure.structureRevision, messages.length, busy]);
  useEffect(() => {
    if (log.current && stick.current)
      log.current.scrollTop = log.current.scrollHeight;
  }, [messages, view, contextOpen]);
  useEffect(() => {
    if (hidden) {
      if (pending.current) interrupt();
      if (talking.current) endLive();
      invalidate();
    }
  }, [hidden]);
  useEffect(() => {
    function esc(e: KeyboardEvent) {
      if (e.key !== "Escape" || hidden) return;
      if (full || chat) {
        e.preventDefault();
        e.stopPropagation();
        if (chat && memory) setMemory(undefined);
        else if (chat && contextOpen) toggleContext();
        else
          setView(
            full ? previous.current : view === "wide" ? "mini" : "avatar",
          );
      }
    }
    document.addEventListener("keydown", esc, true);
    return () => document.removeEventListener("keydown", esc, true);
  }, [view, hidden, contextOpen, memory]);
  function listen() {
    if (!talking.current || pending.current) return;
    silence();
    const id = voiceEpoch.current,
      ac = new AbortController();
    mic.current = ac;
    const fail = (msg: string) => {
      if (id === voiceEpoch.current) {
        silence();
        setVoice("Pausada");
        inform(msg);
      }
    };
    setVoice("Microfone…");
    capture(
      ac.signal,
      () => setVoice("Ouvindo"),
      async (blob) => {
        if (ac.signal.aborted) return;
        setVoice("Transcrevendo");
        try {
          const transcript = await transcribe(current.current, blob, ac.signal);
          if (ac.signal.aborted) return;
          if (!transcript.trim())
            return fail("Não ouvi uma frase. Tente de novo.");
          void sendRef.current(transcript.trim());
        } catch {
          fail("Transcrição indisponível. Você pode digitar.");
        }
      },
      () => fail("Não ouvi sua voz. Toque no microfone para retomar."),
    )
      .then((stop) => {
        if (!ac.signal.aborted) stopRecord.current = stop;
      })
      .catch(() =>
        fail("Microfone indisponível. Verifique a permissão ou use o chat."),
      );
  }
  function speak(answer: string) {
    if (!talking.current) return;
    silence();
    const id = voiceEpoch.current;
    if (!window.speechSynthesis) {
      setVoice("Pausada");
      setWords(answer);
      return;
    }
    const phrase = new SpeechSynthesisUtterance(answer);
    phrase.lang = "pt-BR";
    const voice = window.speechSynthesis
      .getVoices()
      .find((v) => v.lang.replace("_", "-") === "pt-BR" && v.localService);
    if (voice) phrase.voice = voice;
    setVoice("Falando");
    setWords(answer.split(/(?<=[.!?])\s+/)[0].slice(0, 112));
    phrase.onboundary = (e) => {
      if (id === voiceEpoch.current && e.name === "word")
        setWords(
          answer
            .slice(0, e.charIndex + (e.charLength || 10))
            .slice(-112)
            .replace(/^\S+\s(?=.{92})/, "… "),
        );
    };
    phrase.onend = () => {
      if (id === voiceEpoch.current && talking.current) listen();
    };
    phrase.onerror = () => {
      if (id === voiceEpoch.current) setVoice("Pausada");
    };
    window.speechSynthesis.speak(phrase);
  }
  function navigateAction(
    a: NonNullable<Result["action"]>,
    source?: Result["sources"],
  ) {
    if (!allowed.current) return;
    const context = current.current;
    const dest = context.structure.nodes.find((n) => n.entityId === a.id);
    if (a.kind === "map") {
      context.navigate("/structure");
      return;
    }
    if (
      !dest ||
      !source?.some((r) => r.id === a.id && dest.version === r.version)
    ) {
      inform("A ficha mudou. Peça novamente.");
      return;
    }
    const item = [
      ...context.structure.roles,
      ...context.structure.circles,
    ].find((r) => r.id === a.id)?.responsibilities?.[a.index - 1];
    if (a.index && !item) {
      inform("Não encontrei mais esse trecho.");
      return;
    }
    target.current = { id: a.id, item: item?.id };
    if (!talking.current) setView("avatar");
    setBack(undefined);
    context.navigate(entityPath(dest));
  }
  async function send(input: string) {
    const question = input.trim();
    if (shield || !question || pending.current || !ready || list) return;
    // Shared commands are local and limited to a panel that already enforces shared access.
    if (
      sharedRef.current &&
      allowed.current &&
      /^(?:lume,? )?(?:abra|abrir|mostre|mostrar|feche|fechar) (?:a |as )?(?:memórias?|memorias?|contribuições)(?: do círculo)?[.!?]?$/iu.test(
        question,
      )
    ) {
      const close = /\bfech/i.test(question);
      setView("mini");
      setMemory(close ? undefined : {});
      if (talking.current) {
        silence();
        setVoice("Pausada");
      }
      return;
    }
    silence();
    invalidate();
    stick.current = true;
    const token = epoch.current,
      from = c.path,
      rev = c.structure.structureRevision;
    const ac = new AbortController();
    pending.current = ac;
    setBusy(true);
    let reply: Message = { question, answer: "", context: label };

    setMessages((old) => (sharedRef.current ? [reply] : [...old, reply]));
    try {
      await turn(
        c,
        session.current,
        question,
        allowed.current,
        version.current,
        ac.signal,
        (event) => {
          if (pending.current !== ac) return;
          reply = {
            ...reply,
            ...event,
            answer: reply.answer + (event.text || ""),
          };
          setMessages((old) => [...old.slice(0, -1), reply]);
          if (event.done && event.chatVersion)
            version.current = event.chatVersion;
          if (event.done && event.action) {
            if (
              epoch.current === token &&
              current.current.path === from &&
              current.current.structure.structureRevision === rev
            ) {
              const action = event.action;
              const source = event.links?.find(
                (l) => l.kind === action.kind && l.id === action.id,
              );
              if (source && allowed.current) reviewSource(source, true);
              else if (
                action.kind === "point" &&
                allowed.current &&
                ["agenda", "proposal", "process", "objections"].includes(
                  action.id,
                )
              ) {
                const el = document.querySelector<HTMLElement>(
                  '[data-lume-step="' + action.id + '"]',
                );
                if (el) {
                  marker.current = el;
                  el.classList.add("lume-pointed");
                  el.scrollIntoView({ block: "nearest" });
                  inform("Destaquei o trecho no painel.");
                } else inform("Esse trecho não está visível nesta etapa.");
              } else navigateAction(action, event.sources);
            } else {
              reply = {
                ...reply,
                action: undefined,
                answer: "A tela ou a permissão mudou. Mantive sua seleção.",
              };
              setMessages((old) => [...old.slice(0, -1), reply]);
            }
          }
        },
        sharedRef.current,
      );
      if (!ac.signal.aborted) speak(reply.answer);
    } catch (err) {
      if (talking.current) setVoice("Pausada");
      if (!ac.signal.aborted)
        setMessages((old) => [
          ...old.slice(0, -1),
          {
            ...reply,
            error: err instanceof Error ? err.message : "Tente de novo.",
          },
        ]);
    } finally {
      if (pending.current === ac) {
        pending.current = null;
        setBusy(false);
      }
    }
  }
  const sendRef = useRef(send);
  sendRef.current = send;
  function textTurn() {
    if (!busy && text.trim()) {
      void send(text);
      setText("");
    }
  }
  function toggleLive() {
    if (live) {
      endLive();
      return;
    }
    if (shield) {
      setView("mini");
      return;
    }
    setList(null);
    setContextOpen(false);
    setMemory(undefined);
    talking.current = true;
    setLive(true);
    reveal();
    listen();
  }
  function toggleControl() {
    invalidate();
    allowed.current = !allowed.current;
    setControl(allowed.current);
    inform(
      allowed.current
        ? sharedRef.current
          ? "Posso abrir ou fechar a memória do círculo."
          : "Posso abrir fichas e apontar trechos quando você pedir."
        : "Só você controla a tela.",
    );
  }
  function expand() {
    if (full) setView(previous.current);
    else if (live) {
      previous.current = view;
      setView("call");
    } else setView(view === "wide" ? "mini" : "wide");
  }
  function openSource(id: string) {
    const node = c.structure.nodes.find((n) => n.entityId === id);
    if (!node) return;
    if (talking.current) endLive();
    invalidate();
    setBack({ path: c.path, view, scroll: log.current?.scrollTop || 0 });
    setView("avatar");
    c.navigate(entityPath(node));
  }
  function restore() {
    if (!back) return;
    invalidate();
    c.navigate(back.path);
    setView(back.view);
    setBack(undefined);
    stick.current = false;
    requestAnimationFrame(() => {
      if (log.current) log.current.scrollTop = back.scroll;
    });
  }
  function compose(d: NonNullable<Result["draft"]>, i: number) {
    if (
      c.structure.nodes.find((n) => n.entityId === d.roleId)?.version !==
        d.version ||
      !(d.proposalId && d.revision
        ? openLumeAmendment(c, d, d.proposalId, d.revision)
        : openLumeProposal(c, d))
    ) {
      inform("Confira a revisão do papel. Não consegui abrir esta prévia.");
      return;
    }
    origin.current = d.proposalId
      ? null
      : { session: session.current, index: i };
    endLive();
    setView("avatar");
  }
  const expanded = full || view === "wide";
  const tray = (
    <div className="lu-tray" role="group" aria-label="Ferramentas da Lume">
      <button
        title={chat ? "Recolher chat" : "Abrir chat"}
        aria-pressed={chat}
        onClick={() => setView(chat ? "avatar" : "mini")}
      >
        <MessageCircle />
      </button>
      <button
        title={live ? "Encerrar Live" : "Iniciar Live"}
        disabled={!live && (!ready || busy)}
        aria-pressed={live}
        onClick={toggleLive}
      >
        <AudioLines />
      </button>
      <button
        title={
          control ? "Desligar controle da tela" : "Permitir controle da tela"
        }
        role="switch"
        aria-label="Controle da tela"
        aria-checked={control}
        onClick={toggleControl}
      >
        <MousePointer2 />
      </button>
      <button
        title={
          full
            ? "Recolher chamada"
            : live
              ? "Live em tela cheia"
              : expanded
                ? "Reduzir chat"
                : "Ampliar chat"
        }
        onClick={() => (shield ? setView("mini") : expand())}
      >
        {expanded ? <Minimize2 /> : <Maximize2 />}
      </button>
    </div>
  );
  const micButton = (
    <button
      className="lu-mic"
      title={
        busy
          ? "Interromper"
          : voice === "Ouvindo"
            ? "Concluir fala"
            : voice === "Pausada"
              ? "Retomar microfone"
              : "Pausar voz"
      }
      onClick={() => {
        if (busy) {
          interrupt();
          setVoice("Pausada");
        } else if (voice === "Ouvindo") stopRecord.current?.();
        else if (voice === "Pausada" || !voice) listen();
        else {
          silence();
          setVoice("Pausada");
        }
      }}
    >
      {busy ? (
        <Square />
      ) : voice === "Pausada" ? (
        <MicOff />
      ) : voice === "Ouvindo" ? (
        <Mic />
      ) : (
        <Pause />
      )}
    </button>
  );
  if (hidden) return null;
  const privacy = sharedMode ? "Compartilhada" : "Privada";
  function chooseAudience(shared: boolean) {
    setConfirmedMeeting(meetingPath);
    if (shield && !shared && !version.current && !messages.length) {
      setReady(false);
      void loadChat();
    }
    audience(shared);
  }
  const privacyButton = (
    <button
      className="lu-audience"
      title={
        sharedMode
          ? "Voltar à conversa privada"
          : "Usar ambiente compartilhado, sem histórico"
      }
      aria-label={
        sharedMode
          ? "Ambiente compartilhado. Voltar à conversa privada"
          : "Conversa privada. Usar ambiente compartilhado"
      }
      disabled={busy || !ready}
      onClick={() => chooseAudience(!sharedMode)}
    >
      {privacy}
    </button>
  );
  if (shield) {
    const gate = (
      <div
        ref={root}
        className={
          "lu-root " +
          (chat ? "lu-mini" : "lu-avatar") +
          (c.selectedEntity ? " lu-drawer" : "")
        }
      >
        {chat && (
          <section
            className="lu-panel lu-privacy"
            aria-label="Privacidade na reunião"
          >
            <b>Quem acompanha a conversa?</b>
            <p>
              Se outras pessoas podem ver ou ouvir, use apenas as contribuições
              do círculo. A conversa privada pode trazer seu histórico e suas
              lembranças.
            </p>
            <button onClick={() => chooseAudience(true)}>
              Usar ambiente compartilhado
            </button>
            <button onClick={() => chooseAudience(false)}>
              Continuar em privado
            </button>
          </section>
        )}
        <button
          className="lu-avatar"
          title="Lume"
          onClick={() => setView(chat ? "avatar" : "mini")}
        >
          <img src={avatar} alt="Lume" />
        </button>
        {tray}
      </div>
    );
    return modal?.open ? createPortal(gate, modal) : gate;
  }
  const answer = live
    ? words ||
      (busy
        ? (last?.question ?? "")
        : voice === "Pausada"
          ? last?.error || "Microfone pausado."
          : voice === "Transcrevendo"
            ? "Só um instante…"
            : "")
    : last?.error || last?.answer || "";
  const status = busy ? "Consultando…" : voice || "Live";
  const content = (
    <div
      ref={root}
      className={
        "lu-root lu-" +
        view +
        (c.selectedEntity ? " lu-drawer" : "") +
        (live ? " lu-live" : "") +
        (control ? " lu-control" : "") +
        (bare && live && !back ? " lu-bare" : "")
      }
      onPointerEnter={reveal}
      onFocus={reveal}
    >
      {notice && (
        <div className="lu-notice" role="status">
          {notice}
        </div>
      )}
      {full ? (
        <div className="lu-call">
          <div className="lu-row">
            <b>Live · {label}</b>
            <button title="Recolher chamada" onClick={expand}>
              <Minimize2 />
            </button>
          </div>
          <div className="lu-orbit">
            <img src={avatar} alt="Lume" />
          </div>
          <strong>Lume</strong>
          <small role="status">
            {status} · {privacyButton}
          </small>
          <div className="lu-captions">{answer || "Pode falar comigo."}</div>
          <div className="lu-callbuttons">
            {micButton}
            <button title="Encerrar chamada" onClick={endLive}>
              <PhoneOff />
            </button>
          </div>
          {tray}
        </div>
      ) : (
        <>
          {chat && (
            <section className="lu-panel" aria-label="Conversa com Lume">
              <div className="lu-head">
                <b>Lume</b>
                {privacyButton}
                <button
                  title="Memórias da Lume"
                  disabled={busy || !ready}
                  aria-pressed={!!memory}
                  onClick={() => {
                    setList(null);
                    setContextOpen(false);
                    setMemory(memory ? undefined : {});
                  }}
                >
                  <BookOpen />
                </button>
                {live && micButton}
                <button
                  title={list ? "Voltar à conversa" : "Histórico privado"}
                  disabled={
                    busy || !ready || contextOpen || sharedMode || !!memory
                  }
                  onClick={() => {
                    if (list) {
                      setList(null);
                      setConfirm("");
                      return;
                    }
                    endLive();
                    void loadChat(undefined, true);
                  }}
                >
                  <History />
                </button>
                <button
                  title="Alternar tamanho"
                  onClick={() => setView(view === "mini" ? "wide" : "mini")}
                >
                  {view === "mini" ? <Maximize2 /> : <Minimize2 />}
                </button>
                <button title="Recolher" onClick={() => setView("avatar")}>
                  <Minus />
                </button>
              </div>
              {memory ? (
                <MemoryPanel
                  c={c}
                  sharedMode={sharedMode}
                  seed={memory.seed}
                  onChange={refreshHistory}
                  onBack={() => setMemory(undefined)}
                />
              ) : list ? (
                <div className="lu-log lu-history">
                  <button className="lu-new" onClick={() => fresh()}>
                    <Plus />
                    Nova conversa
                  </button>
                  <p>Só você pode retomar estas conversas neste espaço.</p>
                  {list.map((h) => (
                    <div key={h.id} className="lu-row">
                      <button onClick={() => void loadChat(h.id)}>
                        <span>{h.title}</span>
                        <small>
                          {new Date(h.updated).toLocaleString("pt-BR", {
                            dateStyle: "short",
                            timeStyle: "short",
                          })}
                        </small>
                      </button>
                      <button
                        title="Excluir esta conversa"
                        onClick={() => void remove(h)}
                      >
                        {confirm === h.id ? "Confirmar exclusão" : <Trash2 />}
                      </button>
                    </div>
                  ))}
                  {confirm && (
                    <p>
                      Excluir a conversa mantém as tensões, propostas e decisões
                      registradas no OrgMap.
                    </p>
                  )}
                </div>
              ) : (
                <>
                  <button
                    type="button"
                    className="lu-path"
                    ref={trail}
                    title={
                      contextOpen
                        ? "Voltar à conversa"
                        : "Contexto da organização"
                    }
                    aria-label={
                      contextOpen
                        ? "Voltar à conversa"
                        : "Contexto da organização"
                    }
                    aria-expanded={contextOpen}
                    disabled={sharedMode || (!contextOpen && busy)}
                    onClick={toggleContext}
                  >
                    {contextOpen ? (
                      <>
                        <ChevronLeft />
                        Voltar à conversa
                      </>
                    ) : (
                      <>
                        <span>
                          {c.bootstrap.organization.name} › {label}
                        </span>
                        {!sharedMode && <ChevronDown />}
                      </>
                    )}
                  </button>
                  {contextOpen ? (
                    <ContextPanel
                      key={[
                        contextPath(c),
                        meeting?.circleId,
                        c.bootstrap.authorizationRevision,
                      ].join(":")}
                      c={c}
                    />
                  ) : (
                    <>
                      <div
                        className="lu-log"
                        ref={log}
                        onScroll={(e) => {
                          const l = e.currentTarget;
                          stick.current =
                            l.scrollHeight - l.scrollTop - l.clientHeight < 44;
                        }}
                      >
                        {!sharedMode && meeting && (
                          <div className="lu-stage">
                            <b>
                              {stages[meeting.stage] || "Reunião"}
                              {meeting.revision
                                ? " · v" + meeting.revision
                                : ""}
                            </b>
                            <button
                              disabled={busy}
                              onClick={() =>
                                void send(
                                  "Qual é meu papel nesta etapa e o que cabe a mim agora?",
                                )
                              }
                            >
                              Como participar?
                            </button>
                          </div>
                        )}
                        {sharedMode && (
                          <div className="lu-empty">
                            <b>Somente contribuições do círculo</b>
                            <p>
                              Cada pergunta é independente. A conversa fica
                              nesta tela e não é publicada nem salva no
                              histórico.{" "}
                              {control && "Você pode pedir “abra as memórias”."}
                            </p>
                            {!messages.length && (
                              <button
                                onClick={() =>
                                  void send(
                                    "Que relatos divergem neste círculo?",
                                  )
                                }
                              >
                                Que relatos divergem neste círculo?
                              </button>
                            )}
                          </div>
                        )}
                        {!sharedMode && !messages.length && ready && (
                          <div className="lu-empty">
                            <b>
                              Oi, {c.session.account.displayName.split(" ")[0]}.
                            </b>
                            <p>
                              {meeting
                                ? meeting.summary
                                : c.selectedEntity
                                  ? "O que você quer entender sobre " +
                                    label +
                                    "?"
                                  : "O que aconteceu no trabalho que você gostaria de conversar comigo?"}
                            </p>
                            {(
                              suggestions ?? [
                                c.selectedEntity
                                  ? "O que cabe a este " +
                                    (c.selectedEntity.kind === "ROLE"
                                      ? "papel"
                                      : "círculo") +
                                    "?"
                                  : "Quais papéis eu energizo?",
                                "Me ajude a elaborar uma tensão.",
                              ]
                            ).map((t) => (
                              <button key={t} onClick={() => void send(t)}>
                                {t}
                              </button>
                            ))}
                          </div>
                        )}
                        {messages.map((m, i) => (
                          <div key={i} className="lu-turn">
                            <p className="lu-ask">{m.question}</p>
                            <small>Lume · {m.context}</small>
                            {!sharedMode && m.done && !m.hidden && (
                              <button
                                className="lu-save"
                                title="Guardar na memória"
                                disabled={busy}
                                onClick={() => setMemory({ seed: m.question })}
                              >
                                <BookmarkPlus />
                              </button>
                            )}
                            {m.record ? (
                              <details className="lu-references">
                                <summary>Conversa antes do registro</summary>
                                <p>{m.answer}</p>
                              </details>
                            ) : (
                              <p>
                                {m.answer ||
                                  (!m.error
                                    ? m.progress || "Consultando…"
                                    : "")}
                              </p>
                            )}
                            {m.error && <p role="alert">{m.error}</p>}
                            {(!!m.links?.length || !!m.sources?.length) && (
                              <details className="lu-references">
                                <summary>
                                  Fontes (
                                  {(m.links?.length ?? 0) +
                                    (m.sources?.length ?? 0)}
                                  )
                                </summary>
                                <div className="lu-links">
                                  {m.links?.map((l) => (
                                    <button
                                      key={l.id}
                                      title={l.title}
                                      onClick={() => reviewSource(l)}
                                    >
                                      {l.kind === "meeting"
                                        ? "Reunião"
                                        : l.kind === "proposal"
                                          ? "Proposta"
                                          : "Tensão"}{" "}
                                      · {l.title}
                                      <ArrowUpRight />
                                    </button>
                                  ))}
                                  {m.sources?.map((r) => (
                                    <button
                                      key={r.id}
                                      onClick={() => openSource(r.id)}
                                    >
                                      {r.name}
                                      <ArrowUpRight />
                                    </button>
                                  ))}
                                </div>
                              </details>
                            )}
                            {m.contributionDraft ? (
                              <div className="lu-draft">
                                <small>
                                  Prévia privada ·{" "}
                                  {m.contributionDraft.kind === "objection"
                                    ? "Objeção"
                                    : m.contributionDraft.kind === "reaction"
                                      ? "Reação"
                                      : "Integração"}{" "}
                                  · v{m.contributionDraft.revision}
                                </small>
                                <p>{m.contributionDraft.reason}</p>
                                <button
                                  disabled={
                                    !meeting ||
                                    meeting.meetingId !==
                                      m.contributionDraft.meetingId ||
                                    meeting.stage !==
                                      m.contributionDraft.stage ||
                                    meeting.revision !==
                                      m.contributionDraft.revision ||
                                    meeting.proposalId !==
                                      m.contributionDraft.proposalId ||
                                    meeting.role === "OBSERVER"
                                  }
                                  onClick={() => {
                                    const draft = m.contributionDraft!;
                                    const accepted = !window.dispatchEvent(
                                      new CustomEvent("lume:review", {
                                        detail: draft,
                                        cancelable: true,
                                      }),
                                    );
                                    if (!accepted) {
                                      inform(
                                        "Confira a reunião, a revisão e a etapa. Esta prévia não foi registrada.",
                                      );
                                      return;
                                    }
                                    endLive();
                                    setView("avatar");
                                  }}
                                >
                                  Revisar na reunião <ArrowUpRight />
                                </button>
                              </div>
                            ) : m.record ? (
                              <div className="lu-draft">
                                <small>
                                  {m.record.kind === "proposal"
                                    ? "Proposta salva"
                                    : "Tensão registrada"}
                                </small>
                                <b>{m.record.title}</b>
                                <button onClick={() => reviewSource(m.record!)}>
                                  Abrir registro <ArrowUpRight />
                                </button>
                              </div>
                            ) : m.tensionDraft ? (
                              <div className="lu-draft">
                                <small>Prévia privada · Tensão</small>
                                <b>{m.tensionDraft.title}</b>
                                <p>{m.tensionDraft.description}</p>
                                <button
                                  onClick={() => {
                                    if (!openLumeTension(c, m.tensionDraft!)) {
                                      inform(
                                        "Não consegui abrir esta tensão. Confira o círculo.",
                                      );
                                      return;
                                    }
                                    origin.current = {
                                      session: session.current,
                                      index:
                                        version.current -
                                        messages.slice(i).filter((t) => t.done)
                                          .length,
                                    };
                                    endLive();
                                    setView("avatar");
                                  }}
                                >
                                  Revisar em Tensões <ArrowUpRight />
                                </button>
                              </div>
                            ) : (
                              m.draft && (
                                <div className="lu-draft">
                                  <small>
                                    Prévia privada ·{" "}
                                    {
                                      c.structure.nodes.find(
                                        (n) => n.entityId === m.draft?.roleId,
                                      )?.name
                                    }
                                  </small>
                                  <b>{m.draft.title}</b>
                                  <p>{m.draft.episode}</p>
                                  <small>
                                    {m.draft.proposalId
                                      ? "Proposta · v" + m.draft.revision
                                      : m.draft.before
                                        ? "Em vigor"
                                        : "Novo acordo"}
                                  </small>
                                  <p>{m.draft.before}</p>
                                  <small>Proposta</small>
                                  <p>{m.draft.after}</p>
                                  <button
                                    onClick={() =>
                                      compose(
                                        m.draft!,
                                        version.current -
                                          messages
                                            .slice(i)
                                            .filter((t) => t.done).length,
                                      )
                                    }
                                  >
                                    {m.draft.proposalId
                                      ? "Revisar emenda"
                                      : "Revisar em Propostas"}{" "}
                                    <ArrowUpRight />
                                  </button>
                                </div>
                              )
                            )}
                          </div>
                        ))}
                      </div>
                      <div className="lu-input">
                        <textarea
                          disabled={!ready}
                          aria-label="Mensagem para Lume"
                          rows={2}
                          placeholder="Escreva para a Lume…"
                          maxLength={3000}
                          value={text}
                          onChange={(e) => setText(e.target.value)}
                          onKeyDown={(e) => {
                            if (
                              e.key === "Enter" &&
                              !e.shiftKey &&
                              !e.nativeEvent.isComposing
                            ) {
                              e.preventDefault();
                              textTurn();
                            }
                          }}
                        />
                        <div className="lu-row">
                          <small>
                            {control ? "Controle permitido" : "Você navega"} ·{" "}
                            {live ? "Live" : "Texto"}
                          </small>
                          <button
                            title={
                              busy ? "Interromper resposta" : "Enviar mensagem"
                            }
                            disabled={!busy && !text.trim()}
                            onClick={busy ? interrupt : textTurn}
                          >
                            {busy ? <Square /> : <ArrowUp />}
                          </button>
                        </div>
                      </div>
                    </>
                  )}
                </>
              )}
            </section>
          )}
          {!chat && back && !live && (
            <button className="lu-back" onClick={restore}>
              <ChevronLeft />
              Voltar à conversa
            </button>
          )}
          {!chat && (live || busy || last?.action) && (!back || live) && (
            <div className="lu-bubble">
              <div className="lu-row">
                <small>
                  {live ? (
                    <>
                      {status} · {privacyButton}
                    </>
                  ) : (
                    "Lume"
                  )}
                </small>
                {live ? (
                  micButton
                ) : (
                  <button
                    title="Dispensar"
                    onClick={() => {
                      if (busy) interrupt();
                      setMessages((old) =>
                        old.map((m) => ({ ...m, action: undefined })),
                      );
                    }}
                  >
                    <X />
                  </button>
                )}
              </div>
              <button onClick={() => setView("mini")}>
                {(!live && pointed) ||
                  (answer.length > 175
                    ? answer.slice(0, 170).replace(/\s+\S*$/, "") + "…"
                    : answer) ||
                  (busy ? "Consultando…" : "Pode falar comigo.")}
              </button>
            </div>
          )}
          {view !== "wide" && (
            <button
              className="lu-avatar"
              title="Lume"
              onClick={() =>
                live && !chat ? reveal() : setView(chat ? "avatar" : "mini")
              }
            >
              <img src={avatar} alt="Lume" />
            </button>
          )}
          {tray}
        </>
      )}
    </div>
  );
  return modal?.open ? createPortal(content, modal) : content;
}
