#!/usr/bin/env bash
# One-command publish: vault → sync → npm ci → build → secret scan → git commit+push → surge.
#
#   bash scripts/publish.sh
#
# Env knobs:
#   VAULT_DIR      Obsidian vault root (default: parent of this repo)
#   SURGE_DOMAIN   target domain (default: reel-the-vault.surge.sh)
#   SURGE_TOKEN    surge token; if unset, the ~/.netrc session from `surge login` is used
#   SKIP_PUSH=1    skip git commit/push (allowed before the repo exists)
#   SKIP_PUBLISH=1 skip the surge publish
#   SURGE_BIN      override the surge executable path
set -euo pipefail

SITE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$SITE_DIR"

# Default vault is sibling "mediaDB" (private repo); override with VAULT_DIR
if [[ -d "$SITE_DIR/../mediaDB" ]]; then
  DEFAULT_VAULT_DIR="$(cd "$SITE_DIR/../mediaDB" && pwd)"
else
  DEFAULT_VAULT_DIR="$(cd "$SITE_DIR/.." && pwd)"
fi
VAULT_DIR="${VAULT_DIR:-$DEFAULT_VAULT_DIR}"
SURGE_DOMAIN="${SURGE_DOMAIN:-reel-the-vault.surge.sh}"
SKIP_PUSH="${SKIP_PUSH:-0}"
SKIP_PUBLISH="${SKIP_PUBLISH:-0}"

if [[ -t 1 && -z "${NO_COLOR:-}" ]]; then
  C_RESET=$'\e[0m'; C_DIM=$'\e[2m'; C_BOLD=$'\e[1m'
  C_RED=$'\e[31m'; C_GREEN=$'\e[32m'; C_YELLOW=$'\e[33m'; C_CYAN=$'\e[36m'
else
  C_RESET=''; C_DIM=''; C_BOLD=''; C_RED=''; C_GREEN=''; C_YELLOW=''; C_CYAN=''
fi

step() { printf '\n%s==> %s%s\n' "$C_BOLD$C_CYAN" "$1" "$C_RESET"; }
info() { printf '    %s\n' "$1"; }
ok()   { printf '    %s✓%s %s\n' "$C_GREEN" "$C_RESET" "$1"; }
die()  { printf '\n%s✗ %s%s\n' "$C_RED$C_BOLD" "$1" "$C_RESET" >&2; exit 1; }

# ── 1. preflight ─────────────────────────────────────────────────────────────

step "Preflight"
command -v node >/dev/null 2>&1 || die "node not found on PATH"
command -v npm  >/dev/null 2>&1 || die "npm not found on PATH"
[[ -d "$VAULT_DIR" ]] || die "Vault not found at $VAULT_DIR (set VAULT_DIR=/path/to/vault)"
[[ -d "$VAULT_DIR/Movies" || -d "$VAULT_DIR/Series" ]] \
  || die "No Movies/ or Series/ folder in $VAULT_DIR — is VAULT_DIR pointing at the Obsidian vault?"
ok "node $(node -v) · vault $VAULT_DIR"

if [[ "$SKIP_PUSH" != "1" ]]; then
  command -v git >/dev/null 2>&1 || die "git not found on PATH"
  git rev-parse --is-inside-work-tree >/dev/null 2>&1 \
    || die "This folder is not a git repo yet. Run scripts/init-repo.sh once (see README), or use SKIP_PUSH=1 for a local dry run."
  git remote get-url origin >/dev/null 2>&1 \
    || die "No 'origin' remote. Create it once with: gh repo create ratulwatches --public --source=. --remote=origin"
  ok "git repo + origin remote"
fi

# ── 2. sync vault → staging ──────────────────────────────────────────────────

step "Sync vault"
VAULT_DIR="$VAULT_DIR" npm run --silent sync

if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  for path in src/content/vault/notes.md src/data/plugin-config.json; do
    git check-ignore -q "$path" \
      || die "$path is NOT gitignored — refusing to continue (private vault data must never be committed)."
  done
  ok "vault staging + plugin config are gitignored"
fi

# ── 3. install + build ───────────────────────────────────────────────────────

step "Install dependencies"
npm ci --no-audit --no-fund

step "Build site"
npm run --silent build

# ── 4. secret + hygiene scan ─────────────────────────────────────────────────

step "Secret & hygiene scan"
leaked_md="$(find dist -type f -name '*.md' -print -quit)"
[[ -z "$leaked_md" ]] || die "Markdown file found in dist/ ($leaked_md) — vault notes must never be published."

