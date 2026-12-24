#!/usr/bin/env bash
set -euo pipefail

APP_ROOT="$(pwd)"
PORT="${PORT:-8080}"

echo "[start] Preparing Laravel directories..."
mkdir -p storage/framework/{sessions,views,cache} storage/logs bootstrap/cache /tmp/nginx_{client_body,proxy,fastcgi,uwsgi,scgi}
chmod -R 775 storage bootstrap/cache || true

if [ ! -L public/storage ]; then
    echo "[start] Creating storage symlink..."
    php artisan storage:link || true
fi

echo "[start] Running database migrations..."
php artisan migrate --force

echo "[start] Optimizing Laravel caches..."
php artisan optimize:clear
php artisan optimize

echo "[start] Locating Nginx config includes..."
NGINX_BIN="$(command -v nginx)"
NGINX_PREFIX="$(dirname "$(dirname "$NGINX_BIN")")"

MIME_TYPES_PATH=""
for candidate in \
    "$NGINX_PREFIX/conf/mime.types" \
    "/etc/nginx/mime.types"; do
    if [ -f "$candidate" ]; then
        MIME_TYPES_PATH="$candidate"
        break
    fi
done

FASTCGI_PARAMS_PATH=""
for candidate in \
    "$NGINX_PREFIX/conf/fastcgi_params" \
    "/etc/nginx/fastcgi_params"; do
    if [ -f "$candidate" ]; then
        FASTCGI_PARAMS_PATH="$candidate"
        break
    fi
done

if [ -z "$MIME_TYPES_PATH" ] || [ -z "$FASTCGI_PARAMS_PATH" ]; then
    echo "[start] ERROR: Could not locate mime.types or fastcgi_params" >&2
    exit 1
fi

sed \
    -e "s|__PORT__|${PORT}|g" \
    -e "s|__APP_ROOT__|${APP_ROOT}|g" \
    -e "s|__MIME_TYPES__|${MIME_TYPES_PATH}|g" \
    -e "s|__FASTCGI_PARAMS__|${FASTCGI_PARAMS_PATH}|g" \
    "$APP_ROOT/deploy/nginx.conf.template" > /tmp/nginx.conf

echo "[start] Testing Nginx configuration..."
nginx -t -c /tmp/nginx.conf

echo "[start] Starting PHP-FPM..."
php-fpm -y "$APP_ROOT/deploy/php-fpm.conf"

echo "[start] Starting Nginx on port ${PORT}..."
exec nginx -c /tmp/nginx.conf -g 'daemon off;'
