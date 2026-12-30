FROM node:24-bookworm-slim AS ui
WORKDIR /build
COPY frontend/package*.json ./
RUN npm ci --no-audit
COPY frontend/ .
RUN npm run build

FROM caddy:2-alpine AS edge
COPY --from=ui /build/dist /srv
COPY Caddyfile /etc/caddy/Caddyfile

FROM python:3.13-slim AS backend
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
COPY backend/requirements*.txt backend/
RUN pip install --no-cache-dir -r backend/requirements-postgres.txt
COPY backend/ backend/
COPY --from=ui /build/dist /app/frontend/dist
RUN useradd --system --uid 10001 --no-create-home commandx && \
    mkdir -p backend/allocated_servers backend/media logs && \
    chown -R commandx:commandx backend/allocated_servers backend/media logs
USER commandx
WORKDIR /app/backend
CMD ["sh","-c","python manage.py migrate --noinput && exec waitress-serve --listen=0.0.0.0:8765 --threads=8 --max-request-body-size=12582912 commandx.wsgi:application"]
