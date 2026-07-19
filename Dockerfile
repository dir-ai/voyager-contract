# voyager-contract — the cognitive substrate. Ships the demo mission.
#   docker run --rm ghcr.io/dir-ai/voyager-contract demo
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.json ./
RUN npm ci --no-audit --no-fund
COPY src ./src
RUN npm run build
FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY LICENSE README.md ./
ENTRYPOINT ["node", "/app/dist/cli.js"]
CMD ["demo"]
