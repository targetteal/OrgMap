ARG NODE_IMAGE=node:24-bookworm-slim
ARG FLUXER_REPO=https://github.com/fluxerapp/fluxer.git
ARG FLUXER_COMMIT=73f52a332d410bdb102bb266075560c2af54d987

# Stage 1: Build the Maré-themed Fluxer web client with runtime-injected origins.
FROM --platform=$BUILDPLATFORM ${NODE_IMAGE} AS fork-builder
ARG FLUXER_REPO
ARG FLUXER_COMMIT
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates curl clang llvm lld python3 make g++ pkg-config \
  && rm -rf /var/lib/apt/lists/* \
  && curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal \
  && corepack enable
ENV PATH="/root/.cargo/bin:${PATH}"
WORKDIR /build
RUN git init /build/upstream \
  && git -C /build/upstream remote add origin "${FLUXER_REPO}" \
  && git -C /build/upstream fetch --depth 1 origin "${FLUXER_COMMIT}" \
  && git -C /build/upstream checkout FETCH_HEAD \
  && cd /build/upstream \
  && rustup target add wasm32-unknown-unknown
RUN cd /build/upstream && pnpm install --frozen-lockfile
RUN cd /build/upstream/fluxer_app && pnpm codegen
RUN mkdir -p /build/orgmap \
  && cd /build/orgmap \
  && npm init -y >/dev/null 2>&1 \
  && npm install --no-audit --no-fund --ignore-scripts lucide-react@0.468.0
COPY web/public/landing/manrope.woff2 /build/orgmap/web/public/landing/manrope.woff2
COPY packages/contracts/fluxer-bridge.ts /build/orgmap/packages/contracts/fluxer-bridge.ts
COPY ops/fluxer/apply-local-fork.mjs ops/fluxer/visual-icons.mjs ops/fluxer/navigation.mjs ops/fluxer/navigation.css ops/fluxer/navigation.tsx ops/fluxer/space-dialog.mjs ops/fluxer/embedded-boot.mjs ops/fluxer/pre-login.mjs ops/fluxer/conversation-start.mjs ops/fluxer/embedded-client.ts ops/fluxer/inline-sso.ts ops/fluxer/mare.css ops/fluxer/local-origins.mjs ops/fluxer/governance-composer.mjs ops/fluxer/friend-identities.mjs ops/fluxer/OrgMapTopicTitle.tsx /build/orgmap/ops/fluxer/
ARG ORGMAP_FLUXER_DEFER_BOOT=0
RUN ORGMAP_FLUXER_RUNTIME_CONFIG=1 \
    ORGMAP_FLUXER_UPSTREAM=/build/upstream \
    node /build/orgmap/ops/fluxer/apply-local-fork.mjs
RUN cd /build/upstream/fluxer_app \
  && FLUXER_OFFLINE=1 node_modules/.bin/rspack build --mode production \
  && node_modules/.bin/tsx scripts/build-sw.mjs
COPY ops/fluxer/precompress.mjs /build/orgmap/ops/fluxer/
RUN node /build/orgmap/ops/fluxer/precompress.mjs /build/upstream/fluxer_app/dist/assets

# Stage 2 (proxy-only): Lightweight runtime without compiling upstream Fluxer.
FROM ${NODE_IMAGE} AS proxy-only
WORKDIR /app/ops/fluxer
COPY ops/fluxer/edge-proxy.mjs ops/fluxer/bootstrap.mjs ops/fluxer/sso-discovery.mjs ops/fluxer/attachment-refresh.mjs ops/fluxer/mare.css ./
RUN groupadd -g 1000 orgmap || true && useradd -u 1000 -g 1000 -m orgmap 2>/dev/null || true
USER 1000:1000
EXPOSE 8080
HEALTHCHECK --interval=5s --timeout=4s --retries=12 CMD node -e "fetch('http://127.0.0.1:8080/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["node", "/app/ops/fluxer/edge-proxy.mjs"]

# Stage 3 (default): Full production orgmap-fluxer-edge with Maré-forked dist.
FROM proxy-only AS runtime
USER root
COPY --from=fork-builder /build/upstream/fluxer_app/dist /app/fluxer-dist
RUN chown -R 1000:1000 /app/fluxer-dist
ENV ORGMAP_FLUXER_FORK_DIST=/app/fluxer-dist
USER 1000:1000
