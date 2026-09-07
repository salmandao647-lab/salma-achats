# Dockerfile optimisé et sécurisé pour Salma Achats
FROM node:20-alpine AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000

COPY package*.json ./

RUN npm ci --only=production --ignore-scripts && npm cache clean --force

COPY server.js r2Storage.js ./
COPY public/ ./public/

RUN mkdir -p /app/data && chown -R node:node /app

USER node

EXPOSE 3000

CMD ["node", "server.js"]
