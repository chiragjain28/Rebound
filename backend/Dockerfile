# syntax=docker/dockerfile:1

FROM node:20-bookworm-slim AS builder
WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

# Root package.json satisfies "rebound-erp": "file:.." dependency in backend/package.json
COPY package.json ./package.json
COPY backend/package.json backend/package-lock.json ./backend/

WORKDIR /app/backend
RUN npm ci

COPY backend/ ./
RUN npx prisma generate && npm run build && npm prune --omit=dev

FROM node:20-bookworm-slim AS runner
WORKDIR /app/backend

ENV NODE_ENV=production
ENV TZ=Asia/Kolkata

RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

COPY --from=builder /app/package.json /app/package.json
COPY --from=builder /app/backend/package.json ./package.json
COPY --from=builder /app/backend/node_modules ./node_modules
COPY --from=builder /app/backend/dist ./dist
COPY --from=builder /app/backend/prisma ./prisma
COPY --from=builder /app/backend/scripts ./scripts

EXPOSE 3001

CMD ["sh", "-c", "npx prisma db push --skip-generate && exec node dist/index.js"]
