import type { CollectionChartFormat } from "../../../../packages/contracts/collection-views";
import { useState } from "react";
import { ChartBar, ChartColumn, ChartLine, ChartPie, Hash } from "lucide-react";
import { aggregate, partition, type Column } from "./ViewEngine";
import type { Query } from "../../../../packages/contracts/collection-query";
import { statusChoices, statusValue, type Row } from "./CollectionData";
import type { StatusOption } from "../../../../packages/contracts/collection-status";

const modes = [
  ["horizontal", "Barras horizontais", ChartBar],
  ["vertical", "Barras verticais", ChartColumn],
  ["donut", "Rosca", ChartPie],
  ["line", "Linha", ChartLine],
  ["number", "Número", Hash],
] as const;
const palette = [
  "var(--mare-info)",
  "var(--mare-success)",
  "var(--mare-warning)",
  "var(--muted)",
  "var(--accent)",
];
const fmt = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 3 }).format;
const label = {
  count: "Itens",
  sum: "Soma",
  avg: "Média",
  min: "Mínimo",
  max: "Máximo",
};
const month = new Intl.DateTimeFormat("pt-BR", {
  month: "short",
  year: "2-digit",
  timeZone: "UTC",
});
export function CollectionChart({
  rows,
  edit,
  mode,
  setMode,
  statusOptions,
  config: q = {},
  columns,
}: {
  config?: Query;
  columns?: Map<string, Column>;
  rows: Row[];
  edit: (id: string) => void;
  mode: CollectionChartFormat;
  setMode: (format: CollectionChartFormat) => void;
  statusOptions?: StatusOption[];
}) {
  const [group, setGroup] = useState<string>();

  const statuses = statusChoices(statusOptions);
  const dim: Column = columns?.get(q.dimension ?? "status") ?? {
    id: "status",
    kind: "status",
    label: "Status",
    options: statuses,
    raw: (r) => statusValue(r, statusOptions),
    text: (r) => statusValue(r, statusOptions),
  };
  const metric = columns?.get(q.metric ?? ""),
    series = columns?.get(q.series ?? "");
  const title =
    metric && q.measure && q.measure !== "count"
      ? label[q.measure] + " de " + metric.label
      : "Itens";
  const value = (items: Row[]) => aggregate(items, q, metric);
  const plots = (
    series
      ? partition(rows, series, true, [], true)
      : [{ id: "all", label: "", rows }]
  ).map((plot) => {
    const bins = partition(plot.rows, dim, !!q.hideEmpty, [], true).map(
      (bin, i) => {
        const phase =
          dim.kind === "status" && statuses.find((s) => s.id === bin.id)?.phase;
        return {
          ...bin,
          key: JSON.stringify([plot.id, bin.id]),
          label:
            dim.kind === "date" && bin.id
              ? month.format(new Date(bin.id + "-01T00:00:00Z"))
              : bin.label,
          n: value(bin.rows),
          color: phase
            ? "var(--cv-chart-" + phase + ")"
            : palette[i % palette.length],
        };
      },
    );
    return { ...plot, bins };
  });
  const bins = plots.flatMap((p) => p.bins);
  const max = bins.reduce((m, b) => Math.max(m, b.n), 0);
  const min = bins.reduce((m, b) => Math.min(m, b.n), 0);
  const range = max - min || 1;
  const matches = bins.find((b) => b.key === group)?.rows ?? [];
  const toggle = (id: string) => setGroup(group === id ? undefined : id);
  return (
    <section className="cv-chart cv-chart-surface" aria-label="Gráfico da base">
      <header>
        <div>
          <h4>
            {title + (mode === "number" ? " da vista" : " por " + dim.label)}
          </h4>
          <small>
            {rows.length} {rows.length === 1 ? "item" : "itens"}
          </small>
        </div>
        <div
          className="cv-chart-modes"
          role="group"
          aria-label="Tipo de gráfico"
        >
          {modes.map(([id, label, Icon]) => (
            <button
              type="button"
              key={id}
              aria-label={label}
              title={label}
              aria-pressed={mode === id}
              onClick={() => {
                setMode(id);
                setGroup(undefined);
              }}
            >
              <Icon size={17} aria-hidden="true" />
            </button>
          ))}
        </div>
      </header>
      {!rows.length ? (
        <p className="cv-chart-empty">Nenhum item nesta vista.</p>
      ) : (
        plots.map((plot) => {
          const total = plot.bins.reduce((n, b) => n + b.n, 0);
          let pos = 0;
          const arcs = plot.bins
            .filter((b) => b.n > 0)
            .map((b) => {
              const start = pos;
              pos += (100 * b.n) / total;
              return b.color + " " + start + "% " + pos + "%";
            });
          const points = plot.bins.map(({ n }, i) => ({
            x: ((i + 0.5) * 500) / plot.bins.length,
            y: 132 - ((n - min) * 120) / range,
          }));
          return (
            <section key={plot.id} className="vq-plot">
              {series && (
                <h5>
                  {series.label} · {plot.label}
                </h5>
              )}
              {mode === "number" ? (
                <output className="cv-chart-number">
                  {fmt(value(plot.rows))}
                </output>
              ) : mode === "line" ? (
                <div
                  className="cv-line"
                  style={{ minWidth: plot.bins.length * 80 }}
                >
                  <svg
                    viewBox="0 0 500 144"
                    preserveAspectRatio="none"
                    aria-hidden="true"
                  >
                    {[12, 72, 132].map((y) => (
                      <line key={y} x1="0" x2="500" y1={y} y2={y} />
                    ))}
                    <polyline
                      points={points.map((p) => p.x + "," + p.y).join(" ")}
                    />
                    {points.map((p) => (
                      <circle key={p.x} cx={p.x} cy={p.y} r="4" />
                    ))}
                  </svg>
                  <div className="cv-line-labels">
                    {plot.bins.map((b) => (
                      <button
                        key={b.key}
                        type="button"
                        aria-pressed={group === b.key}
                        onClick={() => toggle(b.key)}
                      >
                        <b>{fmt(b.n)}</b> {b.label}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="cv-chart-plot" data-mode={mode}>
                  {mode === "donut" &&
                    (plot.bins.some((b) => b.n < 0) || !total ? (
                      <p>Use valores positivos para exibir a rosca.</p>
                    ) : (
                      <div
                        className="cv-chart-ring"
                        aria-hidden="true"
                        style={{
                          background: "conic-gradient(" + arcs.join(",") + ")",
                        }}
                      >
                        <b>{fmt(value(plot.rows))}</b>
                      </div>
                    ))}
                  <div
                    className="cv-chart-groups"
                    style={
                      mode === "vertical"
                        ? {
                            gridTemplateColumns:
                              "repeat(" +
                              plot.bins.length +
                              ", minmax(82px,1fr))",
                          }
                        : undefined
                    }
                  >
                    {plot.bins.map((b) => (
                      <button
                        key={b.key}
                        type="button"
                        aria-pressed={group === b.key}
                        style={
                          {
                            "--chart-color": b.color,
                            "--chart-size": (Math.abs(b.n) * 100) / range + "%",
                          } as React.CSSProperties
                        }
                        onClick={() => toggle(b.key)}
                      >
                        <span>{b.label}</span>
                        <i aria-hidden="true">
                          <span
                            style={
                              mode === "horizontal"
                                ? {
                                    marginLeft:
                                      ((Math.min(0, b.n) - min) * 100) / range +
                                      "%",
                                  }
                                : mode === "vertical"
                                  ? {
                                      marginBottom: 0,
                                      position: "absolute",
                                      bottom:
                                        ((Math.min(0, b.n) - min) * 100) /
                                          range +
                                        "%",
                                    }
                                  : undefined
                            }
                          />
                        </i>
                        <b>{fmt(b.n)}</b>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </section>
          );
        })
      )}
      {!!matches.length && (
        <ul className="cv-chart-items">
          {matches.map((row) => (
            <li key={row.id}>
              <button type="button" onClick={() => edit(row.id)}>
                {row.name || "Item sem nome"}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
