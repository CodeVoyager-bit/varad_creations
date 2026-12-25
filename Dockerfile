# Built and run by Coolify. The build reads the catalogue from the live database, so MONGODB_URI,
# BETTER_AUTH_SECRET and NEXT_PUBLIC_SITE_URL must also be available at build time. Turn on "Use Docker
# Build Secrets" there: they are then mounted for each RUN and never stored in the image.
FROM node:22-bookworm-slim
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci --include=dev
COPY . .
RUN npm run build && chown -R node:node .next
ENV NODE_ENV=production
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=5s --start-period=30s --retries=5 CMD ["node", "-e", "fetch('http://127.0.0.1:3000/robots.txt').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node_modules/.bin/next", "start"]
