# Build Status — REEL / The Vault

Living milestone log for the Astro media site. Updated as each block lands.

**Last updated:** 2026-12-17 · 00:28
**Current focus:** local build + tests green; repo bootstrap and Surge deploy deferred by user

---

## Design direction (locked, revised)

**REEL / The Vault** — a quiet, reading-first archive. Editorial, warm, calm.
Not an Obsidian clone, and deliberately not the earlier maximal WebGL concept.

- **Mood:** small private notebook pressed into a website. Posters and notes are the heart.
- **Palette:** warm ink black, bone paper, signal vermilion, gold ratings, lime for “Seen”. No purple.
- **Type:** Instrument Serif (display + italic) · Space Grotesk (UI/body) · JetBrains Mono (metadata), self-hosted via Fontsource.
- **Posters:** portrait tiles at the source 380×562 ratio, fully visible in matte frames (`object-fit: contain`, never cropped); grid 4 cols desktop → 3 → 2 mobile.
- **Motion:** subtle only — short CSS fades (~250 ms), a gentle page-load rise, small hover lift, quiet palette fade; native scroll; `prefers-reduced-motion` neutralises everything. No GSAP, Lenis, WebGL, custom cursor, marquees, tilt, or client router.
- **Features kept:** archive with search + filters + URL state, curated top picks, detail pages with review body, `⌘K`/`/` quick search palette (may still be vetoed).
- **Features removed:** `/watch` picker and all seed logic, ticker, filmstrip, hero poster stack, rating dial.

---

## Milestones

### M0 — Context & design direction
- [x] Read `plan.md` and the live vault (5 titles, 5 posters, Base view, plugin config)
- [x] Lock visual concept, palette, type stack, motion system
- [x] Write `status.md`
- [x] **Redesign pivot:** simplified to a calm, reading-first archive (user feedback: minimal, subtle motion, readable notes; remove picker; full-size portrait posters)

### M1 — Scaffold
- [x] `package.json`, Astro config, tsconfig, gitignore/gitattributes
- [x] Install Astro 7.5.2, YAML, Fontsource fonts (GSAP + Lenis installed then removed in redesign)
- [x] Base project builds

### M2 — Data pipeline
- [x] `scripts/sync-vault.mjs` — plugin config + Base view + staging + posters + manifest + validation (0 warnings)
- [x] Generated `site.config.json`, `plugin-config.json`, `_manifest.json`
- [x] Validation report prints 5 ✓

### M3 — Content layer & normalizer
- [x] `content.config.ts` (glob loader, passthrough schema, IMDb ids)
- [x] `lib/*` — frontmatter, YAML, years, dates, posters, property map, formatting, media normalizer
- [x] Client index shape for search/filters (no picker)

### M4 — Design system & shell
- [x] Tokens, typography, reset, global styles (flat ink, no texture overlay)
- [x] BaseLayout (native MPA, fonts, `#media-index`, `data-page`), DetailLayout
- [x] Nav, simple mobile menu, quiet Footer, lean search palette

### M5 — Home
- [x] Calm hero with featured highest-rated portrait poster
- [x] Recently added shelf (4 titles)
- [x] Curated short-list preview
- [x] Removed WebGL shader, ticker, hero stack, reel CTA, duplicated full-archive grid

### M6 — Catalog
- [x] Server-rendered portrait cards
- [x] Search, type / genre / decade / watched / rating filters, sort
- [x] URL state, empty state, reset, native reflow (no Flip)

### M7 — Top picks
- [x] `/top-picks` curated shelves + fallback logic
- [x] `/watch` picker, seeds, PRNG, nav item deleted

### M8 — Detail & 404
- [x] Detail page: portrait poster beside title, inline ratings, plot, facts, actions
- [x] Review body via `render(entry)` with prose styles + “No notes yet” empty state
- [x] Cast, credits, related titles, prev/next pager
- [x] Quiet 404 with full poster grid (no filmstrip)

### M9 — Polish
- [x] Responsive pass (375 px → desktop; mobile grid 2 cols, no overflow)
- [x] Reduced motion, keyboard/focus, ARIA, contrast
- [x] Meta/OG tags, favicon

### M10 — Verification
- [x] `npm run sync` + `npm run build` clean — 9 pages (`/`, `/catalog/`, `/top-picks/`, 5 details, 404)
- [x] Dist checks: 5 posters, no `.md`, no internal config, no secrets, `/watch` gone
- [x] `scripts/test-site.mjs` rewritten for new design — **157/157 checks pass** (desktop + mobile + reduced motion, console clean, posters uncropped 0.676 ratio, palette, filters + URL state, mobile menu)
- [x] Screenshots in `.screenshots/` inspected for poster fit, readability and calmness
- [x] `scripts/publish.sh` written + dry-run verified (no git repo, no Surge publish)
- [x] `scripts/init-repo.sh` written (not executed)
- [x] `README.md` written

### M11 — Ship (deferred by user)
- [ ] `bash scripts/init-repo.sh` → creates `ratuuul/web` on GitHub (gh CLI is logged in as `ratuuul`; not run)
- [ ] `surge login` + `surge verify` (currently Not Authenticated; needs TTY)
- [ ] First `bash scripts/publish.sh` with chosen `SURGE_DOMAIN` — do not deploy until user confirms
- [ ] Optional: `public/CNAME`

---

## Key files
- `scripts/sync-vault.mjs` — vault → gitignored staging, posters, manifest
- `scripts/publish.sh` — preflight → sync → npm ci → build → secret scan → commit/push → surge
- `scripts/init-repo.sh` — one-time git + GitHub bootstrap
- `scripts/test-site.mjs` — puppeteer-core smoke + screenshot suite (157 checks)
- `src/lib/poster.ts` — static `_manifest.json` import (critical fix: fs read broke after bundling → null posters)
- `src/styles/{tokens,base,components,pages}.css` — calm editorial system, portrait tiles, reduced-motion rules
- `src/layouts/{BaseLayout,DetailLayout}.astro` — shell + detail template
- `src/pages/{index,catalog,top-picks,404}.astro`, `src/pages/title/[id].astro`
- `src/scripts/{main,nav,palette,catalog,index-data}.ts` — vanilla JS only
- `src/data/curated.json` — 3 shelves (The initiation, One sitting, Slow burn)

## Notes for next session
- Preview server runs at `http://localhost:4321` (`npm run preview -- --port 4321`) and serves `dist/` from disk after rebuilds; avoid `pkill -f "astro preview"`.
- 5 titles in vault: The Sopranos (9.2), Better Call Saul (9), House of Cards (8.6), It’s a Wonderful Life (8.6, seen), Eternal Sunshine of the Spotless Mind (8.3). No review bodies yet — details show the empty-notes block.
- `src/content/vault/` and `src/data/plugin-config.json` are generated by sync and gitignored; `_manifest.json` must exist at build (sync/prebuild guarantees it).
- `dist/` is committed; `src/data/site.config.json` is generated (timestamp changes each sync).
- Remaining decisions for user: confirm domain, whether to keep the quick-search palette, when to deploy.
