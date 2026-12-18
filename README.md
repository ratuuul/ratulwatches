# REEL / The Vault

A small, quiet screening archive: films and series worth your evening, kept by hand in a private Obsidian vault and published as a static site. Poster first, notes second, no algorithm.

Built with **Astro 7.5.2** — static output, a little vanilla JavaScript, self-hosted fonts, no trackers.

---

## Pages

| Route | What it is |
|---|---|
| `/` | Calm intro, highest-rated poster, recently added shelf, curated preview |
| `/catalog/` | The archive: every title with search, genre / type / status / decade / minimum-rating filters and sorting; state lives in the URL. Toggle between the poster wall and a numbered editorial index view (remembered locally) |
| `/top-picks/` | Hand-curated shelves from `src/data/curated.json`, with an automatic fallback if no curated IDs match |
| `/title/<imdb-id>/` | Poster, title, facts, your note rendered from Obsidian Markdown, cast & credits, related titles, prev/next |
| `404` | “Missing reel” — an empty matte projector frame with a quiet flicker, links back to the archive, and a few titles from the vault |

The quick-search palette opens with `/` or `Ctrl/⌘ K` (on the catalog page `/` focuses its search field instead). It opens with Archive / Top Picks / random-pick quick actions and remembers your last five searches locally (clearable inside the palette); arrow keys walk recents, quick actions and results alike. `Esc` closes it and the mobile menu.

---

## How it works

```
Obsidian vault (parent folder, never committed)
  Movies/*.md · Series/*.md · images/ · Movie-Series.base
        │
        ▼  scripts/sync-vault.mjs   (also runs automatically before dev/build)
src/content/vault/   ← gitignored staging: notes copied verbatim + _manifest.json
src/data/site.config.json · src/data/plugin-config.json (gitignored)
public/posters/      ← gitignored-source, committed-output poster copies
        │
        ▼  Astro content (glob loader) + src/lib/* normalizers
src/pages/*          ← static pages
        │
        ▼  npm run build
dist/                ← committed, published to surge.sh
```

- **Normalising quirks** are handled in `src/lib/`: years like `"2004"` or `"2015–2022"` (en/em dash), integer ratings, `MM/DD/YYYY` dates shown without a UTC shift, box office like `$34,400,301`, scalar or list tags, wikilink or remote posters, `personalRating: 0` means unrated, `episodes` ignored.
- **Posters** are resolved through the bundled manifest (`src/lib/poster.ts` imports `_manifest.json` statically so it survives Vite bundling). Tiles are portrait (`380 / 562`, matching the source posters) and always `object-fit: contain` — never cropped.
- **Notes** are never committed. `src/content/vault/`, `src/data/plugin-config.json`, `.tmdb_key`, `*.key`, `.env*` are gitignored, and `scripts/publish.sh` re-checks `dist/` before committing. When staged, single newlines in note bodies become line breaks (matching Obsidian) and long accidentally backtick-wrapped prose is unwrapped to plain text so it never renders as a code chip; genuine inline code keeps its styling. Long reviews on a detail page collapse to a ~32rem preview with a fade and a “Keep reading” button that expands the full note in place (no-JS shows the whole note; keyboard focus inside the hidden portion opens it; reduced motion toggles instantly). On desktop, long notes also get a sticky left rail with the section heading, reading time/word count, a hairline reading-progress marker that follows manual scroll and persists per title, a subtle “Continue reading” link that opens the note and resumes where you left off, and an “In this note” contents list built from the note's own h2–h4 headings (omitted when the note has fewer than two); on narrow screens the rail stacks compactly above the prose, and short notes keep the single-column layout with no rail or progress marker.
- **`dist/` is committed** so the repo doubles as a browsable archive of published revisions and any old version can be re-published with `surge ./dist <domain>` after checking out a commit. There is no CI: the vault sits outside this repo.

---

## Local development

Requirements: Node (tested on v26), npm, and the Obsidian vault in the parent directory (override with `VAULT_DIR`).

```bash
npm install
npm run sync        # optional: dev/build run it via predev/prebuild
npm run dev         # http://localhost:4321
npm run build       # sync + static build → dist/
npm run preview     # serve dist/ at http://localhost:4321
```

Smoke test + screenshots (needs Chromium at `/usr/bin/chromium`, or set `CHROME_PATH`):

```bash
node scripts/test-site.mjs               # against a running `npm run preview`
node scripts/test-site.mjs --no-shots    # checks only

node scripts/test-responsive.mjs            # device-matrix sweep + breakpoint checks
node scripts/test-responsive.mjs --no-shots # same without screenshots
```

`test-site.mjs` walks every page on desktop and mobile, checks failed requests/console errors, horizontal overflow, broken posters, uncropped portrait geometry, palette recents + quick actions, catalog filters + URL state, the wall/index view toggle and its persistence, long-note reading progress + resume, the 404 projector frame, mobile menu, native navigation and reduced-motion behaviour.

