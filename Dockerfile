# Stage 1: Build client
FROM node:22-alpine AS client-build
WORKDIR /app/client
COPY client/package.json client/package-lock.json ./
RUN npm ci
COPY client/ ./
RUN npm run build

# Stage 2: Build server
FROM node:22-alpine AS server-build
WORKDIR /app/server
COPY server/package.json server/package-lock.json ./
RUN npm ci
COPY server/ ./
RUN npx prisma generate
RUN npm run build

# Stage 3: Production
FROM node:22-alpine AS production
RUN apk add --no-cache postgresql-client
WORKDIR /app

# Copy server build and dependencies
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev
COPY --from=server-build /app/server/dist ./dist
COPY --from=server-build /app/server/prisma ./prisma
COPY --from=server-build /app/server/prisma.config.ts ./prisma.config.ts
COPY --from=server-build /app/server/node_modules/.prisma ./node_modules/.prisma
COPY --from=server-build /app/server/node_modules/@prisma ./node_modules/@prisma

# Copy client build
COPY --from=client-build /app/client/dist ./public

# Create uploads directory
RUN mkdir -p /app/uploads

EXPOSE 3002

CMD ["sh", "-c", "echo Waiting for database... && until pg_isready -h fp-db -p 5432 -U fpuser 2>/dev/null; do sleep 1; done && echo Database ready && npx prisma migrate deploy && node dist/index.js"]
