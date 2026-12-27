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

FROM docker.io/library/nginx:stable-alpine@sha256:83cc137be6094da4a311e2882a048eb15d463ff06250f4c05dd611d27468bdce

COPY --chown=nginx:nginx --from=builder /home/node/app/build /usr/share/nginx/html/
COPY ./nginx/default.conf /etc/nginx/conf.d/default.conf