`test-responsive.mjs` sweeps 28 viewports — 280 px fold cover screens, phones, landscape phones, unfolded foldables, iPad mini through iPad Pro, laptops, desktops, ultrawide and 4K — across home, archive, detail, long-note and 404 pages for overflow, out-of-bounds elements, nav fit, poster geometry and console errors. It also verifies the breakpoint compositions: 320 px wall grid, 280 px index rows and top-pick plots, 559/560 px, tablet and desktop edges, tablet two-column hero/detail, landscape detail poster cards, compact centred 404 projector, sticky long-note rail, palette vertical fit and scrollable mobile menus. Screenshots land in `.screenshots/` (gitignored).

---

## Editing content (Obsidian)

Edit notes in `Movies/` or `Series/` inside the vault, then run the publish script (or `npm run build` to see it locally). Properties the site reads:

`title`, `type`, `year`, `genres`, `onlineRating`, `personalRating`, `watched`, `duration`, `ageRating`, `image` (wikilink or remote URL), `plot`, `directors`, `writers`, `actors`, `countries`, `studios`, `boxOffice`, `premiered`, `added`, `tags`, `imdbUrl` / IMDb id. `episodes` is read but ignored.

Anything below the frontmatter is rendered as your personal review on the detail page with full Markdown support. Entries with no body show a quiet “No notes yet” block.

Curated shelves live in `src/data/curated.json` — `ids` are IMDb ids; empty or unmatched shelves fall back to personal rating, then IMDb rating.

---

## Two-repo setup

This project uses two separate GitHub repos:

- **`ratuuul/mediaDB`** (private) — the Obsidian vault with `Movies/`, `Series/`, `Movie-Series.base`, `Media DB/` images, and plugin config.
- **`ratuuul/ratulwatches`** (public) — this Astro site.

Clone both as siblings:

```bash
git clone git@github.com:ratuuul/mediaDB.git ~/Documents/mediaDB
git clone git@github.com:ratuuul/ratulwatches.git ~/Documents/web
```

The publish script auto-detects the vault at `../mediaDB` (override with `VAULT_DIR`).

### One-time setup

1. **Create the site repo** (only once; not run automatically):

   ```bash
   bash scripts/init-repo.sh
   ```

   It builds the site, runs `git init -b main`, refuses to stage private vault files or secrets, commits, and runs `gh repo create ratulwatches --public --source=. --remote=origin --push`. Use `VISIBILITY=private` to make it private instead.

2. **Log in to Surge** (needs a TTY) and verify the email link:

   ```bash
   surge login
   surge verify
   surge whoami
   ```

   Alternatively create a token and export it: `surge tokens add --domain <domain>` then `export SURGE_TOKEN=...`.

3. Pick your subdomain (the default in `publish.sh` is `reel-the-vault.surge.sh` — change it or export `SURGE_DOMAIN`). The first publish claims it.

### Every time (two-step)

```bash
# 1. Push vault changes
git -C ~/Documents/mediaDB add -A && git commit -m "new movies" && git push

# 2. Publish site
cd ~/Documents/web && bash scripts/publish.sh
```

### Every time (one mega command)

```bash
cd ~/Documents/web && bash scripts/push-all.sh "optional commit message"
```

Does both: commits & pushes `mediaDB` (if there are changes), then runs `publish.sh` (syncs, builds, pushes `ratulwatches`, deploys to Surge). Skips vault commit if nothing changed.

### New PC (one command)

```bash
bash scripts/setup-new-pc.sh
```

Clones both repos to `~/Documents`, installs dependencies, and verifies the build works. Set `BASE_DIR` to change the parent folder.

The script runs with `set -euo pipefail`:

1. **Preflight** — node/npm, vault folder, and (unless `SKIP_PUSH=1`) git repo + `origin` remote.
2. **Sync** — `scripts/sync-vault.mjs`; verifies staging paths are gitignored.
3. **Install** — `npm ci`.
4. **Build** — `npm run build` (prebuild re-syncs).
5. **Secret & hygiene scan** — aborts on any `.md` or internal config in `dist/`, any `tmdb_key` / `api-key-tmdb` string, missing core pages, or zero detail pages/posters. Nothing is committed or published if this fails.
6. **Commit & push** — refuses if vault paths are tracked; commits `dist/` + source and pushes (or nothing to commit if unchanged).
7. **Surge publish** — checks the session, runs `surge ./dist "$SURGE_DOMAIN"`, reports the HTTP status. If Surge isn't logged in, the push has already happened and the script prints three exact fixes.

