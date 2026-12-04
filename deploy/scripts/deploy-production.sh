#!/usr/bin/env bash
set -euo pipefail

REPO_DIR="${REPO_DIR:-/home/ubuntu/shooting-system}"
DEPLOY_BRANCH="${DEPLOY_BRANCH:-env-config}"
DEPLOY_REMOTE="${DEPLOY_REMOTE:-origin}"
LOCK_FILE="${LOCK_FILE:-/tmp/shooting-system-deploy.lock}"

BACKEND_SERVICE="${BACKEND_SERVICE:-shooting-backend.service}"
SSH_ALERTS_SERVICE="${SSH_ALERTS_SERVICE:-shooting-ssh-alerts.service}"
SSH_FAILED_SUMMARY_TIMER="${SSH_FAILED_SUMMARY_TIMER:-shooting-ssh-failed-summary.timer}"
FRONTEND_PM2_APP="${FRONTEND_PM2_APP:-shooting-frontend}"
PM2_CONFIG="${PM2_CONFIG:-deploy/pm2/ecosystem.config.cjs}"
BACKEND_UNIT_SRC="${BACKEND_UNIT_SRC:-deploy/systemd/shooting-backend.service}"
BACKEND_UNIT_DST="${BACKEND_UNIT_DST:-/etc/systemd/system/shooting-backend.service}"
SSH_ALERTS_UNIT_SRC="${SSH_ALERTS_UNIT_SRC:-deploy/systemd/shooting-ssh-alerts.service}"
SSH_ALERTS_UNIT_DST="${SSH_ALERTS_UNIT_DST:-/etc/systemd/system/shooting-ssh-alerts.service}"
SSH_FAILED_SUMMARY_SERVICE_SRC="${SSH_FAILED_SUMMARY_SERVICE_SRC:-deploy/systemd/shooting-ssh-failed-summary.service}"
SSH_FAILED_SUMMARY_SERVICE_DST="${SSH_FAILED_SUMMARY_SERVICE_DST:-/etc/systemd/system/shooting-ssh-failed-summary.service}"
SSH_FAILED_SUMMARY_TIMER_SRC="${SSH_FAILED_SUMMARY_TIMER_SRC:-deploy/systemd/shooting-ssh-failed-summary.timer}"
SSH_FAILED_SUMMARY_TIMER_DST="${SSH_FAILED_SUMMARY_TIMER_DST:-/etc/systemd/system/shooting-ssh-failed-summary.timer}"
NGINX_CONF_SRC="${NGINX_CONF_SRC:-deploy/nginx/shooting-system.conf}"
NGINX_CONF_DST="${NGINX_CONF_DST:-/etc/nginx/sites-available/shooting-system}"
BACKEND_VENV="${BACKEND_VENV:-backend/venv}"
HEALTH_CHECK_ATTEMPTS="${HEALTH_CHECK_ATTEMPTS:-10}"
HEALTH_CHECK_SLEEP_SECONDS="${HEALTH_CHECK_SLEEP_SECONDS:-2}"

log() {
  printf '\n== %s ==\n' "$*"
}

fail() {
  printf 'ERROR: %s\n' "$*" >&2
  exit 1
}

run() {
  printf '+ %s\n' "$*"
  "$@"
}

require_command() {
  command -v "$1" >/dev/null 2>&1 || fail "Missing required command: $1"
}

run_with_retry() {
  local attempt

  for attempt in $(seq 1 "$HEALTH_CHECK_ATTEMPTS"); do
    printf '+ %s\n' "$*"
    if "$@"; then
      return 0
    fi

    if [[ "$attempt" -lt "$HEALTH_CHECK_ATTEMPTS" ]]; then
      printf 'Attempt %s/%s failed; retrying in %ss...\n' \
        "$attempt" "$HEALTH_CHECK_ATTEMPTS" "$HEALTH_CHECK_SLEEP_SECONDS" >&2
      sleep "$HEALTH_CHECK_SLEEP_SECONDS"
    fi
  done

  fail "Command failed after $HEALTH_CHECK_ATTEMPTS attempts: $*"
}

ensure_clean_worktree() {
  local dirty_paths

  dirty_paths=$(
    {
      git diff --name-only
      git diff --cached --name-only
      git ls-files --others --exclude-standard
    } | sort -u
  )

  if [[ -n "$dirty_paths" ]]; then
    printf 'Refusing to deploy with local worktree changes:\n%s\n' "$dirty_paths" >&2
    printf '\nCommit, stash, or deliberately resolve these files before deploying.\n' >&2
    return 1
  fi
}

ensure_branch() {
  local current_branch
  current_branch=$(git branch --show-current)

  if [[ "$current_branch" != "$DEPLOY_BRANCH" ]]; then
    fail "Expected branch $DEPLOY_BRANCH, but current branch is $current_branch"
  fi
}

