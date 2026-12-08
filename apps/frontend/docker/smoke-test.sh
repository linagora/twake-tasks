#!/usr/bin/env bash
# Runs the image as in production (uid 101, read-only root filesystem, /tmp as tmpfs, no
# capability) and checks what it serves.
#
#   apps/frontend/docker/smoke-test.sh twake-tasks-frontend:dev
set -euo pipefail

IMAGE="${1:?usage: $0 <image>}"
NAME="twake-tasks-frontend-smoke-$$"
trap 'docker rm -f "$NAME" >/dev/null 2>&1 || true' EXIT

docker run -d --name "$NAME" \
  --read-only --tmpfs /tmp --user 101 --cap-drop ALL --security-opt no-new-privileges \
  -p 127.0.0.1::8080 \
  -e SSO_BASE_URL='https://sso.example.com/' \
  -e SSO_CLIENT_ID='twake-tasks' \
  -e SENTRY_DSN='https://public-key@errors.example.com/42' \
  -e SENTRY_ENVIRONMENT='smoke' \
  -e SENTRY_FEEDBACK_ENABLED='true' \
  -e DRIVE_PICKER_ENABLED='true' \
  -e SEARCH_MIN_LENGTH='3' \
  -e NGINX_WORKER_CONNECTIONS='2048' \
  -e TWAKE_SPACE_ORIGIN='https://workplace.example.com' \
  -e CSP_FRAME_ANCESTORS='https://workplace.example.com' \
  -e CSP_INTENT_FRAME_ANCESTORS='https://chat.example.com' \
  -e CSP_IMG_SRC='https://avatars.example.com' \
  -e API_UPSTREAM='http://127.0.0.1:9' \
  "$IMAGE" >/dev/null
BASE="http://$(docker port "$NAME" 8080/tcp | head -1)"

failures=0
expect() {
  # shellcheck disable=SC2053 # $3 is a glob pattern
  if [[ "$2" == $3 ]]; then
    echo "ok   $1"
  else
    echo "FAIL $1: got '$2'"
    failures=$((failures + 1))
  fi
}
body() { curl -fsS "$@" 2>&1 || true; }
header() {
  local path=$1 name=$2
  curl -fsS -o /dev/null -D - "$BASE$path" | tr -d '\r' |
    awk -v name="$name" 'tolower($0) ~ "^" tolower(name) ": " { sub(/^[^:]*: /, ""); print }'
}

for _ in $(seq 1 30); do
  curl -fsS -o /dev/null "$BASE/healthz" 2>/dev/null && break
  sleep 1
done

