import {
  emptyHistogram,
  limitsMs,
  uxMetrics,
  type UxMetric,
} from "../../packages/contracts/ux-metrics.js";

export function counters() {
  let values = emptyHistogram();
  let dirty = false;
  return {
    record(metric: UxMetric, ms = 0) {
      if (!Number.isFinite(ms) || ms < 0) return;
      const row = values[uxMetrics.indexOf(metric)];
      const i = limitsMs.filter((limit) => ms > limit).length;
      row[i] = Math.min(10000, row[i] + 1);
      dirty = true;
    },
    take() {
      if (!dirty) return;
      const batch = values;
      values = emptyHistogram();
      dirty = false;
      return batch;
    },
  };
}

// One observer per sampled document. Ignore time spent in background tabs.
export function observeUx(send: (batch: number[][]) => void) {
  const { record, take } = counters();
  const starts = new Map<UxMetric, number>();
  const selectors = [
    ["workspaceCover", "dialog.workspace-access[open]"],
    ["chatCover", ".conversation-privacy"],
    [
      "moduleWait",
      ".fluxer-boot-overlay,.loading-screen,.co-opening,.gov-loading,[data-workspace-loading]",
    ],
  ] as const;
  let raf = 0;
  function check() {
    raf = 0;
    const now = performance.now();
    for (const [key, selector] of selectors) {
      const start = starts.get(key);
      const el = document.querySelector(selector);
      if (el?.getClientRects().length) {
        if (start === undefined) starts.set(key, now);
      } else if (start !== undefined) {
        record(key, now - start);
        starts.delete(key);
      }
    }
  }
  const schedule = () => {
    if (!document.hidden && !raf) raf = requestAnimationFrame(check);
  };
  const interesting = selectors.map(([, selector]) => selector).join(",");
  const observer = new MutationObserver((changes) => {
    if (raf || document.hidden) return;
    // Editing a paragraph or moving cards should not scan the whole document.
    for (const change of changes) {
      if (change.type === "attributes" || starts.size) return schedule();
      for (const node of change.addedNodes) {
        if (
          node instanceof Element &&
          (node.matches(interesting) || node.querySelector(interesting))
        )
          return schedule();
      }
    }
  });
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["open", "hidden"],
  });
  const events: PerformanceObserver[] = [];
  for (const type of ["event", "layout-shift"]) {
    if (!window.PerformanceObserver?.supportedEntryTypes?.includes(type))
      continue;
    const monitor = new PerformanceObserver((list) => {
      for (const item of list.getEntries()) {
        if (type === "event") record("interaction", item.duration);
        else {
          const shift = item as PerformanceEntry & {
            hadRecentInput: boolean;
            value: number;
          };
          if (!shift.hadRecentInput && shift.value >= 0.1)
            record("layoutShift");
        }
      }
    });
    try {
      monitor.observe({ type });
    } catch {
      monitor.disconnect();
      continue;
    }
    events.push(monitor);
  }
  const flush = () => {
    const batch = take();
    if (batch) send(batch);
  };
  const visibility = () => {
    if (document.hidden) {
      cancelAnimationFrame(raf);
      raf = 0;
      starts.clear();
      flush();
    } else schedule();
  };
  const error = () => record("error");
  const load = (ev: Event) => {
    if (ev.target instanceof HTMLIFrameElement) record("frameLoad");
  };
  const timer = window.setInterval(flush, 60000);
  window.addEventListener("error", error);
  window.addEventListener("unhandledrejection", error);
  document.addEventListener("visibilitychange", visibility);
  document.addEventListener("load", load, true);
  schedule();
  return () => {
    observer.disconnect();
    events.forEach((item) => item.disconnect());
    cancelAnimationFrame(raf);
    window.clearInterval(timer);
    window.removeEventListener("error", error);
    window.removeEventListener("unhandledrejection", error);
    document.removeEventListener("visibilitychange", visibility);
    document.removeEventListener("load", load, true);
  };
}
