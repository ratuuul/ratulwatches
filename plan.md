# Obsidian Media DB → Astro → GitHub → surge.sh

**Implementation plan** · Vault: `/home/rt/Documents/Movies-Series` (private) · Site project: `/home/rt/Documents/Movies-Series/web`

## Context

You have an Obsidian vault at `/home/rt/Documents/Movies-Series` with a **Media DB** community plugin and a `Movie-Series.base` view. Today it holds 5 titles (2 movies, 3 series) as `.md` notes with YAML frontmatter, plus local poster JPGs in `Media DB/images/`.

You want a proper movie/series site you can send to friends — for "what should I watch?" suggestions — while keeping your everyday workflow as normal Obsidian editing. The pipeline is fixed: **edit `.md` → run one bash script → site builds → GitHub → surge.sh.** No other services.

**Decisions locked in:**
- Stack: **Astro 7.5.2** (Node 26.13.1 satisfies its `>=22.23.4`), plain CSS, zero framework deps
- Features: detail pages, search + filters, "What should I watch?" picker, top-picks shelf
- Repo: **public**, but the **vault stays private** — notes never committed
- Publish: surge.sh subdomain

**Outcome:** `bash scripts/publish.sh` takes your vault to a live URL. Add a movie in Obsidian, run it again, done.

---

## Reference: your Obsidian Base view

`Movie-Series.base` — this is the source of truth for how you already like posters to look:

```yaml
views:
  - type: cards
    name: Movies
    filters:
      and:
        - file.folder == "Movies"
    image: note.image
    cardSize: 290
    imageFit: contain
    imageAspectRatio: 1.5
  - type: cards
    name: Series
    filters:
      and:
        - file.folder == "Series"
    image: note.image
    imageFit: contain
    cardSize: 300
    imageAspectRatio: 1.45
```

**What the site should reproduce from this:**

| Base setting | Value | Site equivalent |
|---|---|---|
| `image: note.image` | poster from the `image` frontmatter property | same — read `image`, resolve the wikilink |
| `imageFit: contain` | poster fully visible, never cropped | `object-fit: contain` — **not** `cover` |
| `cardSize` | 290 (Movies), 300 (Series) | poster tile width in px |
| `imageAspectRatio` | 1.5 (Movies), 1.45 (Series) | **landscape** tile ratio — wider than tall |
| `type: cards` | card grid | responsive card grid |

**Important consequence:** the real poster files are **380×562** (portrait, ~0.68 ratio), but the Base renders them in a **1.5 / 1.45 landscape box with `contain`**. That means Obsidian letterboxes them — a portrait poster in a landscape frame, with empty space on the left and right.

The site must reproduce this **exactly**, or it won't match what you already see. Two viable routes:

- **Route A — mirror the letterbox.** Tile is `aspect-ratio: 1.5` (Movies) / `1.45` (Series), poster is `object-fit: contain`, tile background is a neutral surface. Letterbox bars visible on every card, exactly like Obsidian. ✅ *Faithful — this is the recommendation.*
- **Route B — crop to fill.** Tile is `aspect-ratio: 1.5` but poster is `object-fit: cover`, so the poster is cropped top/bottom and fills the frame edge to edge. Looks cleaner in a web grid but **no longer matches your Obsidian view**.

Go with **Route A** for the grid so the site and your vault look like the same product. If you later decide the letterboxing looks sparse on the web, Route B is a one-line change (`object-fit: cover`) — but don't ship a mix of the two.

Also note `imageFit: contain` means the poster **must never be cropped** — so the detail-page poster should also be `contain`, not `cover`.

---

## Environment (all verified, not assumed)

