FROM node:24-bookworm-slim
WORKDIR /app
COPY --chown=node:node build.mjs worker.mjs local.mjs application.mjs database.mjs staff.mjs create-admin.mjs ./
COPY --chown=node:node public ./public
COPY --chown=node:node drizzle ./drizzle
COPY --chown=node:node migrations ./migrations
COPY --chown=node:node .openai/hosting.json ./.openai/hosting.json
RUN node build.mjs && install -d -o node -g node -m 0750 /data
USER node
ENV NODE_ENV=production DELMA_PREBUILT=1 DELMA_HOST=0.0.0.0 DELMA_PORT=4173 DELMA_DB_PATH=/data/delma.sqlite
VOLUME ["/data"]
EXPOSE 4173
CMD ["node", "local.mjs"]
