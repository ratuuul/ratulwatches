# Publishing Guide — ratulwatches

Complete end-to-end process: from a fresh machine to a live site at `https://ratulwatches.surge.sh`.

---

## Prerequisites (one-time per machine)

```bash
# Install Node.js (LTS) — https://nodejs.org
# Verify:
node -v   # v18+
npm -v

# Install Surge CLI globally
npm install -g surge

# Login to Surge (interactive, needs TTY)
surge login
# → enter email, password
# → check email, click verification link

surge verify
surge whoami
# Should show your account, e.g.:
#   adeletetion@gmail.com - Free
#   tok-xxxxxxxx · full account
```

---

## New PC Setup (one command)

```bash
# Clone both repos, install deps, verify build works
# Defaults to ~/Documents; change with BASE_DIR=/other/path
bash scripts/setup-new-pc.sh
```

**What it does:**
1. Clones `ratuuul/mediaDB` (private vault) → `~/Documents/mediaDB`
2. Clones `ratuuul/ratulwatches` (public site) → `~/Documents/web`
3. Runs `npm ci` in `web/`
4. Runs a dry-run publish (`SKIP_PUSH=1 SKIP_PUBLISH=1`) to verify everything builds

**Expected output ends with:**
```
✓ New PC setup complete!

Next time you edit notes in Obsidian (opens ~/Documents/mediaDB):
  1. git -C ~/Documents/mediaDB add -A && git -C ~/Documents/mediaDB commit -m 'notes' && git -C ~/Documents/mediaDB push
  2. cd ~/Documents/web && bash scripts/publish.sh
```

---

## Daily Workflow

You have two options:

### Option A: One mega command (recommended)

```bash
cd ~/Documents/web
bash scripts/push-all.sh "added The Bear season 3"
```

**What it does:**
1. Checks `mediaDB` for changes (staged + unstaged + untracked)
2. If changes: commits with your message, pushes to `ratuuul/mediaDB`
3. Runs `publish.sh`: syncs vault → builds → commits/pushes `ratulwatches` → deploys to Surge
4. If no vault changes: skips step 2, goes straight to site publish

### Option B: Two-step (explicit control)

```bash
# Step 1: Push vault changes (run whenever you edit notes in Obsidian)
git -C ~/Documents/mediaDB add -A && git commit -m "new movies" && git push

# Step 2: Publish site (run when you want the site updated)
cd ~/Documents/web && bash scripts/publish.sh
```

---

## What `publish.sh` Does (under the hood)

```
bash scripts/publish.sh
│
├─► Preflight: node, npm, git, vault exists, Movies/ or Series/ folders
│
├─► Sync vault (scripts/sync-vault.mjs):
│    • Copies Movies/*.md + Series/*.md → src/content/vault/ (gitignored)
│    • Reads .obsidian/plugins/obsidian-media-db-plugin/data.json
│    • Reads Movie-Series.base for card geometry
│    • Copies referenced posters → public/posters/
│    • Writes _manifest.json, site.config.json, plugin-config.json
│
├─► npm ci
│
├─► npm run build (astro build → dist/)
│
├─► Secret & hygiene scan:
│    • No .md files in dist/
│    • No internal configs (_manifest.json, plugin-config.json) in dist/
│    • No tmdb_key / api-key-tmdb strings in dist/
│    • Core pages exist (index.html, catalog/, top-picks/, 404.html)
│    • At least 1 detail page + 1 poster
│
├─► Git commit + push (ratulwatches repo):
│    • Refuses if vault paths or secrets are tracked
│    • Commits dist/ + source changes
│    • Pushes to origin/main
│
└─► Surge deploy:
     • Checks surge session (or SURGE_TOKEN)
     • Runs: surge ./dist ratulwatches.surge.sh
     • Verifies HTTP 200
```

---

## Environment Variables (optional overrides)

| Variable | Default | Purpose |
|----------|---------|---------|
| `VAULT_DIR` | `../mediaDB` (sibling) | Path to Obsidian vault |
| `SURGE_DOMAIN` | `ratulwatches.surge.sh` | Surge subdomain |
| `SURGE_TOKEN` | (from `~/.netrc`) | Token auth instead of login |
| `SKIP_PUSH=1` | `0` | Skip git commit/push (local test) |
| `SKIP_PUBLISH=1` | `0` | Skip Surge deploy |
| `SKIP_SURGE=1` | `0` | Skip Surge (for `push-all.sh`) |
| `SURGE_BIN` | `surge` on PATH | Override Surge CLI path |
| `BASE_DIR` | `~/Documents` | Parent folder for `setup-new-pc.sh` |