fast_forward_from_remote() {
  local local_head remote_head

  log "Fetching $DEPLOY_REMOTE/$DEPLOY_BRANCH"
  run git fetch "$DEPLOY_REMOTE" "$DEPLOY_BRANCH"

  local_head=$(git rev-parse HEAD)
  remote_head=$(git rev-parse FETCH_HEAD)

  if [[ "$local_head" == "$remote_head" ]]; then
    echo "Already up to date."
    return
  fi

  if ! git merge-base --is-ancestor "$local_head" "$remote_head"; then
    fail "Local branch cannot fast-forward to $DEPLOY_REMOTE/$DEPLOY_BRANCH. Resolve divergence manually."
  fi

  run git merge --ff-only FETCH_HEAD
}

backup_path() {
  local path="$1"
  local label="$2"

  printf '%s.backup-before-%s-%s' "$path" "$label" "$(date +%Y%m%d-%H%M%S)"
}

sync_file_with_backup() {
  local src="$1"
  local dst="$2"
  local label="$3"
  local backup

  if sudo test -f "$dst" && sudo cmp -s "$src" "$dst"; then
    echo "$dst already matches $src"
    return 1
  fi

  backup=$(backup_path "$dst" "$label")

  if sudo test -e "$dst"; then
    run sudo cp "$dst" "$backup"
    echo "Backup written to $backup"
  fi

  run sudo cp "$src" "$dst"
  return 0
}

install_backend_dependencies() {
  local pip_bin="$REPO_DIR/$BACKEND_VENV/bin/pip"

  [[ -x "$pip_bin" ]] || fail "Backend virtualenv pip not found at $pip_bin"

  log "Installing backend dependencies"
  run "$pip_bin" install -r "$REPO_DIR/backend/requirements.txt"
}

build_frontend() {
  log "Building frontend"
  (
    cd "$REPO_DIR/frontend"
    run npm ci
    run npm run build
  )
}

run_migrations() {
  local alembic_bin="$REPO_DIR/$BACKEND_VENV/bin/alembic"

  [[ -x "$alembic_bin" ]] || fail "Alembic not found at $alembic_bin"

  log "Running database migrations"
  (
    cd "$REPO_DIR/backend"
    run "$alembic_bin" -c alembic.ini upgrade head
  )
}

sync_service_configs() {
  local backend_unit_changed=0
  local ssh_alerts_unit_changed=0
  local ssh_failed_summary_service_changed=0
  local ssh_failed_summary_timer_changed=0

  log "Syncing service configs"
  if sync_file_with_backup "$REPO_DIR/$BACKEND_UNIT_SRC" "$BACKEND_UNIT_DST" "deploy"; then
    backend_unit_changed=1
  fi

  if sync_file_with_backup "$REPO_DIR/$SSH_ALERTS_UNIT_SRC" "$SSH_ALERTS_UNIT_DST" "deploy"; then
    ssh_alerts_unit_changed=1
  fi

  if sync_file_with_backup "$REPO_DIR/$SSH_FAILED_SUMMARY_SERVICE_SRC" "$SSH_FAILED_SUMMARY_SERVICE_DST" "deploy"; then
    ssh_failed_summary_service_changed=1
  fi

  if sync_file_with_backup "$REPO_DIR/$SSH_FAILED_SUMMARY_TIMER_SRC" "$SSH_FAILED_SUMMARY_TIMER_DST" "deploy"; then
    ssh_failed_summary_timer_changed=1
  fi

  if [[ "$backend_unit_changed" -eq 1 || "$ssh_alerts_unit_changed" -eq 1 || "$ssh_failed_summary_service_changed" -eq 1 || "$ssh_failed_summary_timer_changed" -eq 1 ]]; then
    run sudo systemctl daemon-reload
  fi

  if [[ "$backend_unit_changed" -eq 1 ]]; then
    run sudo systemctl enable "$BACKEND_SERVICE"
  fi

  if [[ "$ssh_alerts_unit_changed" -eq 1 ]]; then
    run sudo systemctl enable "$SSH_ALERTS_SERVICE"
  fi

  if [[ "$ssh_failed_summary_service_changed" -eq 1 || "$ssh_failed_summary_timer_changed" -eq 1 ]]; then
    run sudo systemctl enable --now "$SSH_FAILED_SUMMARY_TIMER"
  fi
}

restart_backend() {
  log "Restarting backend"
  run sudo systemctl restart "$BACKEND_SERVICE"
  run sudo systemctl is-active "$BACKEND_SERVICE"
}

restart_ssh_alerts() {
  log "Restarting SSH alert monitor"
  run sudo systemctl restart "$SSH_ALERTS_SERVICE"
  run sudo systemctl is-active "$SSH_ALERTS_SERVICE"
}

reload_frontend() {
  log "Reloading frontend"
  (
    cd "$REPO_DIR"
    run pm2 startOrReload "$PM2_CONFIG" --update-env
    run pm2 save
    run pm2 status "$FRONTEND_PM2_APP" --no-color
  )
}

