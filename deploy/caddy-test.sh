#!/usr/bin/env bash
# What the real Caddyfile answers for the web app's files (CI runs it; also by hand from a checkout, with Docker):
#   bash deploy/caddy-test.sh
# Serves a stand-in build with the Caddy version the web image uses, and checks status and Cache-Control.
set -euo pipefail

cd "$(dirname "$0")/.."
# Git Bash on Windows would otherwise rewrite the paths inside the container.
export MSYS_NO_PATHCONV=1
name="rawmark-caddy-test-$$"
image=$(awk '$1 == "FROM" && $2 ~ /^caddy:/ {print $2}' web/Dockerfile)
site=""
trap 'docker rm -fv "$name" > /dev/null 2>&1 || true; [[ -z "$site" ]] || rm -rf "$site"' EXIT

# Plain HTTP on one port stands in for the site. The files go in with `docker cp`, which needs no shared folder.
docker create --name "$name" -p 127.0.0.1::8080 -e SITE_ADDRESS=:8080 -e ACME_EMAIL=test@example.com \
  -e PHOTO_ORIGIN=https://photos.example.com -e AUTH0_DOMAIN=login.example.com "$image" > /dev/null
docker cp deploy/Caddyfile "$name:/etc/caddy/Caddyfile"
# A relative folder, which docker.exe on Windows can read too (a /tmp path it can't).
site=$(mktemp -d caddy-test.XXXXXX)
mkdir "$site/assets"
echo '<!doctype html><title>page</title>' > "$site/index.html"
echo 'console.log(1)' > "$site/assets/index-abc123.js"
echo 'self' > "$site/sw.js"
chmod -R a+rX "$site"
docker cp "$site/." "$name:/srv"
docker start "$name" > /dev/null
url="http://$(docker port "$name" 8080/tcp | head -n 1)"
curl -fsS --retry 30 --retry-delay 1 --retry-all-errors -o /dev/null "$url/" || {
  docker logs "$name" >&2
  echo "caddy-test: Caddy didn't answer" >&2
  exit 1
}

failed=0
# check <path> <status> <Cache-Control> <text the body must hold>
check() {
  local out status cache
  out=$(curl -sS -D - "$url$1" | tr -d '\r')
  status=$(awk 'NR == 1 {print $2}' <<< "$out")
  cache=$(sed -n 's/^[Cc]ache-[Cc]ontrol: //p' <<< "$out")
  if [[ "$status" == "$2" && "$cache" == "$3" && "$out" == *"$4"* ]]; then
    echo "ok   $1 -> $status, $cache"
  else
    echo "FAIL $1 -> $status, '$cache' (expected $2, '$3', holding '$4')" >&2
    failed=1
  fi
}
forever="public, max-age=31536000, immutable"
check /assets/index-abc123.js 200 "$forever" 'console.log(1)'
check /assets/index-gone999.js 404 no-store ''
check /assets/ 404 no-store ''
for page in / /index.html /batches /invite/some-token /cards/42; do
  check "$page" 200 no-cache '<title>page</title>'
done
check /sw.js 200 no-cache 'self'
exit "$failed"
