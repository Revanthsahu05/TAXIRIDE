# ==========================================
# Stage 1: Build Frontend Static Assets
# ==========================================
FROM node:22-slim AS frontend-builder

WORKDIR /app/Frontend

# Copy dependency manifests first for better Docker layer caching
COPY Frontend/package.json Frontend/package-lock.json ./
RUN npm ci

# Copy frontend source and compile production bundle into /app/Frontend/dist
COPY Frontend/ ./

ARG VITE_MAPS_API_KEY=""
ARG VITE_BASE_URL=""
ENV VITE_MAPS_API_KEY=${VITE_MAPS_API_KEY}
ENV VITE_BASE_URL=${VITE_BASE_URL}

RUN npm run build

# ==========================================
# Stage 2: Production Runtime (Backend + SPA)
# ==========================================
FROM node:22-slim AS production

WORKDIR /app/Backend

ENV NODE_ENV=production
ENV PORT=4000

# Install only production backend dependencies (excludes devDependencies & test files)
COPY Backend/package.json Backend/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# Copy backend source and compiled frontend assets from Stage 1
COPY --chown=node:node Backend/ ./
COPY --from=frontend-builder --chown=node:node /app/Frontend/dist /app/Frontend/dist

# Run as unprivileged non-root user
USER node

EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 4000) + '/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "server.js"]
