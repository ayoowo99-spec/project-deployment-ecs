# Pinned minor version rather than :latest so builds are reproducible.
FROM node:20-alpine

# Small init process so signals reach Node and zombie processes get reaped.
RUN apk add --no-cache tini

WORKDIR /usr/src/app

# Copy manifests first so dependency layers cache independently of source changes.
COPY app/package*.json ./
RUN npm install --omit=dev && npm cache clean --force

COPY app/ ./

ENV NODE_ENV=production
ENV PORT=8080

# Run as the unprivileged user that ships with the base image.
USER node

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget --quiet --tries=1 --spider http://127.0.0.1:8080/health || exit 1

ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "server.js"]
