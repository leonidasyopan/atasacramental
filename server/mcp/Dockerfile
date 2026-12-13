FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/mcp/package.json server/mcp/package.json
RUN npm ci
COPY scripts/build-mcp.mjs scripts/build-mcp.mjs
COPY server/mcp server/mcp
COPY src/services/ataData.js src/services/ataData.js
COPY src/utils/meetingRules.js src/utils/meetingRules.js
RUN npm run mcp:build

FROM node:24-bookworm-slim AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/mcp/package.json server/mcp/package.json
RUN npm ci --omit=dev --workspace=@atasacramental/mcp --include-workspace-root=false

FROM node:24-bookworm-slim
ENV NODE_ENV=production MCP_BIND_HOST=0.0.0.0 PORT=8080
WORKDIR /app
COPY --from=dependencies --chown=node:node /app/node_modules node_modules
COPY --from=dependencies --chown=node:node /app/server/mcp server/mcp
COPY --from=build --chown=node:node /app/package.json package.json
COPY --from=build --chown=node:node /app/dist-mcp dist-mcp
USER node
EXPOSE 8080
CMD ["node", "dist-mcp/index.js"]
