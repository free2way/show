FROM node:22.23.4-bookworm-slim
WORKDIR /app
COPY server.mjs sources.candidates.json ./
COPY docker/*.mjs ./docker/
COPY dist/ ./dist/
USER node
EXPOSE 3443
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 CMD ["node","docker/health.mjs"]
CMD ["node","docker/start.mjs"]