leaked_cfg="$(find dist -type f \( -name '_manifest.json' -o -name 'plugin-config.json' -o -name 'site.config.json' \) -print -quit)"
[[ -z "$leaked_cfg" ]] || die "Internal config found in dist/ ($leaked_cfg) — aborting."

if grep -RIlE 'tmdb_key|api-key-tmdb|TMDB_API_KEY' dist >/dev/null 2>&1; then
  die "Secret-like string found in dist/ — aborting before commit/publish."
fi

[[ -f dist/index.html ]] || die "dist/index.html missing"
[[ -f dist/catalog/index.html ]] || die "dist/catalog/index.html missing"
[[ -f dist/top-picks/index.html ]] || die "dist/top-picks/index.html missing"
[[ -f dist/404.html ]] || die "dist/404.html missing"

title_pages="$(find dist/title -type f -name index.html 2>/dev/null | wc -l | tr -d ' ')"
[[ "$title_pages" -gt 0 ]] || die "No detail pages built under dist/title/"
poster_count="$(find dist/posters -type f 2>/dev/null | wc -l | tr -d ' ')"
ok "$title_pages detail page(s) · $poster_count poster(s) · no .md · no secrets"

# ── 5. git commit + push ─────────────────────────────────────────────────────

step "Commit & push"
if [[ "$SKIP_PUSH" == "1" ]]; then
  info "SKIP_PUSH=1 — skipping git commit/push"
else
  tracked_private="$(git ls-files -- 'src/content/vault' 'src/data/plugin-config.json')"
  [[ -z "$tracked_private" ]] \
    || die "Private vault files are tracked by git: $tracked_private — remove them from the index first."

  git add -A
  if git diff --cached --quiet; then
    ok "nothing to commit (site already up to date)"
  else
    git commit -m "Publish site — $(date '+%Y-%m-%d %H:%M')" >/dev/null
    ok "committed $(git rev-parse --short HEAD)"
  fi

  branch="$(git rev-parse --abbrev-ref HEAD)"
  if git rev-parse --abbrev-ref --symbolic-full-name '@{u}' >/dev/null 2>&1; then
    git push
  else
    git push -u origin "$branch"
  fi
  ok "pushed $branch → origin"
fi

# ── 6. surge publish ─────────────────────────────────────────────────────────

step "Publish to Surge"
if [[ "$SKIP_PUBLISH" == "1" ]]; then
  info "SKIP_PUBLISH=1 — skipping surge publish"
else
  SURGE_BIN="${SURGE_BIN:-$(command -v surge || true)}"
  [[ -n "$SURGE_BIN" ]] || die "surge CLI not found. Install it with: npm install -g surge"

  if [[ -z "${SURGE_TOKEN:-}" ]]; then
    whoami_out="$("$SURGE_BIN" whoami 2>&1 || true)"
    if [[ -z "$whoami_out" || "$whoami_out" == *"Not Authenticated"* || "$whoami_out" == *"not authenticated"* ]]; then
      printf '\n%s✗ Surge is not logged in — nothing was published (the git push already happened).%s\n' "$C_RED$C_BOLD" "$C_RESET" >&2
      cat >&2 <<EOF

    Three exact fixes — pick one, then re-run \`bash scripts/publish.sh\`:
      1. Interactive login (needs a TTY):
           surge login && surge verify    # click the emailed verification link
      2. Token auth:
           surge tokens add --domain $SURGE_DOMAIN
           export SURGE_TOKEN=<token>
      3. Or set the domain explicitly:
           SURGE_DOMAIN=<your-domain>.surge.sh bash scripts/publish.sh

EOF
      exit 1
    fi
    ok "surge session: $(printf '%s' "$whoami_out" | tr '\n' ' ' | sed 's/[[:space:]]\+/ /g')"
  else
    ok "using SURGE_TOKEN from environment"
  fi

  surge_args=(./dist "$SURGE_DOMAIN")
  if [[ -n "${SURGE_TOKEN:-}" ]]; then
    surge_args+=(--token "$SURGE_TOKEN")
  fi
  "$SURGE_BIN" "${surge_args[@]}"

  url="https://$SURGE_DOMAIN"
  code="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 20 "$url/" || true)"
  ok "live at $url (HTTP ${code:-?})"
fi

printf '\n%s✓ Done.%s\n' "$C_GREEN$C_BOLD" "$C_RESET"