reload_nginx() {
  local nginx_changed=0

  log "Installing maintenance controls (preserving current mode)"
  run sudo install -m 755 "$REPO_DIR/deploy/scripts/maintenance.py" /usr/local/bin/maintenance
  run sudo /usr/local/bin/maintenance install
  run sudo install -d -m 755 /var/lib/shooting-system/maintenance/public /etc/nginx/snippets
  run sudo install -m 644 "$REPO_DIR/deploy/maintenance/index.html" /var/lib/shooting-system/maintenance/public/index.html
  run sudo install -m 644 "$REPO_DIR/deploy/maintenance/recovery.js" /var/lib/shooting-system/maintenance/public/recovery.js

  for snippet in http server; do
    if sync_file_with_backup "$REPO_DIR/deploy/nginx/maintenance-$snippet.conf" "/etc/nginx/snippets/shooting-maintenance-$snippet.conf" "deploy"; then
      nginx_changed=1
    fi
  done

  # The distro /etc/logrotate.d/nginx wildcard already rotates *.log daily (14 archives).
  # Preserve combined consumers and create the new private stream before nginx opens it.
  if ! sudo test -e /var/log/nginx/shooting-bots.log; then
    run sudo install -m 640 -o www-data -g adm /dev/null /var/log/nginx/shooting-bots.log
  fi

  log "Validating nginx config"
  if sync_file_with_backup "$REPO_DIR/$NGINX_CONF_SRC" "$NGINX_CONF_DST" "deploy"; then
    nginx_changed=1
  fi

  run sudo nginx -t

  if [[ "$nginx_changed" -eq 1 ]]; then
    run sudo systemctl reload nginx
  else
    echo "nginx config unchanged; reload skipped."
  fi

  run systemctl is-active nginx

  log "Installing automatic maintenance expiry (preserving the deadline)"
  if sync_file_with_backup "$REPO_DIR/deploy/systemd/shooting-maintenance-expiry.service" /etc/systemd/system/shooting-maintenance-expiry.service "deploy"; then
    run sudo systemctl daemon-reload
  fi
  run sudo systemctl enable shooting-maintenance-expiry.service
  run sudo systemctl restart shooting-maintenance-expiry.service
  run systemctl is-active shooting-maintenance-expiry.service

  log "Installing daily robot reports (no public endpoint)"
  run sudo install -d -m 750 -o ubuntu -g adm /var/lib/shooting-system/bot-reports
  local bot_units_changed=0
  for unit in shooting-bot-report.service shooting-bot-report.timer; do
    if sync_file_with_backup "$REPO_DIR/deploy/systemd/$unit" "/etc/systemd/system/$unit" "deploy"; then
      bot_units_changed=1
    fi
  done
  if [[ "$bot_units_changed" -eq 1 ]]; then
    run sudo systemctl daemon-reload
    run sudo systemctl restart shooting-bot-report.timer
  fi
  run sudo systemctl enable --now shooting-bot-report.timer
}

check_public_access() {
  local status restricted expected code path
  status=$(curl -fsS --max-time 15 https://system-strzelecki.pl/maintenance/status) || return 1
  restricted=$(printf '%s' "$status" | python3 -c 'import json,sys; print(json.load(sys.stdin)["restricted"])') || return 1
  case "$restricted" in
    0) expected=200 ;;
    1) expected=503 ;;
    *) echo "Unexpected maintenance status: $status" >&2; return 1 ;;
  esac
  for path in / /api/health; do
    code=$(curl -sS --max-time 15 -o /dev/null -w '%{http_code}' "https://system-strzelecki.pl$path") || return 1
    if [[ "$code" != "$expected" ]]; then
      echo "Unexpected public response for $path: $code (expected $expected)" >&2
      return 1
    fi
  done
}

run_health_checks() {
  log "Running health checks"
  run systemctl is-active postgresql
  run_with_retry curl -fsS http://127.0.0.1:8000/health
  printf '\n'
  # Local TLS requests exercise nginx + upstreams even while public access is blocked.
  run_with_retry curl -fsS --resolve system-strzelecki.pl:443:127.0.0.1 https://system-strzelecki.pl/api/health
  printf '\n'
  run_with_retry curl -fsSI --resolve system-strzelecki.pl:443:127.0.0.1 https://system-strzelecki.pl/
  run_with_retry curl -fsS --resolve system-strzelecki.pl:443:127.0.0.1 https://system-strzelecki.pl/maintenance/status
  printf '\n'
  run_with_retry check_public_access
}

main() {
  require_command git
  require_command npm
  require_command pm2
  require_command curl
  require_command flock
  require_command python3

  exec 9>"$LOCK_FILE"
  flock -n 9 || fail "Another deploy is already running: $LOCK_FILE"

  cd "$REPO_DIR"

  log "Preflight"
  ensure_branch
  ensure_clean_worktree
  fast_forward_from_remote

  install_backend_dependencies
  build_frontend
  run_migrations
  sync_service_configs
  restart_backend
  restart_ssh_alerts
  reload_frontend
  reload_nginx
  run_health_checks

  log "Deploy completed"
}

main "$@"