| Env var | Default | Purpose |
|---|---|---|
| `VAULT_DIR` | `../mediaDB` (sibling) | Obsidian vault root |
| `SURGE_DOMAIN` | `reel-the-vault.surge.sh` | Surge domain to publish to |
| `SURGE_TOKEN` | unset | token auth instead of `~/.netrc` |
| `SKIP_PUSH=1` | `0` | skip git commit/push (local dry run) |
| `SKIP_PUBLISH=1` | `0` | skip Surge publish |
| `SKIP_SURGE=1` | `0` | skip Surge (for `push-all.sh`) |
| `SURGE_BIN` | `surge` on PATH | override Surge CLI path |

Local dry run (no git repo or Surge account required):

```bash
SKIP_PUSH=1 SKIP_PUBLISH=1 bash scripts/publish.sh
```

---

## Design notes

- **Palette:** cool graphite ink `#08090c`, cool paper `#f2f4f8`, Obsidian-purple signal `#8b5cf6` / `#a78bfa`, pale mint for “Seen”, cool silver for ratings. No warm/orange tones, no glass blur. Light mode flips to cool paper `#eef1f6` with graphite ink and deeper purple `#6d28d9`, toggleable in the nav and remembered in `localStorage` (defaults to the OS preference).
- **Type:** Bricolage Grotesque (display) · Inter (body/UI).
- **Nav:** compact matte-black top-docked Dynamic Island tab (680px, rounded bottom corners) that stays dark in both themes — segmented Home / Archive / Top Picks links with Obsidian-purple icons and a GSAP sliding pill, slow breathing, springy purple theme button and search pill, and a compact tuck on scroll. Flat surfaces only (no glass blur or glow layers). All motion respects `prefers-reduced-motion`.
- **Layout:** full-size portrait posters in matte frames, 4 columns desktop → 3 tablet → 2 phones (a single full-width column on ≤300 px cover screens). Detail posters stay beside the facts in two columns from 560 px upward (fluid poster column on tablets/foldables, 320 px on desktop) and on portrait phones ≤559 px go edge-to-edge as a full-bleed hero; short landscape phones keep a compact card poster beside the text. Titles and notes are always visible; nothing hides behind animation.
- **Home hero:** the four most recent additions start as a fanned deck of cards with the newest title on top and the next three peeking out behind it (same poster aspect, uncropped). After a few seconds the deck flicks: a random film or series from the vault is flicked onto the top of the stack, shuffling the previous cards behind it, with a WebGL light sweep across the card. Pointer hover only adds a compact cursor-local glow (no card-wide sheen) and the back cards lean subtly with the pointer. Without JS, without WebGL, or under `prefers-reduced-motion` the initial latest-first stack stays static and complete (the canvas is hidden there).
- **Motion:** brief CSS transitions (~250 ms), a gentle page-load rise, short card hover lift, a quiet search palette fade, a subtle projector-frame flicker on 404, and the hero deck's periodic GSAP flick/swap with a WebGL light sweep and cursor glow (paused off-screen, idle-throttled, and disabled under `prefers-reduced-motion`). No custom cursor, no smooth-scroll hijacking, no marquees, no picker. `prefers-reduced-motion` neutralises all of it.
- **Navigation:** plain multi-page links — no client router.

---

## Project map

```
~/Documents/
  mediaDB/              ← private vault repo (Obsidian opens this)
    Movies/             ← .md notes
    Series/             ← .md notes
    Media DB/images/    ← poster JPGs
    Movie-Series.base   ← view geometry
    .obsidian/          ← plugin config (includes API keys — repo is private)
  web/                  ← public site repo (this repo)
    scripts/
      sync-vault.mjs    vault → staging + posters + manifest + config
      publish.sh        one-command publish
      init-repo.sh      one-time git + GitHub repo bootstrap
      test-site.mjs     headless Chromium smoke + screenshot suite
      test-responsive.mjs 28-viewport device matrix + breakpoint composition suite
    src/
      content.config.ts Astro glob loader
      content/vault/    gitignored staging (+ _manifest.json)
      data/             curated.json, site.config.json (committed), plugin-config.json (ignored)
      lib/              normalisers: media, poster, property-map, dates, years, yaml, frontmatter, format, types
      layouts/          BaseLayout.astro, DetailLayout.astro
      components/       Nav, Footer, SearchOverlay, Tile, PosterCard, RatingBadge, MetaPill,
                        TagChips, CastList, CreditGrid, EmptyState
      pages/            index, catalog, top-picks, title/[id], 404
      scripts/          main.ts, nav.ts, palette.ts, catalog.ts, notes.ts, hero-deck.ts, index-data.ts
      styles/           tokens.css, base.css, components.css, pages.css, global.css
    public/             favicon.svg, posters/ (committed)
    dist/               committed build output
```

`plan.md` is the original project spec (superseded in places by this quiet redesign — most notably `/watch` was removed and landscape tiles became portrait); `status.md` is the living milestone log.
