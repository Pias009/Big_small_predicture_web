#!/usr/bin/env bash
# Deploy this project to its VPS (pikoplay.fun).
#
#   ./scripts/deploy-vps.sh            # typecheck, sync, build, restart
#   ./scripts/deploy-vps.sh --dry-run  # only list what would change
#   ./scripts/deploy-vps.sh --skip-check
#
# The VPS is not a git checkout: files are copied with rsync. Files that only
# exist or differ on purpose on the VPS are never sent or deleted:
#   .env (has DRAW_SECRET and production values), atlas-credentials.env,
#   data/ (live store), prisma/dev.db, ecosystem.config.cjs (PM2), node_modules.
set -euo pipefail

VPS_HOST="root@217.216.114.105"
VPS_DIR="/var/www/apex-wingo"
PM2_APP="apex-wingo"
PORT=3000

cd "$(dirname "$0")/.."

DRY_RUN=0
SKIP_CHECK=0
for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=1 ;;
    --skip-check) SKIP_CHECK=1 ;;
    *) echo "Unknown option: $arg" >&2; exit 2 ;;
  esac
done

SSH=(ssh -o BatchMode=yes -o ConnectTimeout=10 "$VPS_HOST")

# Order matters: the first matching rule wins.
RSYNC_FILTERS=(
  --include=.env.example
  --exclude=.env
  --exclude='.env.*'
  --exclude=atlas-credentials.env
  --exclude=.git/
  --exclude=.agents/
  --exclude=node_modules/
  --exclude=/dist/
  --exclude=/dist.old/
  --exclude=/dist.new/
  --exclude=/data/
  --exclude=/prisma/dev.db
  --exclude=/prisma/prisma/
  --exclude=/ecosystem.config.cjs
  --exclude=/sim/results/
  --exclude=/scripts/
  --exclude=tsconfig.tsbuildinfo
  --exclude='*.log'
)
RSYNC=(rsync -rlz --checksum --itemize-changes "${RSYNC_FILTERS[@]}" ./ "$VPS_HOST:$VPS_DIR/")

echo "==> Checking SSH to $VPS_HOST"
"${SSH[@]}" "test -d '$VPS_DIR'" || { echo "Cannot reach $VPS_HOST or $VPS_DIR is missing" >&2; exit 1; }

echo "==> Files that differ from the VPS"
CHANGED=$("${RSYNC[@]}" --dry-run | grep -v '^\.d' | grep -v '^cd' | awk '{print $2}' || true)
if [[ -z "$CHANGED" ]]; then
  echo "Nothing to deploy: the VPS already matches."
  exit 0
fi
echo "$CHANGED" | sed 's/^/    /'
[[ $DRY_RUN -eq 1 ]] && exit 0

if [[ $SKIP_CHECK -eq 0 ]]; then
  echo "==> Typechecking locally (npm run lint)"
  npm run lint --silent
fi

STAMP=$(date +%Y%m%d-%H%M%S)
BACKUP="/root/apex-wingo-backup-$STAMP.tgz"
echo "==> Backing up the files about to change to $BACKUP"
EXISTING=$(echo "$CHANGED" | "${SSH[@]}" "cd '$VPS_DIR' && while read -r f; do [ -e \"\$f\" ] && echo \"\$f\"; done" || true)
if [[ -n "$EXISTING" ]]; then
  echo "$EXISTING" | "${SSH[@]}" "cd '$VPS_DIR' && tar czf '$BACKUP' -T -"
fi

echo "==> Uploading"
"${RSYNC[@]}" | grep -v '^\.d' || true

DEPS_CHANGED=0
if echo "$CHANGED" | grep -qE '^(package\.json|package-lock\.json)$'; then DEPS_CHANGED=1; fi

echo "==> Building and restarting on the VPS"
"${SSH[@]}" bash -s -- "$VPS_DIR" "$PM2_APP" "$PORT" "$DEPS_CHANGED" <<'REMOTE'
set -euo pipefail
VPS_DIR=$1; PM2_APP=$2; PORT=$3; DEPS_CHANGED=$4
cd "$VPS_DIR"
if [[ "$DEPS_CHANGED" == 1 ]]; then
  echo "    package files changed: npm install"
  npm install --no-audit --no-fund
fi
npx prisma generate >/dev/null
# Build into dist.new so the live site keeps serving dist until the swap.
rm -rf dist.new
npx vite build --outDir dist.new --emptyOutDir --logLevel warn
rm -rf dist.old
[[ -d dist ]] && mv dist dist.old
mv dist.new dist
pm2 restart "$PM2_APP" --update-env >/dev/null
pm2 save >/dev/null
for i in $(seq 1 20); do
  code=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/" || true)
  if [[ "$code" == 200 ]]; then echo "    app answers HTTP 200 on port $PORT"; exit 0; fi
  sleep 1
done
echo "    app did not answer HTTP 200 within 20s; last logs:" >&2
pm2 logs "$PM2_APP" --lines 30 --nostream >&2
exit 1
REMOTE

echo "==> Deployed to https://pikoplay.fun (backup: $BACKUP, old build: $VPS_DIR/dist.old)"
