# repoio-console: production build of the OpenUI5 console (M4), served by nginx. Pinned images (rule 7).
FROM node:20.18.1-alpine AS build
WORKDIR /src
COPY repoio-ui/console/package.json repoio-ui/console/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY repoio-ui/console/ ./
RUN npm run build \
 && find dist -name '*-dbg.js' -delete && find dist -name '*.map' -delete && find dist -name '*.less' -delete \
 && find dist -type f \( -name '*.js' -o -name '*.css' -o -name '*.json' -o -name '*.properties' -o -name '*.svg' \) -size +1k \
      -exec gzip -9 -k {} +

FROM nginx:1.27.5-alpine
COPY docker/console/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /src/dist/ /usr/share/nginx/html/
EXPOSE 8080
