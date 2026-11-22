#!/usr/bin/env bash
# Reproducible local verification. Docker, Node and pnpm must be installed.
# Uses no .env files, inherited application URLs, credentials or integrations.
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ "${1:-}" != --inside ]]; then
  task_container="treasury-verification-$$"
  task_tmp=$(mktemp -d /tmp/treasury-verification.XXXXXX)
  task_db_port=55433
  cleanup() { docker rm -f "$task_container" >/dev/null 2>&1 || true; }
  trap cleanup EXIT
  docker run -d --rm --name "$task_container" -e POSTGRES_USER=treasury_test -e POSTGRES_PASSWORD=disposable-test-only -e POSTGRES_DB=treasury_test -p "127.0.0.1:${task_db_port}:5432" postgres:17-alpine >/dev/null
  for attempt in {1..60}; do
    if docker exec "$task_container" pg_isready -U treasury_test -d treasury_test >/dev/null 2>&1; then break; fi
    sleep 1
  done
  env -i PATH="$PATH" HOME="$task_tmp" NODE_ENV=test \
    TEST_DATABASE_URL="postgresql://treasury_test:disposable-test-only@127.0.0.1:${task_db_port}/treasury_test" \
    TEST_API_BASE_URL=http://127.0.0.1:18081/api PORT=18081 \
    ADMIN_USERNAME=isolated-admin ADMIN_PASSWORD=isolated-test-admin-only \
    TASK_LOG_DIR="$task_tmp" bash "$0" --inside
  echo "Verification logs: $task_tmp"
  exit
fi
pnpm --dir artifacts/api-server exec node --import tsx tests/initialize-isolated-database.mts
pnpm --dir artifacts/api-server exec node --import tsx --experimental-test-module-mocks tests/isolated-api.mts > "$TASK_LOG_DIR/api.log" 2>&1 &
task_api_pid=$!
trap 'kill "$task_api_pid" 2>/dev/null || true' EXIT
node --input-type=module -e 'for(let i=0;i<60;i++){try{await fetch(process.env.TEST_API_BASE_URL+"/public/kyc/status");process.exit(0)}catch{}await new Promise(r=>setTimeout(r,500))}process.exit(1)'
pnpm --dir lib/db exec node --import tsx --test tests/migrations.test.mts
# Guard runs the complete suite itself and checks that account residue does not grow.
pnpm --dir artifacts/api-server test:guard
