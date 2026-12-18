# Two-repo publishing design

**Date:** 2026-12-18
**Status:** proposed

## Intent

Make the site rebuildable from GitHub on a new machine, with the Obsidian
vault kept separate and private. Publishing stays manual: push notes, run one
command, and the site goes to GitHub and Surge.

## Goals

- A private vault repo holds the notes, Base view, images, and plugin config.
- The site repo holds the Astro source, posters, built `dist/`, and scripts;
  it never contains the vault.
- A new PC can clone both and rebuild/republish with one obvious path.
- The existing edit -> publish workflow and the `dist/` archive stay intact.

## Non-goals

- No CI or automatic deploy yet.
- No GitHub Pages; Surge remains the host.
- No site redesign or content changes.
- No private access on Surge; the URL is public by design.

## Findings

- The site repo is `web/`, nested inside the vault folder. The notes are
  outside it and gitignored.
- `scripts/sync-vault.mjs` reads `VAULT_DIR` (default: parent of the site) and
  copies notes, plugin config, the Base view, and posters into gitignored
  staging. `scripts/publish.sh` builds, scans, commits/pushes the site repo,
  and runs `surge ./dist`.
- The vault content is tiny (~330 KB; the 260 MB was `node_modules`). Images
  matter because sync rebuilds `public/posters`.
- Every note in `Movies/` and `Series/` is published; there is no draft
  filter. A public site repo's `dist/` and history therefore include published
  notes (already accepted in `plan.md`).
- The Media DB plugin `data.json` contains API keys; `.tmdb_key` is a secret.
  The vault repo stays private.

## Approaches considered

1. **Two repos (chosen).** Private vault + public site. Clean separation,
   reproducible build, vault stays private. Cost: two clones/paths and manual
   publishing.
2. **One private monorepo.** One clone, but the repo must stay private, and
   splitting into a public site repo later is a migration.
3. **Site repo + Obsidian Sync.** Notes are not in GitHub; a new PC depends on
   the sync service and notes lose GitHub history/rollback.

## Design

### Layout

```
~/Documents/
  Movies-Series/   # private vault repo (Obsidian opens this)
  web/             # public site repo
```

Move `web/` out of `Movies-Series/` once. Neither repo may nest the other.

### Vault repo

- Track the vault minus `.tmdb_key`, `.obsidian/workspace.json`,
  `.obsidian/cache`, `.trash`, `node_modules`, and OS noise.
- Include `Movies/`, `Series/`, `Movie-Series.base`, `Media DB/`, and
  `.obsidian/plugins/obsidian-media-db-plugin/data.json` (the build reads it).
  If the repo ever becomes public, sanitize that file because it contains
  API keys.
- One-time `scripts/init-vault-repo.sh`: explicit add list, guards against
  secrets/cache, commit, and `gh repo create Movies-Series --private --push`.

### Site repo

- Current `web/` contents, including `dist/` and scripts.
- Keep ignoring `src/content/vault/` and `src/data/plugin-config.json`; the
  vault stays outside.
- Add vault detection so `publish.sh` works from `web/` with `VAULT_DIR`
  defaulting to `../Movies-Series` (fallback: current parent behavior). Add a
  guard that the vault is not inside the site repo.
- Adapt `init-repo.sh`/build to the detected vault path.
- README: new-PC clone commands and the publish command.

### New PC / publish

```bash
git clone git@github.com:ratuuul/Movies-Series.git ~/Documents/Movies-Series
git clone git@github.com:ratuuul/web.git ~/Documents/web
cd ~/Documents/web
bash scripts/publish.sh
```

`publish.sh` detects the vault, installs, builds, scans, commits/pushes the
site, and deploys to Surge. Pull new vault commits first with
`git -C ~/Documents/Movies-Series pull`. Publishing is manual; no CI.

### Guards

- Site repo: abort if vault paths or `.tmdb_key`/secret files are tracked; the
  existing `dist/` secret scan stays.
- Vault repo: abort if `.tmdb_key`, `*.key`, workspace/cache/trash, or
  `node_modules` are staged.
- If a note must disappear from the public record: removing it and rebuilding
  removes it from Surge, but not from the public site repo's history. Decide
  then whether to rewrite history or stop committing `dist/`.

### Migration

1. Move `web` to `~/Documents/web`.
2. Init and push the private vault repo.
3. Init and push the site repo (public, per `plan.md`).
4. `surge login` and `surge verify`.
5. First `bash scripts/publish.sh` from `web`.
6. Fresh-clone test in `/tmp`: clone both, build, verify key pages/posters and
   that no vault files are in the site repo.

### Calls made

- Two repos; vault private, site public (follows `plan.md`).
- Manual publish, no CI.
- Default domain `reel-the-vault.surge.sh`.
- Move `web` out of the vault folder.

### Rollback

Move `web` back; the single-repo flow still works. Script changes are
backward-compatible when `VAULT_DIR` is explicit.