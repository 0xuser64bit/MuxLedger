# syntax=docker/dockerfile:1.7
FROM node:26-bookworm-slim AS builder

WORKDIR /app
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH

RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/* \
  && npm install -g pnpm@12.18.0

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/api/package.json apps/api/package.json
COPY packages/domain/package.json packages/domain/package.json
COPY packages/stellar/package.json packages/stellar/package.json

# The API and the packages it uses, without the web app.
RUN pnpm install --frozen-lockfile --filter '@muxledger/api...'

COPY apps/api apps/api
COPY packages packages

# The build is one bundle per program, so only the runtime dependencies stay.
RUN pnpm --filter @muxledger/api build \
  && rm -rf node_modules apps/api/node_modules packages/*/node_modules \
  && pnpm install --frozen-lockfile --prod --offline --filter '@muxledger/api...'

FROM node:26-bookworm-slim AS runtime

WORKDIR /app
ENV NODE_ENV=production
ENV PATH=/app/node_modules/.bin:$PATH

COPY --from=builder --chown=node:node /app/package.json /app/pnpm-workspace.yaml ./
COPY --from=builder --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/apps/api ./apps/api
COPY --from=builder --chown=node:node /app/packages ./packages

USER node
WORKDIR /app/apps/api
EXPOSE 3001

CMD ["node", "dist/server.js"]
