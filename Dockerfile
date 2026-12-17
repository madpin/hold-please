# syntax=docker/dockerfile:1
FROM oven/bun:1.4.2-alpine@sha256:d888c0ae6c86d7866ff10c5aafdd9077b36aee6455b33dd270fb93c0dd5cef6f AS deps
WORKDIR /repo
COPY package.json bun.lock ./
COPY packages/engine/package.json packages/engine/
COPY packages/scene/package.json packages/scene/
COPY apps/web/package.json apps/web/
COPY apps/server/package.json apps/server/
RUN bun install --frozen-lockfile --registry https://registry.npmjs.org

FROM deps AS build
COPY . .
RUN bun run build && rm apps/server/node_modules/@evan/opus/node/*.node

FROM oven/bun:1.4.2-alpine@sha256:d888c0ae6c86d7866ff10c5aafdd9077b36aee6455b33dd270fb93c0dd5cef6f AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /repo/apps/server/dist/server.js ./server.js
COPY --from=build /repo/apps/server/node_modules/@evan/opus ./node_modules/@evan/opus
COPY --from=build /repo/apps/server/node_modules/opusscript ./node_modules/opusscript
COPY --from=build /repo/apps/server/migrations ./migrations
COPY --from=build /repo/apps/web/dist ./public
RUN mkdir /data && chown bun:bun /data
USER bun
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT:-3000}/healthz" >/dev/null || exit 1
CMD ["bun", "server.js"]
