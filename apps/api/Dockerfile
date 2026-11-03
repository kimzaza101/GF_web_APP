# syntax=docker/dockerfile:1

# Keep the Node version aligned with .nvmrc; use the repository root as context.
FROM node:24.18.0-bookworm-slim AS base
WORKDIR /app

FROM base AS manifests
RUN npm install --global npm@11.12.1 --no-audit --no-fund
COPY package.json package-lock.json ./
COPY apps/api/package.json ./apps/api/package.json
COPY apps/client/package.json ./apps/client/package.json
COPY packages/contracts/package.json ./packages/contracts/package.json
COPY packages/behavior-planner/package.json ./packages/behavior-planner/package.json

FROM manifests AS build
RUN --mount=type=cache,target=/root/.npm \
    npm ci --workspace @secretary/api --workspace @secretary/contracts \
    --workspace @secretary/behavior-planner \
    --include-workspace-root --no-audit --no-fund
COPY packages/contracts/src ./packages/contracts/src
COPY packages/contracts/tsconfig.json ./packages/contracts/tsconfig.json
COPY packages/behavior-planner/src ./packages/behavior-planner/src
COPY packages/behavior-planner/tsconfig.json ./packages/behavior-planner/tsconfig.json
COPY apps/api/src ./apps/api/src
COPY apps/api/tsconfig.json apps/api/tsconfig.build.json ./apps/api/
RUN npm run build:contracts && npm run build:behavior && npm run build:api

FROM manifests AS production-dependencies
RUN --mount=type=cache,target=/root/.npm \
    npm ci --omit=dev --ignore-scripts \
    --workspace @secretary/api --workspace @secretary/contracts \
    --workspace @secretary/behavior-planner \
    --include-workspace-root --no-audit --no-fund

FROM base AS runtime
RUN apt-get update \
    && apt-get install --yes --no-install-recommends ca-certificates poppler-utils \
    && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3001 \
    SYSTEM_ALLOW_PUBLIC_BIND=true \
    SYSTEM_DATA_BACKEND=local \
    AI_PROVIDER=openai_compat \
    AI_GATEWAY_URL=http://127.0.0.1:3002 \
    AI_VECTOR_MEMORY_ENABLED=false \
    AI_AUTOMATIC_MEMORY_ENABLED=false \
    LOCAL_DOCUMENT_PDFTOTEXT_PATH=/usr/bin/pdftotext
COPY --from=production-dependencies /app/node_modules ./node_modules
# Gateway imports ajv-formats at runtime; the root currently lists it as a dev
# dependency. Copy its lockfile-installed package without changing owned manifests.
COPY --from=build /app/node_modules/ajv-formats ./node_modules/ajv-formats
COPY --from=manifests /app/package.json ./package.json
COPY --from=manifests /app/apps/api/package.json ./apps/api/package.json
COPY --from=manifests /app/packages/contracts/package.json ./packages/contracts/package.json
COPY --from=manifests /app/packages/behavior-planner/package.json ./packages/behavior-planner/package.json
COPY --from=build /app/apps/api/dist ./apps/api/dist
COPY --from=build /app/packages/contracts/dist ./packages/contracts/dist
COPY --from=build /app/packages/behavior-planner/dist ./packages/behavior-planner/dist
COPY packages/contracts/schemas ./packages/contracts/schemas
COPY infra/home-ai-gateway/package.json ./infra/home-ai-gateway/package.json
COPY infra/home-ai-gateway/src ./infra/home-ai-gateway/src
COPY infra/system-api/start.mjs ./infra/system-api/start.mjs
USER node
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
    CMD ["node", "-e", "fetch('http://127.0.0.1:' + process.env.PORT + '/health', {signal: AbortSignal.timeout(3000)}).then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]
CMD ["node", "infra/system-api/start.mjs"]
