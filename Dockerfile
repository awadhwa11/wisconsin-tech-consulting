# Fund ops toolkit: app + API in one small container. No npm install needed.
FROM node:22-alpine
WORKDIR /app
COPY index.html ./
COPY css ./css
COPY js ./js
COPY vendor ./vendor
COPY server ./server
ENV PORT=8787 DATA_DIR=/data TRUST_PROXY=1 NODE_ENV=production
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:8787/healthz || exit 1
CMD ["node", "server/server.js"]
