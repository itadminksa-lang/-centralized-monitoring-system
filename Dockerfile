# ==============================================================================
# Central Control Plane — Standalone Production Dockerfile
# ==============================================================================
# Multi-stage production container for Google Cloud Run / standalone container hosting.
# Runs the compiled full-stack Control Plane (API + SPA dashboard) on Node 22 LTS.

# --- Stage 1: Build & Bundle ---
FROM node:22-alpine AS builder

WORKDIR /app

# Install build dependencies
COPY package*.json ./
RUN npm ci

# Copy full application source
COPY . .

# Compile frontend SPA and backend bundle
RUN npm run build

# --- Stage 2: Production Runtime ---
FROM node:22-alpine AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=8080

# Install production dependencies only
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

# Copy compiled assets and server bundle from builder stage
COPY --from=builder /app/dist ./dist

# Non-root security user
USER node

# Default Cloud Run ingress port
EXPOSE 8080

# Production entrypoint
CMD ["node", "dist/server.cjs"]
