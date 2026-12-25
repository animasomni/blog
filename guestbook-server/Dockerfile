FROM node:24-alpine

LABEL org.opencontainers.image.source="https://github.com/animasomni/blog" \
      org.opencontainers.image.description="Zero-dependency SQLite guestbook persistence API for animasomni blog"

WORKDIR /app
COPY server.mjs ./

RUN mkdir -p /data && chown -R node:node /app /data
USER node

ENV NODE_ENV=production \
    PORT=8787 \
    DB_PATH=/data/guestbook.db

EXPOSE 8787
VOLUME ["/data"]

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8787/health >/dev/null || exit 1

CMD ["node", "server.mjs"]
