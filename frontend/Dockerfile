# Build context: repo root (pnpm workspace lockfile lives there).
FROM node:22-slim AS build
RUN corepack enable
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY frontend/package.json frontend/
RUN pnpm install --frozen-lockfile --filter frontend
COPY frontend/ frontend/
# Both are baked in at build time: the browser calls /api on the same origin, and Next forwards it to the backend container.
ENV NEXT_PUBLIC_API_URL="" BACKEND_URL=http://news-reader-backend:4000
# Google Drive book library (browser-side). Public values, not secrets; empty means the library shows "not set up".
ARG NEXT_PUBLIC_GOOGLE_CLIENT_ID="" NEXT_PUBLIC_GOOGLE_API_KEY="" NEXT_PUBLIC_GOOGLE_APP_ID=""
ENV NEXT_PUBLIC_GOOGLE_CLIENT_ID=$NEXT_PUBLIC_GOOGLE_CLIENT_ID NEXT_PUBLIC_GOOGLE_API_KEY=$NEXT_PUBLIC_GOOGLE_API_KEY NEXT_PUBLIC_GOOGLE_APP_ID=$NEXT_PUBLIC_GOOGLE_APP_ID
RUN pnpm --filter frontend build

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production PORT=4001 HOSTNAME=0.0.0.0
COPY --from=build --chown=node:node /app/frontend/.next/standalone ./
COPY --from=build --chown=node:node /app/frontend/.next/static ./frontend/.next/static
COPY --from=build --chown=node:node /app/frontend/public ./frontend/public
USER node
EXPOSE 4001
# The server's auto-deploy waits for this to turn healthy and rolls back if it doesn't.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD node -e "fetch('http://localhost:4001/').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
CMD ["node", "frontend/server.js"]
