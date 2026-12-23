import { LayoutChoice } from "./LayoutChoice";
import { PropertyScope } from "./PropertyScope";
import type { ItemLayout } from "../../../../packages/contracts/collection-layout";
import type { LucideIcon } from "lucide-react";
import {
  Pin,
  GripVertical,
  Plus,
  X,
  ArrowUp,
  ArrowDown,
  PanelRight,
} from "lucide-react";
import { useContext, useRef, useState, type PointerEvent } from "react";
import type { ItemPropertyLayout } from "../../../../packages/contracts/page-studio";

export type ItemProperty = { id: string; label: string; Icon: LucideIcon };

export function ItemPropertyOrganizer({
  fields,
  layout,
  change,
  label,
  reset,
  shared,
  onApplied,
}: {
  shared?: ItemLayout;
  onApplied?: () => void;
  fields: ItemProperty[];
  layout: ItemPropertyLayout;
  change: (next: ItemPropertyLayout) => void;
  label: string;
  reset: () => void;
}) {
  const scope = useContext(PropertyScope);
  const [busy, save] = useState(false);
  const [error, fail] = useState("");
  const [confirm, ask] = useState(false);
  const [query, search] = useState("");
  const sections = layout.sections ?? [];
  const sectionOptions: [string, string][] = [
    ["", "Sem seção"],
    ...sections.map((s, i): [string, string] => [
      String(i),
      s.name.trim() || "Seção " + (i + 1),
    ]),
  ];
  const pinned = layout.pinned ?? [];
  function toggle(key: "pinned" | "hideEmpty", id: string) {
    const selected = layout[key] ?? [];
    change({
      ...layout,
      [key]: selected.includes(id)
        ? selected.filter((v) => v !== id)
        : [...selected, id],
      ...(key === "pinned" && !selected.includes(id)
        ? { hidden: layout.hidden.filter((v) => v !== id) }
        : {}),
    });
  }
  async function publish() {
    if (!scope || busy) return;
    save(true);
    fail("");
    try {
      const problem = await scope.update({
        itemLayout: { ...layout, revision: crypto.randomUUID() },
        expectedLayout: shared,
      });
      if (problem) fail(problem);
      else onApplied?.();
    } catch {
      fail("O layout não foi aplicado. Tente novamente.");
    } finally {
      save(false);
    }
  }
  const list = useRef<HTMLUListElement>(null);
  const gesture = useRef<{ id: string; pointer: number } | undefined>(
    undefined,
  );
  const [target, setTarget] = useState<string>();
  const [announcement, announce] = useState("");
  const hidden = new Set(layout.hidden);

  function move(source: string, destination: string | undefined) {
    const from = layout.order.indexOf(source);
    const to =
      destination === undefined ? -1 : layout.order.indexOf(destination);
    if (from < 0 || to < 0 || from === to) return;
    const order = [...layout.order];
    order.splice(from, 1);
    order.splice(to, 0, source);
    change({ ...layout, order });
    announce(
      (fields[from]?.label ?? "Propriedade") +
        " · " +
        (to + 1) +
        " de " +
        order.length,
    );
  }

  function targetAt(event: PointerEvent<HTMLButtonElement>) {
    const row = event.currentTarget.ownerDocument
      .elementFromPoint(event.clientX, event.clientY)
      ?.closest<HTMLElement>("[data-item-property]");
    return row && list.current?.contains(row)
      ? row.dataset.itemProperty
      : undefined;
  }

  function end() {
    gesture.current = undefined;
    setTarget(undefined);
  }

  return (
    <div className="base-item-organizer" aria-label={label}>
      <div className="bio-controls">
        <button
          type="button"
          aria-pressed={!!layout.panel}
          onClick={() => change({ ...layout, panel: !layout.panel })}
        >
          <PanelRight size={15} />
          Painel lateral
        </button>
        <button
          type="button"
          disabled={sections.length >= 32}
          onClick={() =>
            change({
              ...layout,
              sections: [
                ...sections,
                { name: "Seção " + (sections.length + 1), fields: [] },
              ],
            })
          }
        >
          <Plus size={15} />
          Nova seção
        </button>
      </div>
      {sections.map((section, i) => (
        <div key={i} className="bio-section">
          <input
            aria-label={"Nome da seção " + (i + 1)}
            maxLength={72}
            value={section.name}
            onChange={(e) =>
              change({
                ...layout,
                sections: sections.map((s, j) =>
                  i === j ? { ...s, name: e.target.value } : s,
                ),
              })
            }
          />
          <button
            type="button"
            aria-pressed={!!section.collapsed}
            onClick={() =>
              change({
                ...layout,
                sections: sections.map((s, j) =>
                  i === j ? { ...s, collapsed: !s.collapsed } : s,
                ),
              })
            }
          >
            {section.collapsed ? "Recolhida" : "Aberta"}
          </button>
          {sections.length > 1 &&
            ([-1, 1] as const).map((step) => (
              <button
                type="button"
                key={step}
                aria-label={(step < 0 ? "Subir " : "Descer ") + section.name}
                disabled={!sections[i + step]}
                onClick={() => {
                  const next = [...sections];
                  next.splice(i, 1);
                  next.splice(i + step, 0, section);
                  change({ ...layout, sections: next });
                }}
              >
                {step < 0 ? <ArrowUp size={13} /> : <ArrowDown size={13} />}
              </button>
            ))}
          <button
            type="button"
            aria-label={"Desagrupar " + section.name}
            title="Desagrupar propriedades"
            onClick={() =>
              change({
                ...layout,
                sections: sections.filter((_, j) => j !== i),
              })
            }
          >
            <X size={15} />
          </button>
        </div>
      ))}
      {fields.length > 8 && (
        <input
          className="bio-filter"
          aria-label="Buscar propriedades"
          type="search"
          placeholder="Buscar propriedades…"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
      )}
      <ul ref={list}>
        {fields.map(({ id, label, Icon }, index) => (
          <li
            key={id}
            hidden={!label.toLowerCase().includes(query.trim().toLowerCase())}
            data-item-property={id}
            data-drop={
              target === id && gesture.current?.id !== id
                ? layout.order.indexOf(gesture.current?.id ?? "") < index
                  ? "after"
                  : "before"
                : undefined
            }
          >
            <button
              type="button"
              className="base-item-grip"
              aria-label={"Mover " + label}
              title="Arrastar ou usar Alt + ↑ / ↓"
              aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
              onKeyDown={(event) => {
                if (
                  !event.altKey ||
                  !["ArrowUp", "ArrowDown"].includes(event.key)
                )
                  return;
                event.preventDefault();
                move(
                  id,
                  layout.order[index + (event.key === "ArrowUp" ? -1 : 1)],
                );
              }}
              onPointerDown={(event) => {
                if (event.button !== 0 || !event.isPrimary) return;
                event.preventDefault();
                event.currentTarget.focus({ preventScroll: true });
                event.currentTarget.setPointerCapture(event.pointerId);
                gesture.current = { id, pointer: event.pointerId };
              }}
              onPointerMove={(event) => {
                if (gesture.current?.pointer === event.pointerId)
                  setTarget(targetAt(event));
              }}
              onPointerUp={(event) => {
                if (gesture.current?.pointer !== event.pointerId) return;
                const destination = targetAt(event);
                end();
                move(id, destination);
              }}
              onPointerCancel={end}
              onLostPointerCapture={end}
            >
              <GripVertical size={15} aria-hidden="true" />
            </button>
            <label>
              <Icon size={15} aria-hidden="true" />
              <span>{label}</span>
              <input
                type="checkbox"
                aria-label={"Mostrar " + label}
                checked={!hidden.has(id)}
                onChange={(event) =>
                  change({
                    ...layout,
                    hidden: event.target.checked
                      ? layout.hidden.filter((field) => field !== id)
                      : [...layout.hidden, id],
                  })
                }
              />
            </label>
            <div className="bio-details">
              <button
                type="button"
                aria-label={"Fixar " + label + " no início das propriedades"}
                title="Fixar no início das propriedades"
                aria-pressed={pinned.includes(id)}
                disabled={!pinned.includes(id) && pinned.length >= 15}
                onClick={() => toggle("pinned", id)}
              >
                <Pin size={14} />
              </button>
              <button
                type="button"
                aria-label={"Ocultar " + label + " quando vazia"}
                aria-pressed={layout.hideEmpty?.includes(id) ?? false}
                onClick={() => toggle("hideEmpty", id)}
              >
                Ocultar se vazia
              </button>
              {!!sections.length && (
                <LayoutChoice
                  label={"Seção de " + label}
                  options={sectionOptions}
                  selected={String(
                    sections.findIndex((s) => s.fields.includes(id)),
                  ).replace("-1", "")}
                  onChange={(v) =>
                    change({
                      ...layout,
                      pinned: pinned.filter((k) => k !== id),
                      sections: sections.map((s, i) => ({
                        ...s,
                        fields:
                          String(i) === v
                            ? [...s.fields.filter((k) => k !== id), id]
                            : s.fields.filter((k) => k !== id),
                      })),
                    })
                  }
                />
              )}
            </div>
          </li>
        ))}
      </ul>
      <div className="bio-controls">
        <button type="button" className="base-item-reset" onClick={reset}>
          Restaurar padrão
        </button>
        {scope && onApplied && !confirm && (
          <button type="button" onClick={() => ask(true)}>
            Aplicar a todos os itens
          </button>
        )}
      </div>
      {confirm && (
        <div className="bio-confirm">
          <p>
            Substituir a organização de todos os itens desta base? Novos itens
            também seguirão este layout.
          </p>
          <div className="bio-controls">
            <button type="button" disabled={busy} onClick={() => ask(false)}>
              Cancelar
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void publish()}
            >
              {busy ? "Aplicando…" : "Aplicar layout à base"}
            </button>
          </div>
          {error && <p role="alert">{error}</p>}
        </div>
      )}
      <span role="status" className="base-item-announcement">
        {announcement}
      </span>
    </div>
  );
}
