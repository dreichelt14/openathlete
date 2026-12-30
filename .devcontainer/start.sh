#!/usr/bin/env bash
# Builds this branch and starts it on port 8080. The result is pushed as an
# empty commit to a status branch: step names and the build's own output only,
# never the .env or the application logs.
set -uo pipefail
cd "$(dirname "$0")/.."
LOG=/tmp/openathlete-start.log
COMPOSE="docker compose -f docker-compose.yml -f docker-compose.build.yml"

report() {
  local commit
  commit=$(git -c user.name=codespace -c user.email=codespace@localhost \
    commit-tree 'HEAD^{tree}' -p HEAD -m "$1") &&
    git push -q -f origin "$commit:refs/heads/test/ground-contact-status" || true
}
fail() {
  report "FAILED: $1

$2"
  echo "FAILED: $1 (log: $LOG)"
  exit 1
}

report "RUNNING: codespace created, waiting for Docker"
for _ in $(seq 60); do docker info >/dev/null 2>&1 && break; sleep 2; done
docker info >/dev/null 2>&1 || fail docker "Docker did not start"

sh scripts/install.sh --no-start --url "https://${CODESPACE_NAME}-8080.app.github.dev" ||
  fail config "install.sh failed"
grep -q '^WEB_PORT=' .env || echo 'WEB_PORT=8080' >>.env
grep -q '^GARMIN_PERSONAL_API_ENABLED=' .env ||
  echo 'GARMIN_PERSONAL_API_ENABLED=true' >>.env

report "RUNNING: building the images"
$COMPOSE build 2>&1 | tee "$LOG" || fail build "$(tail -n 40 "$LOG")"

report "RUNNING: starting the containers"
$COMPOSE up -d --wait --wait-timeout 300 ||
  fail start "$($COMPOSE ps -a --format '{{.Service}} {{.Status}}')"

web=$(curl -s -o /dev/null -w '%{http_code}' http://localhost:8080/)
route=$(curl -s -o /dev/null -w '%{http_code}' http://localhost:8080/api/statistics)
report "READY: web $web, statistics without login $route

$($COMPOSE ps -a --format '{{.Service}} {{.Status}}')"
