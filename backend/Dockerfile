# Build context: repo root (pnpm workspace lockfile lives there).
FROM node:22-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl \
  && rm -rf /var/lib/apt/lists/* && corepack enable
WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY backend/package.json backend/
RUN pnpm install --frozen-lockfile --filter backend

COPY backend/ backend/
RUN cd backend && pnpm exec prisma generate && mkdir -p data && chown node:node data

# shortcut: runs TypeScript through tsx instead of a compiled build, because `tsc` fails on pre-existing errors in jobs/extract-content.ts; switch to `pnpm build` + node once those are fixed.
USER node
WORKDIR /app/backend
ENV NODE_ENV=production PORT=4000
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD node -e "fetch('http://localhost:4000/api/stats').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
CMD ["node_modules/.bin/tsx", "src/server.ts"]
