# The API's front door as one container (Cloud Run). It holds no database access: the platform's app answers.
FROM node:22-bookworm-slim AS build
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@9.15.9 --activate
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN pnpm build && pnpm prune --prod

FROM node:22-bookworm-slim
WORKDIR /app
# The commit the image was built from (cloudbuild.yaml passes it): /health names it.
ARG APP_COMMIT=
ENV NODE_ENV=production APP_ENV=production PORT=8080 APP_COMMIT=$APP_COMMIT
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --chown=node:node package.json ./
USER node
EXPOSE 8080
CMD ["node", "dist/index.js"]