**Examples:**
```bash
# Custom vault location
VAULT_DIR=/mnt/data/my-vault bash scripts/publish.sh

# Dry run (no git push, no Surge)
SKIP_PUSH=1 SKIP_PUBLISH=1 bash scripts/publish.sh

# Skip Surge only (still pushes to GitHub)
SKIP_SURGE=1 bash scripts/push-all.sh "message"

# Custom domain
SURGE_DOMAIN=mysite.surge.sh bash scripts/publish.sh
```

---

## File Structure (mental map)

```
~/Documents/
  mediaDB/                    ← PRIVATE (Obsidian opens this)
    Movies/*.md               ← Your movie notes
    Series/*.md               ← Your series notes
    Media DB/images/*.jpg     ← Poster images
    Movie-Series.base         ← View geometry (card size, aspect ratio)
    .obsidian/plugins/obsidian-media-db-plugin/data.json  ← Plugin config (has API keys)
    .tmdb_key                 ← TMDB API key (gitignored)
    .git/                     ← Git history

  web/                        ← PUBLIC (this repo)
    scripts/
      sync-vault.mjs          ← Vault → staging sync
      publish.sh              ← Build + push site + Surge
      push-all.sh             ← Mega: push vault + publish site
      setup-new-pc.sh         ← One-command new machine setup
    src/content/vault/        ← GITIGNORED staging (synced from mediaDB)
    public/posters/           ← Committed poster copies
    dist/                     ← Committed build output (published to Surge)
    .git/                     ← Git history
```

---

## Troubleshooting

### "Surge is not logged in"
```bash
surge login && surge verify
# or token:
surge tokens add --domain ratulwatches.surge.sh
export SURGE_TOKEN=<token>
```

### "Vault not found at..."
```bash
# Make sure mediaDB is sibling of web, or set VAULT_DIR
VAULT_DIR=/path/to/mediaDB bash scripts/publish.sh
```

### "Private vault files staged"
```bash
# The site repo must never track mediaDB files
# Check .gitignore has:
# src/content/vault/
# src/data/plugin-config.json
# If somehow tracked:
git rm -r --cached src/content/vault src/data/plugin-config.json
git commit -m "chore: untrack vault staging"
```

### "No Movies/ or Series/ folder in VAULT_DIR"
```bash
# Vault path is wrong, or you cloned mediaDB but it's empty
ls -la ~/Documents/mediaDB/   # should show Movies/ Series/
```

### Build fails / missing posters
```bash
# Re-sync from vault
npm run sync
# Or full rebuild
npm run build
```

---

## Quick Reference Card

| Task | Command |
|------|---------|
| **New PC setup** | `bash scripts/setup-new-pc.sh` |
| **Add movie in Obsidian** | Edit `~/Documents/mediaDB/Movies/...` |
| **Push everything (vault + site + Surge)** | `bash scripts/push-all.sh "message"` |
| **Push vault only** | `git -C ~/Documents/mediaDB add -A && git commit -m "..." && git push` |
| **Publish site only** | `cd ~/Documents/web && bash scripts/publish.sh` |
| **Local test build** | `SKIP_PUSH=1 SKIP_PUBLISH=1 bash scripts/publish.sh` |
| **Preview locally** | `npm run preview` (serves `dist/` at localhost:4321) |
| **Check Surge status** | `surge list` or visit `https://ratulwatches.surge.sh` |

---

## Security Notes

- **`mediaDB` is private** — contains `.tmdb_key` and plugin config with API keys. Never make it public.
- **`ratulwatches` is public** — `dist/` contains the exact public site. Old published versions stay in git history.
- **Surge URL is public** — `https://ratulwatches.surge.sh` is accessible to anyone. No auth.
- **Secrets never leave `mediaDB`** — `publish.sh` scans `dist/` and aborts if any `.md`, keys, or internal configs leak.

---

## First-Time Checklist

- [ ] Node.js installed
- [ ] `npm install -g surge`
- [ ] `surge login` + `surge verify`
- [ ] `bash scripts/setup-new-pc.sh` succeeds
- [ ] `https://ratulwatches.surge.sh` loads
- [ ] Add a test note in Obsidian → `bash scripts/push-all.sh "test"` → verify live

---

**That's it.** The entire pipeline is two repos + one command. Edit notes → `push-all.sh` → live.