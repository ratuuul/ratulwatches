#!/usr/bin/env bash
# One-time bootstrap: build the site, `git init`, create the GitHub repo and push.
# Run once, with the vault present. Afterwards the loop is just `bash scripts/publish.sh`.
#
#   bash scripts/init-repo.sh
#
# Env knobs:
#   REPO_NAME=ratulwatches   GitHub repo name (created under the logged-in gh account)
#   VISIBILITY=public        public | private (public per plan: dist/ is the public site)
set -euo pipefail

SITE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$SITE_DIR"

REPO_NAME="${REPO_NAME:-ratulwatches}"
VISIBILITY="${VISIBILITY:-public}"

die() { printf '\n✗ %s\n' "$1" >&2; exit 1; }
ok()  { printf '  ✓ %s\n' "$1"; }

# ── checks ───────────────────────────────────────────────────────────────────
command -v git >/dev/null 2>&1 || die "git not found on PATH"
command -v gh  >/dev/null 2>&1 || die "gh CLI not found on PATH"
gh auth status >/dev/null 2>&1 || die "gh is not logged in. Run: gh auth login"
[[ "$VISIBILITY" == "public" || "$VISIBILITY" == "private" ]] \
  || die "VISIBILITY must be 'public' or 'private' (got: $VISIBILITY)"
[[ ! -e .git ]] || die "This folder is already a git repo. Use 'bash scripts/publish.sh' instead."

# private vault data must stay untracked
grep -q '^src/content/vault/' .gitignore || die ".gitignore does not ignore src/content/vault/"
grep -q '^src/data/plugin-config.json' .gitignore || die ".gitignore does not ignore src/data/plugin-config.json"
ok "git, gh auth and .gitignore look right"

# fresh build so dist/ committed in the first commit matches the vault
npm run build
[[ -f dist/index.html ]] || die "Build produced no dist/index.html"
ok "site built"

# ── init + first commit ──────────────────────────────────────────────────────
git init -b main
git add -A

# hard guard: nothing private may be staged
tracked_private="$(git ls-files -- 'src/content/vault' 'src/data/plugin-config.json')"
[[ -z "$tracked_private" ]] || die "Private vault files staged: $tracked_private — aborting before commit."
tracked_secrets="$(git ls-files | grep -E '(^|/)(\.tmdb_key|\.env(\..*)?|.*\.key)$' || true)"
[[ -z "$tracked_secrets" ]] || die "Secret-like files staged: $tracked_secrets — aborting before commit."
ok "nothing private staged"

git commit -m "Initial commit — REEL / The Vault"
ok "committed on main"

# ── GitHub repo + first push ─────────────────────────────────────────────────
gh repo create "$REPO_NAME" "--$VISIBILITY" --source=. --remote=origin --push
ok "pushed to github.com — $(gh repo view --json nameWithOwner -q .nameWithOwner)"

printf '\n✓ Repo ready. Next: surge login (or export SURGE_TOKEN), then bash scripts/publish.sh\n'