| Fact | Value |
|---|---|
| Astro latest | `7.5.2` — needs Node `>=22.23.4`; you have **26.13.1** ✓ |
| Astro's YAML lib | **`yaml` v2.9.1** via `@astrojs/internal-helpers/yaml`, options `{customTags:['timestamp'], merge:true, schema:'core'}` — we add `yaml` as a direct dep to match exactly |
| `gh` CLI | `/usr/bin/gh` v2.104.0, **authenticated as `ratuuul`**, scopes `gist,read:org,repo,workflow` ✓ |
| `surge` | `/home/rt/.npm-global/bin/surge` v0.59.0 — installed, **NOT logged in** (no `~/.netrc`) |
| Posters | all 5 are exactly **380×562** (portrait, ~0.68 ratio) |
| Plugin config | `customDateFormat: "L"` (→ MM/DD/YYYY), `imageDownload: true`, `imageFolder: "Media DB/images"`, `movieFolder: "Movies"`, `seriesFolder: "Series"` |
| Property mapping | `propertyMappingModels` is an array of `{type, properties:[{property,newProperty,mapping,locked,wikilink}]}`; all currently `default` |

### Data quirks the parser must handle (verified against the real files)

| Field | Actual value | Trap |
|---|---|---|
| `year` (movie) | `"2004"` quoted string | — |
| `year` (series) | `2015–2022` unquoted, **en dash U+2013** | Not a number, not a range to YAML. Also in the **filename**. |
| `onlineRating` | `9` for BCS | **integer**, not float |
| `premiere`/`airedFrom` | `03/19/2004` | **MM/DD/YYYY**, not ISO. Plugin setting is `customDateFormat: "L"`, changeable. |
| `boxOffice` | `$34,400,301` | unquoted string w/ `$` and commas |
| `tags` | `mediaDB/tv/movie` | **scalar** slash-string, not a list |
| `image` | `"[[Media DB/images/movie_X (2004).jpg]]"` | quoted wikilink; may become a remote URL if `imageDownload` is turned off |
| `episodes` | `0` on all series | OMDb never fills it — meaningless, ignore |
| `personalRating` | `0` on all items | 0 = unrated, not "rated 0" |
| `director` | movies only | Series omit it entirely |
| `premiere`/`boxOffice` | movies only | Series omit them |
| Filenames | `It's a Wonderful Life (1947).md`, `Better Call Saul (2015–2022).md` | apostrophe + en dash + spaces + parens |

---

## Architecture

### Where the project lives: **inside the vault** → `/home/rt/Documents/Movies-Series/web`

The site is a subfolder of your Obsidian vault. This keeps everything about the project in one place, next to the notes it reads.

Consequences of living inside the vault, and how each is handled:

| Concern | Handling |
|---|---|
| **Obsidian indexes `node_modules/`** — 300+ MB, thousands of `README.md` files, pollutes global search | `node_modules/` is gitignored, and Obsidian respects `.gitignore` when "Excluded files" is set to match it. Add the setting in Obsidian → Settings → Files & Links → Excluded files: `web/node_modules`, `web/dist`, `web/.astro` |
| **The git repo must not contain your notes** | `git init` runs *inside* `web/`, so the repo root is `web/` — the vault's `Movies/`, `Series/`, `Media DB/` are one level up and are **outside** the repo entirely. Plus `.gitignore` covers `src/content/vault/` and `src/data/plugin-config.json` |
| **`.tmdb_key` sits at the vault root** | It's outside the `web/` repo root and additionally matched by `.gitignore` (`*.key`, `.tmdb_key`) |
| **A stray `git init` at the vault root later** | The publish script scans `dist/` for secrets before pushing, and the `.gitignore` inside `web/` won't protect a future vault-root repo — worth a note in the README |

The vault stays exactly where it is; only `web/` is added to it.

### Data flow (4 stages)

```
Obsidian vault  ──[scripts/sync-vault.mjs]──▶  staging (gitignored)
                                                   │
                     ┌─────────────────────────────┘
                     ▼
              Astro glob loader  ──▶  src/lib/media.ts (normalizer)  ──▶  MediaItem[]
                     │
                     ├──▶ src/pages/*.astro  ──▶  dist/  ──▶  surge.sh
                     └──▶ note body via render() ──▶  "My review" on detail page
```

### Stage 1 — `scripts/sync-vault.mjs` (plain Node, no deps)

