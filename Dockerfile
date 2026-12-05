FROM node:20-alpine AS builder

WORKDIR /usr/src/app

COPY package*.json ./
RUN npm ci

COPY tsconfig*.json ./
COPY src/ ./src/

RUN npm run build

# ---

FROM node:20-alpine AS runner

WORKDIR /usr/src/app

COPY package*.json ./
RUN npm ci --omit=dev

COPY --from=builder /usr/src/app/dist ./dist

# Default env var paths (overridden by docker-compose environment section)
ENV HELIOS_CREDENTIAL_FILE=/data/helios.account.json
ENV GOOGLE_CREDENTIALS_PATH=/data/google-sa.json
ENV GOOGLE_CHAT_KOPPELINGEN=/data/chat-koppelingen.json
ENV PORT=3001

EXPOSE 3001

CMD ["node", "dist/main.js"]