expect '/healthz answers ok' "$(body "$BASE/healthz")" 'ok'
expect 'nginx runs as uid 101' "$(docker exec "$NAME" stat -c %u /proc/1)" '101'
expect 'nginx takes the connections set' "$(docker exec "$NAME" cat /tmp/nginx/events.conf)" 'worker_connections 2048;'
expect '/ serves index.html' "$(body "$BASE/")" '*<div id="root"*'
expect 'unknown routes fall back to index.html' "$(body "$BASE/tasks/42")" '*<div id="root"*'
expect '/api goes to the backend' "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/api/boards")" '502'
expect 'index.html is revalidated' "$(header / Cache-Control)" 'no-cache'
expect '/.env.js comes from the environment' "$(body "$BASE/.env.js")" '*var SSO_CLIENT_ID = "twake-tasks"*'
expect '/.env.js carries the Sentry DSN' "$(body "$BASE/.env.js")" '*var SENTRY_DSN = "https://public-key@errors.example.com/42"*'
expect '/.env.js carries the feedback switch' "$(body "$BASE/.env.js")" '*var SENTRY_FEEDBACK_ENABLED = "true"*'
expect '/.env.js carries the Drive picker switch' "$(body "$BASE/.env.js")" '*var DRIVE_PICKER_ENABLED = "true"*'
expect '/.env.js carries the search minimum' "$(body "$BASE/.env.js")" '*var SEARCH_MIN_LENGTH = "3"*'
expect '/.env.js carries the TwakeSpace origin' "$(body "$BASE/.env.js")" '*var TWAKE_SPACE_ORIGIN = "https://workplace.example.com"*'
expect '/.env.js is never cached' "$(header /.env.js Cache-Control)" 'no-store'
script="$(body "$BASE/" | grep -o 'src="/static/js/index[^"]*"' | head -1 | cut -d'"' -f2)"
expect 'hashed assets are cached for a year' "$(header "$script" Cache-Control)" '*immutable'
expect 'no source map in the image' "$(docker exec "$NAME" find /usr/share/nginx/html -name '*.map')" ''
expect 'the bundle names no source map' "$(docker exec "$NAME" grep -rl sourceMappingURL /usr/share/nginx/html || true)" ''
csp="$(header / Content-Security-Policy)"
expect 'CSP sent' "$csp" "default-src 'self'; script-src 'self';*"
expect 'CSP: SSO and Sentry origins in connect-src, without the DSN key' "$csp" "*connect-src 'self' https://sso.example.com https://errors.example.com;*"
expect 'CSP: the SSO may be framed, for the silent sign-in' "$csp" "*frame-src 'self' https://sso.example.com;*"
expect 'CSP: pictures from the hosts in CSP_IMG_SRC' "$csp" "*img-src 'self' data: blob: https://avatars.example.com;*"
expect 'CSP: pages refuse to be framed' "$csp" "*frame-ancestors 'none'"
expect 'CSP: the embedded view may be framed by Tasks and the host' \
  "$(header /embed/projects/p1 Content-Security-Policy)" "*frame-ancestors 'self' https://workplace.example.com"
expect 'CSP: so may the sign-in callback' \
  "$(header /auth/callback Content-Security-Policy)" "*frame-ancestors 'self' https://workplace.example.com"
expect 'the embedded view serves index.html' "$(body "$BASE/embed/projects/p1")" '*<div id="root"*'
expect 'the overlay of TwakeSpace is a file, not the app' "$(body "$BASE/embed/overlay.html")" '*<body></body>*'
expect 'CSP: the overlay may be framed by the host' \
  "$(header /embed/overlay.html Content-Security-Policy)" "*frame-ancestors 'self' https://workplace.example.com"
# The cozy-stack intents: framed by the app that asks for them, which the page
# checks against the intent. The silent sign-in comes back to a frame inside it.
for page in '/intents?intent=abc' /intents/callback; do
  expect "$page serves index.html" "$(body "$BASE$page")" '*<div id="root"*'
  expect "CSP: $page may be framed by Tasks and the apps in CSP_INTENT_FRAME_ANCESTORS" \
    "$(header "$page" Content-Security-Policy)" "*frame-ancestors 'self' https://chat.example.com"
  expect "$page is revalidated" "$(header "$page" Cache-Control)" 'no-cache'
done
expect 'CSP: a page that only starts like /intents refuses to be framed' \
  "$(header /intentsx Content-Security-Policy)" "*frame-ancestors 'none'"
expect 'CSP: any app may frame the intents page by default' \
  "$(docker run --rm --read-only --tmpfs /tmp --user 101 --entrypoint sh "$IMAGE" -c \
    '/docker-entrypoint.d/40-twake-tasks-runtime.sh && nginx && sleep 1 && wget -q -S -O /dev/null http://127.0.0.1:8080/intents 2>&1' |
    tr -d '\r' || true)" "*frame-ancestors [*]*"
expect 'CSP on the SPA fallback too' "$(header /tasks/42 Content-Security-Policy)" "$csp"
expect 'CSP on assets too' "$(header "$script" Content-Security-Policy)" "$csp"
expect 'X-Content-Type-Options' "$(header / X-Content-Type-Options)" 'nosniff'
expect 'Referrer-Policy' "$(header / Referrer-Policy)" 'same-origin'
expect 'no nginx version disclosed' "$(header / Server)" 'nginx'
expect 'callback query string not logged' \
  "$(curl -fsS -o /dev/null "$BASE/callback?code=secret-code" && sleep 0.2 && docker logs "$NAME" 2>&1 | grep -c secret-code || true)" '0'

if ((failures > 0)); then
  echo "$failures check(s) failed; container logs:"
  docker logs "$NAME" 2>&1 | tail -40
  exit 1
fi
echo "all checks passed"