1. Read `../.obsidian/plugins/obsidian-media-db-plugin/data.json` → resolve **effective** folders (`movieFolder`, `seriesFolder`), image folder, and `customDateFormat` from config rather than hardcoding.
2. Read `../Movie-Series.base` → extract per-view `cardSize`, `imageFit`, `imageAspectRatio`, and match each view to a media type via its `file.folder ==` filter. Write these into the generated `src/data/site.config.json`.
3. Copy `../Movies/*.md` + `../Series/*.md` **verbatim** (bytes + original mtime via `fs.utimesSync`) → `src/content/vault/`.
4. Copy `../Media DB/images/*.jpg` → `public/posters/<slug>.jpg` (slugified ASCII: `its-a-wonderful-life-1947.jpg`), and record the mapping.
5. Write a **resolved plugin snapshot** to `src/data/plugin-config.json` (effective property map + date format + folders) so there is exactly one reader of the plugin config.
6. Write `_manifest.json` with per-file `mtimeMs` (drives "Recently added") and the poster map.
7. **Validation pass** — print a friendly report before the build can die:
   ```
   ✓ Movies/It's a Wonderful Life (1947).md   → tt0038650
   ! Series/House of Cards (2013–2018).md
     ! missing poster: series_House of Cards (2013–2018).jpg
   ```
   Warnings don't fail the build; errors do (exit 1).

### Stage 2 — `src/content.config.ts`

```ts
import { defineCollection, z } from 'astro:content';
import { glob } from 'astro/loaders';

const media = defineCollection({
  loader: glob({
    base: './src/content/vault',
    pattern: ['Movies/**/*.md', 'Series/**/*.md'],
    generateId: ({ entry, data }) => resolveEntryId(data, entry), // IMDb id → clean URLs
  }),
  // PERMISSIVE on purpose: the plugin lets you rename/remove any property.
  schema: z.object({}).passthrough(),
});
```

**Why passthrough, not a strict schema:** `propertyMappingModels` lets you rename or remove any property at any time. A fixed Zod schema would hard-fail the build the day you rename `title` → `myTitle`. The normalizer resolves effective names at build time instead, with a canonical-name fallback.

**Why `generateId`:** the default slug comes from the filename, leaking `2015–2022` into URLs. Returning the IMDb id (`tt0038650`) gives clean, stable URLs.

### Stage 3 — `src/lib/media.ts` (the normalizer — the heart of this)

**YAML:** use the `yaml` package with **Astro's exact options** (`{customTags:['timestamp'], merge:true, schema:'core'}`) so our parse and Astro's can never disagree. `schema:'core'` also avoids YAML 1.1's footguns (`yes`→boolean, `2015`→Date).

**Frontmatter splitter:** write our own (~25 lines) rather than use Astro's internal helper. Astro's regex stops at the *first* `---` after the opening fence — which breaks the moment a note body contains a horizontal rule, the single most common Obsidian idiom. Ours takes the first line-anchored closing fence and leaves body rules untouched.

**Effective property names** (`src/lib/property-map.ts`): read `propertyMappingModels` → for each type build `{canonical: effective}`. `remap` → use `newProperty`; `remove` → skip the field; `default` → as-is. `pick()` falls back to the canonical name if the effective one is missing, so partially-renamed vaults still work.

**Year** — handles single years and ranges with en dash / em dash / hyphen:
```ts
const YEAR_RE = /^\s*(\d{4})\s*(?:[–—-]\s*(\d{4}))?\s*$/;
// → { year: 2015, yearEnd: 2022, label: '2015–2022' }  (canonical en dash)
```

**Dates** — accept `MM/DD/YYYY`, `YYYY-MM-DD`, ISO datetime, in any order, regardless of the plugin's `customDateFormat`. A format switch never breaks the site.

**Poster** — resolve wikilink **or** remote URL:
```
[[Media DB/images/foo (2004).jpg]]  →  lookup basename in manifest  →  /posters/foo-2004.jpg
https://image.tmdb.org/...           →  used as-is
```
Falls back to a CSS placeholder when a poster is missing.

**Other:** `duration: "108 min"` → 108; `boxOffice: "$34,400,301"` → 34400301 (numeric, for sorting) + raw string; `tags` → split on `/`; `personalRating: 0` → treated as **unrated** for the top-picks shelf; `episodes` read but ignored.

