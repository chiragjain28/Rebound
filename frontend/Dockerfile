# syntax=docker/dockerfile:1

FROM node:20-bookworm-slim AS builder
WORKDIR /app

ARG NEXT_PUBLIC_API_URL=https://www.reboundclubs.in/api
ARG NEXT_PUBLIC_WS_URL=wss://www.reboundclubs.in/ws
ENV NEXT_PUBLIC_API_URL=${NEXT_PUBLIC_API_URL}
ENV NEXT_PUBLIC_WS_URL=${NEXT_PUBLIC_WS_URL}

# Root package.json satisfies "rebound-erp": "file:.." dependency in frontend/package.json
COPY package.json ./package.json
COPY frontend/package.json frontend/package-lock.json ./frontend/

WORKDIR /app/frontend
RUN npm ci

COPY frontend/ ./
RUN NODE_OPTIONS="--max-old-space-size=2048" npm run build && npm prune --omit=dev

FROM node:20-bookworm-slim AS runner
WORKDIR /app/frontend

ENV NODE_ENV=production
ENV PORT=3000
ENV TZ=Asia/Kolkata

COPY --from=builder /app/package.json /app/package.json
COPY --from=builder /app/frontend/package.json ./package.json
COPY --from=builder /app/frontend/node_modules ./node_modules
COPY --from=builder /app/frontend/.next ./.next
COPY --from=builder /app/frontend/public ./public

EXPOSE 3000

CMD ["npm", "start"]
