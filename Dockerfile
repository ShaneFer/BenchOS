FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package*.json ./
COPY prisma ./prisma
RUN npm ci --no-audit && npm run generate
COPY . .
RUN npm run build
ENV NODE_ENV=production BIND=0.0.0.0 PORT=8080
USER node
EXPOSE 8080
CMD ["sh","-c","npm run migrate && exec node --import tsx api/server.ts"]
