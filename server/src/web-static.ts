import fastifyStatic from "@fastify/static";
import type { FastifyInstance } from "fastify";

const servicePath = /^\/?(?:api|public|orgmap-oidc)(?:\/|$)/;
const assetPath = /^\/assets(?:\/|$)/;

export async function registerWeb(app: FastifyInstance, root: string) {
  app.addHook("onSend", async (request, reply, payload) => {
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header("Referrer-Policy", "strict-origin-when-cross-origin");
    if (reply.statusCode < 400 && assetPath.test(request.url)) {
      reply.header("Cache-Control", "public, max-age=31536000, immutable");
    }
    return payload;
  });
  await app.register(fastifyStatic, {
    root,
    allowedPath: (path) => !servicePath.test(path),
  });
  app.get("/", (_request, reply) => reply.sendFile("landing/index.html"));
  for (const path of ["/landing", "/landing/", "/landing/index.html"]) {
    app.get(path, (_request, reply) => reply.redirect("/"));
  }
  app.setNotFoundHandler((request, reply) => {
    const [path] = request.url.split("?", 1);
    const isPage = (request.method === "GET" || request.method === "HEAD") &&
      !servicePath.test(path) && !assetPath.test(path) && !/\.[^/]+$/.test(path);
    if (isPage) return reply.sendFile("index.html");
    return reply.code(404).send({
      message: `Route ${request.method}:${request.url} not found`,
      error: "Not Found",
      statusCode: 404,
    });
  });
}