**Markdown body:** the detail page calls `render(entry)` (Astro's own pipeline) → the note body renders as your **personal review** with full markdown support. List pages use a cheap 5-line markdown-strip for a teaser instead.

### Stage 4 — Build & publish (`scripts/publish.sh`)

```bash
preflight → sync → npm ci → build → SECRET SCAN → git commit+push → surge publish
```

Ordering guarantees:
- **Build failure ⇒ nothing committed, nothing published** (`set -euo pipefail`).
- **Secret scan failure ⇒ nothing committed, nothing published.** Scans `dist/` for `tmdb_key`, `api-key-tmdb`, and vault `.md` paths.
- Surge not logged in ⇒ the git push already happened (source of truth is current) but nothing published; the script prints three exact fixes.

Env knobs: `VAULT_DIR` (defaults to the parent of the site dir — `..` — since the site now lives inside the vault), `SURGE_DOMAIN`, `SURGE_TOKEN`, `SKIP_PUSH=1`, `SKIP_PUBLISH=1`.

**`dist/` IS committed.** ~200 KB per version. Rationale: GitHub becomes a browsable archive of every published revision, and any old version can be re-published with `git checkout <sha> && surge ./dist <domain>`. No GitHub Actions — the vault's notes are outside the `web/` repo, so CI can't rebuild it. The local script is the source of truth.

`npm run` scripts: `sync`, `predev`→sync, `dev`, `prebuild`→sync, `build`, `preview`, `publish`. The `prebuild` hook means `npm run build` is self-sufficient.

---

## Card / poster rendering spec

Derived directly from `Movie-Series.base`.

**Grid tile** (per media type):
```css
/* Movies  — cardSize 290, imageAspectRatio 1.5 */
.tile--movie   { --tile-w: 290px; --tile-ratio: 1.5; }

/* Series  — cardSize 300, imageAspectRatio 1.45 */
.tile--series  { --tile-w: 300px; --tile-ratio: 1.45; }

.tile {
  width: 100%;
  max-width: var(--tile-w);
  aspect-ratio: var(--tile-ratio);
  background: var(--surface-2);       /* the letterbox backdrop */
  display: grid;
  place-items: center;
  overflow: hidden;
}
.tile__poster {
  max-width: 100%;
  max-height: 100%;
  width: auto;
  height: auto;
  object-fit: contain;                /* imageFit: contain — never crop */
}
```

**Grid:**
```css
.grid {
  display: grid;
  gap: var(--gap);
  grid-template-columns: repeat(auto-fill, minmax(min(var(--tile-w), 100%), 1fr));
}
```

**Detail-page poster** — same `contain` rule, larger box:
```css
.detail__poster {
  max-height: 70vh;
  width: auto;
  max-width: 100%;
  object-fit: contain;                /* consistent with the base view */
}
```

**Metadata row under each card** (mirrors the Base's card caption): title, year (range for series), genres, rating.

**Per-type ratio is data, not CSS duplication:** `cardSize`, `imageFit`, and `imageAspectRatio` live in the generated `src/data/site.config.json`, keyed by media type — and are extracted straight from `Movie-Series.base` by the sync script (Stage 1, step 2). Your Base view is the single source of truth for card appearance: change it in Obsidian, rebuild, and the site follows.

---

## Search, filters & the picker

**Decision: plain `<script>` + inline JSON. No islands, no Pagefind, no Fuse.js.**
- **Islands/framework** — would add `react`/`preact` + `@astrojs/react` for what is ~80 lines of DOM work.
- **Pagefind** — a post-build WASM indexer for large content-rich sites; it indexes page *text*, so filtering by `watched` or `genre` (our actual requirement) isn't what it does. Wrong tool for 5 items.
- **Fuse.js** — 25 KB of fuzzy matching for a substring search.

**Key simplification: cards are rendered server-side and JS toggles `hidden`.** No client-side templating, no duplicated markup, no `innerHTML` risk.

Filters: type · genre · year · watched/unwatched · min-rating slider · text search · sort (recent, personal rating, online rating, A–Z, newest, oldest). Filter state is written to the URL via `history.replaceState` so a filtered view is shareable with a friend.

**"What should I watch?" picker** — client-side, same JSON index. A random **unwatched** pick appears on page load. "Shuffle" animates through posters (~700ms) before landing. **URL-seedable**: `?seed=42` makes the pick deterministic, so you can send a friend the exact same suggestion — both see the same title. Uses a Mulberry32 PRNG. Filter chips: Movies only / Series only / Unwatched only / Genre.

**Curated shelves** live in `src/data/curated.json` (IMDb ids) because "must watch" is a human judgement, not an algorithm. With zero config it falls back to `personalRating >= 8` → `onlineRating >= 8.5` → top 5 by rating, so a shelf is never empty.

---

## Files to create

```
/home/rt/Documents/Movies-Series/          ← the Obsidian vault (private, never committed)
├── Movies/  Series/  Media DB/  Movie-Series.base  .obsidian/  .tmdb_key
└── web/                                 ← the git repo (GitHub: ratuuul/web)
    ├── plan.md                          ← this document
    ├── .gitignore  .gitattributes  README.md  astro.config.mjs  package.json  tsconfig.json
    ├── scripts/
    │   ├── sync-vault.mjs        ← vault → staging, plugin config, base-view config, manifest, validation
    │   ├── publish.sh            ← THE one command
    │   └── init-repo.sh          ← one-time git init + gh repo create
    ├── src/
    │   ├── content.config.ts     ← glob loader + passthrough schema + generateId
    │   ├── content/vault/        ← ⚠️ GITIGNORED staging
    │   ├── data/                 ← curated.json, site.config.json (committed); plugin-config.json (gitignored)
    │   ├── lib/                  ← media.ts, property-map.ts, dates.ts, years.ts, poster.ts,
    │   │                            yaml.ts, frontmatter.ts, format.ts, base-view.ts
    │   ├── layouts/              ← BaseLayout.astro, DetailLayout.astro
    │   ├── components/           ← Nav, Footer, PosterCard, Tile, Shelf, RatingBadge,
    │   │                            MetaPill, TagChips, CastList, CreditGrid, EmptyState
    │   ├── pages/                ← index, catalog, watch, top-picks, 404, title/[id]
    │   ├── scripts/              ← catalog.ts, picker.ts, nav.ts
    │   └── styles/               ← tokens.css, base.css, components.css, global.css
    ├── public/                   ← posters/ (committed), CNAME, favicon.svg
    └── dist/                     ← ✅ COMMITTED — the published site
```

**URL scheme:** `/` · `/catalog` · `/watch` · `/top-picks` · `/title/tt0038650/`

`.gitignore` covers `src/content/vault/`, `src/data/plugin-config.json`, `node_modules/`, `.astro/`, `.tmdb_key`, `*.key`, `.env*`. Because the repo root is `web/`, the vault's notes, posters, plugin config, and `.tmdb_key` are all **outside** the repo and can never be committed by accident.

---

## Setup steps (one-time, with you present)

0. **Obsidian → Settings → Files & Links → Excluded files** — add these so Obsidian skips the build output and keeps `node_modules` out of search:
   ```
   web/node_modules
   web/dist
   web/.astro
   ```
   (Obsidian matches these against gitignore-style patterns.)
1. `git init -b main` inside `/home/rt/Documents/Movies-Series/web` — the repo root is `web/`, so the vault's notes stay outside the repo.
2. `gh repo create web --public --source=. --remote=origin --push`
   — public because `dist/` holds exactly what the public surge site already shows; a private repo buys no privacy while giving up free source hosting + revision history. Flip later with `gh repo edit --visibility private`.
3. **`surge login`** (interactive, needs a TTY) → `surge verify` (click the emailed link) → `surge whoami`.
   After login writes `~/.netrc`, surge works non-interactively and no token is needed. If not, `surge tokens add --domain <domain>` + `export SURGE_TOKEN=...`.
4. **First publish claims the subdomain** — surge subdomains are publicly claimable, so claim it immediately. Pick something less obvious than `movies.surge.sh`.

Then the loop is just: **edit `.md` in Obsidian → `bash scripts/publish.sh`**.

---

## Verification

**Local build:**
```bash
npm run sync                 # validation table shows 5 ✓
npm run build
find dist -name index.html   # expect 5 detail pages + 4 index pages + 404
ls dist/posters/             # expect 5 .jpg
find dist -name '*.md'       # MUST be empty — no vault notes leaked
grep -RIl "tmdb_key\|api-key-tmdb" dist/   # MUST NOT match
grep -o "2015–2022" dist/title/tt3032476/index.html   # en dash renders
```

**Card spec check** (must match the Base):
```bash
# tile ratios came from Movie-Series.base
grep -o '1\.5\|1\.45' dist/index.html | sort -u          # expect both ratios present
# posters are contained, never cropped — verify the CSS rule made it into the bundle
grep -o 'object-fit:[a-z]*' dist/_astro/*.css | sort -u   # expect contain
```

**Script dry run:** `SKIP_PUSH=1 SKIP_PUBLISH=1 bash scripts/publish.sh`

**Live after publish:**
```bash
DOMAIN=<your-domain>.surge.sh
curl -sS -o /dev/null -w "%{http_code}\n" "https://$DOMAIN/"           # 200
for p in "" catalog/ watch/ top-picks/ title/tt0038650/ title/tt3032476/; do
  curl -sS -o /dev/null -w "$p %{http_code}\n" "https://$DOMAIN/$p"; done   # all 200
curl -sS -o /dev/null -w "poster %{http_code} %{content_type}\n" \
  "https://$DOMAIN/posters/better-call-saul-2015-2022.jpg"               # 200 image/jpeg
curl -sS "https://$DOMAIN/" | grep -oE "It's a Wonderful Life|The Sopranos|Better Call Saul|House of Cards|Eternal Sunshine"
# expect all 5 titles
```

**Manual QA:**
- Grid tiles are **landscape** (1.5 movies / 1.45 series) with the portrait poster letterboxed inside, exactly like Obsidian — posters **not cropped**
- Detail-page poster also fully visible, not cropped
- Typing "sop" finds The Sopranos instantly
- Filters compose (Drama + unwatched + rating ≥ 8)
- Picker shows a pick on load; Shuffle animates
- 375px mobile: no horizontal scroll
- Keyboard focus rings visible; `/` focuses search

---

## Risks

| Risk | Mitigation |
|---|---|
| You rename a property in plugin settings → build breaks | Passthrough schema + effective-name map with canonical fallback |
| Note body contains `---` | Our splitter takes the first line-anchored fence only; body rules survive |
| `year` becomes a plain year (TMDB) | Parser handles single years and all three dash types |
| `customDateFormat` changes | Date parser accepts MM/DD/YYYY and YYYY-MM-DD regardless |
| `imageDownload` turned off → remote posters | Resolver returns the remote URL as-is |
| Obsidian indexing `node_modules` | Site lives in `web/` inside the vault — gitignored, and added to Obsidian's "Excluded files" |
| Notes accidentally committed | `.gitignore` + pre-publish secret scan over `dist/` |
| Surge not logged in | Preflight check → three exact fixes, nothing published |
| Subdomain squatted | Claim it at first publish |
| `dist/` growing in git history | ~200 KB/version — trivial |

## Implementation order

1. Scaffold: `package.json`, `astro.config.mjs`, `tsconfig.json`, `.gitignore`, install deps
2. Pipeline: `sync-vault.mjs` (incl. Base-view parser) + `src/lib/*` + `content.config.ts` → verify `npm run sync` prints 5 ✓ and extracts cardSize/ratio
3. Styles: `styles/*` + `BaseLayout` + `Nav`/`Footer` + `Tile`/`PosterCard` per the Base spec
4. Pages: `index` → `title/[id]` → `catalog` + `catalog.ts` → `watch` + `picker.ts` → `top-picks`
5. Ship: `init-repo.sh` + `gh repo create` → `surge login` → first publish → `publish.sh` → README

## Deliverables

1. **`/home/rt/Documents/Movies-Series/web/plan.md`** — this plan, living in the `web` folder as a permanent reference for the project.
2. The full Astro site at `/home/rt/Documents/Movies-Series/web/` (git repo → GitHub `ratuuul/web`).
3. A live surge.sh URL serving the built site.

`plan.md` sits at the repo root alongside the code — it's the project spec, not part of the build output.
