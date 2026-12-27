FROM node:24-slim AS builder

RUN set -ex; \
    apt-get update; \
    apt-get install -y --no-install-recommends git; \
    rm -rf /var/lib/apt/lists/*

WORKDIR /home/node/app
RUN chown node:node /home/node/app

COPY --chown=node:node package.json pnpm-lock.yaml ./
RUN npm install --global "$(node -p "require('./package.json').packageManager")"

USER node
RUN pnpm install --frozen-lockfile

COPY --chown=node:node .git                        .git
COPY --chown=node:node tsconfig.json               tsconfig.json
COPY --chown=node:node src                         src
COPY --chown=node:node vite.config.mjs             vite.config.mjs
COPY --chown=node:node scripts/licences.mjs        scripts/licences.mjs
COPY --chown=node:node LICENSE                     LICENSE

RUN pnpm run build

FROM nginx:1.18-alpine

COPY --chown=nginx:nginx --from=builder /home/node/app/build /usr/share/nginx/html/
COPY ./nginx/default.conf /etc/nginx/conf.d/default.conf
