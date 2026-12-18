#!/usr/bin/env bash
# One-command: commit vault changes → push mediaDB → build & publish site → push ratulwatches → deploy to Surge
#
# Usage:
#   bash scripts/push-all.sh ["commit message"]
#
# Env:
#   VAULT_DIR      defaults to ../mediaDB (sibling of web/)
#   SURGE_DOMAIN   defaults to reel-the-vault.surge.sh
#   SKIP_SURGE=1   skip Surge deploy (still pushes ratulwatches)

set -euo pipefail

SITE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$SITE_DIR"

# Default vault is sibling "mediaDB"
if [[ -d "$SITE_DIR/../mediaDB" ]]; then
  VAULT_DIR="${VAULT_DIR:-$(cd "$SITE_DIR/../mediaDB" && pwd)}"
else
  VAULT_DIR="${VAULT_DIR:-$(cd "$SITE_DIR/.." && pwd)}"
fi

COMMIT_MSG="${1:-notes $(date '+%Y-%m-%d %H:%M')}"

# Colors
if [[ -t 1 && -z "${NO_COLOR:-}" ]]; then
  C_RESET=$'\e[0m'; C_BOLD=$'\e[1m'; C_CYAN=$'\e[36m'; C_GREEN=$'\e[32m'; C_YELLOW=$'\e[33m'; C_RED=$'\e[31m'
else
  C_RESET=''; C_BOLD=''; C_CYAN=''; C_GREEN=''; C_YELLOW=''; C_RED=''
fi

step() { printf '\n%s==> %s%s\n' "$C_BOLD$C_CYAN" "$1" "$C_RESET"; }
ok()   { printf '    %s✓%s %s\n' "$C_GREEN" "$C_RESET" "$1"; }
warn() { printf '    %s!%s %s\n' "$C_YELLOW" "$C_RESET" "$1"; }
die()  { printf '\n%s✗ %s%s\n' "$C_RED$C_BOLD" "$1" "$C_RESET" >&2; exit 1; }

# ── 1. Push mediaDB (vault) ───────────────────────────────────────────────────
step "Push mediaDB (vault)"

[[ -d "$VAULT_DIR/.git" ]] || die "Not a git repo: $VAULT_DIR"

# Check for changes (including untracked)
if git -C "$VAULT_DIR" diff --quiet && git -C "$VAULT_DIR" diff --cached --quiet && [[ -z "$(git -C "$VAULT_DIR" ls-files --others --exclude-standard)" ]]; then
  ok "no changes in mediaDB — skipping vault commit"
else
  git -C "$VAULT_DIR" add -A
  git -C "$VAULT_DIR" commit -m "$COMMIT_MSG"
  ok "committed: $COMMIT_MSG"
  git -C "$VAULT_DIR" push
  ok "pushed mediaDB → origin"
fi

# ── 2. Publish site (ratulwatches + Surge) ────────────────────────────────────
step "Publish site (ratulwatches + Surge)"

# Pass through env vars
export VAULT_DIR
export SURGE_DOMAIN="${SURGE_DOMAIN:-reel-the-vault.surge.sh}"
if [[ "${SKIP_SURGE:-0}" == "1" ]]; then
  export SKIP_PUBLISH=1
fi

bash scripts/publish.sh

step "All done"
ok "mediaDB: pushed"
ok "ratulwatches: built, pushed, deployed"