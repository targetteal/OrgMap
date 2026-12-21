import type { FastifyInstance, FastifyRequest } from "fastify";
import {
  emptyHistogram,
  validHistogram,
  uxMetrics,
  limitsMs,
} from "../../packages/contracts/ux-metrics.js";

// Each process publishes only merged counters. No individual events in logs.
export function registerUxMetrics(
  app: FastifyInstance,
  authenticate: (req: FastifyRequest) => Promise<unknown>,
  percent = Number(process.env.ORGMAP_UX_SAMPLE_PERCENT),
  emit: (value: object) => void = (value) =>
    console.info(JSON.stringify(value)),
) {
  if (!Number.isInteger(percent) || percent < 1 || percent > 100) return;
  let counts = emptyHistogram();
  let reports = 0;
  const flush = () => {
    if (reports)
      emit({
        event: "orgmap.ux.v1",
        reports,
        limitsMs,
        metrics: Object.fromEntries(
          uxMetrics.map((key, i) => [key, counts[i]]),
        ),
      });
    reports = 0;
    counts = emptyHistogram();
  };
  const timer = setInterval(flush, 60000);
  timer.unref();
  app.addHook("onClose", async () => {
    clearInterval(timer);
    flush();
  });
  app.addHook("onSend", async (req, reply, payload) => {
    if (
      req.method === "GET" &&
      req.routeOptions.url === "/api/v1/me" &&
      reply.statusCode === 200
    )
      reply.header("X-OrgMap-UX-Sample", String(percent));
    return payload;
  });
  app.post("/api/v1/ux-metrics", { bodyLimit: 512 }, async (req, reply) => {
    const data = req.body;
    if (!validHistogram(data)) return reply.code(400).send();
    // No per-user bookkeeping or unbounded map. Shed excess telemetry first.
    if (reports >= 1000) return reply.code(429).send();
    await authenticate(req);
    data.forEach((row, i) =>
      row.forEach((n, j) => {
        counts[i][j] += n;
      }),
    );
    reports++;
    return reply.code(204).send();
  });
}
