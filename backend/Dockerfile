# Build context: repo root (pnpm workspace lockfile lives there).
FROM node:22-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl espeak-ng \
  && rm -rf /var/lib/apt/lists/* && corepack enable
WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY backend/package.json backend/
RUN pnpm install --frozen-lockfile --filter backend

# Copy only runtime code/configuration. Build contexts may have owner-only
# modes (600 files/700 directories); do not transfer ownership to the runtime user.
COPY --chown=0:0 backend/src/ backend/src/
COPY --chown=0:0 backend/scripts/ backend/scripts/
COPY --chown=0:0 backend/prisma/ backend/prisma/
COPY --chown=0:0 backend/tsconfig.json backend/tsconfig.json
COPY --chown=0:0 backend/tools/ backend/tools/
ARG READER_DATABASE_ENGINE=sqlite
# Root owns the immutable application and dependencies; only data is writable.
RUN cd backend && node scripts/select-db-provider.mjs "$READER_DATABASE_ENGINE" && pnpm exec prisma generate && chmod -R a+rX,go-w /app && mkdir -p data && chown node:node data && chmod 0700 data

# shortcut: runs TypeScript through tsx instead of a compiled build, because `tsc` fails on pre-existing errors in jobs/extract-content.ts; switch to `pnpm build` + node once those are fixed.
USER node
WORKDIR /app/backend
ENV NODE_ENV=production PORT=4000
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD node -e "fetch('http://localhost:4000/healthz').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
CMD ["sh", "scripts/start.sh"]
