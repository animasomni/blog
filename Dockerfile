# Stage 1: Build static Astro 7 blog natively on builder platform (fast, zero QEMU overhead)
FROM --platform=$BUILDPLATFORM node:24-slim AS builder

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

COPY . .
ARG SITE_PROFILE=animasomni
ENV SITE_PROFILE=${SITE_PROFILE}
ARG PUBLIC_GUESTBOOK_API=/api/guestbook
ENV PUBLIC_GUESTBOOK_API=${PUBLIC_GUESTBOOK_API}

RUN npm run build && npm run verify

# Stage 2: Minimal Nginx runtime (~20 MB) serving static blog + proxying /api/guestbook
FROM nginx:1.27-alpine

LABEL org.opencontainers.image.source="https://github.com/animasomni/blog" \
      org.opencontainers.image.description="animasomni Astro 7 personal blog with built-in /api/guestbook proxy"

COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/dist /usr/share/nginx/html

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1/ >/dev/null || exit 1
