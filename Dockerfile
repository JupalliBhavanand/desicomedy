FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY public ./public
COPY server.mjs readiness.mjs ticket.mjs requests.mjs event-details.mjs ./
ENV NODE_ENV=production PORT=4141
USER node
EXPOSE 4141
CMD ["node","server.mjs"]
