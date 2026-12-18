# Long-note Rail Implementation Plan

> **For agentic workers:** Implement task-by-task in this session; no git repo is present.

**Goal:** Give long field notes a sticky left rail (heading, reading meta, heading contents) beside the existing 66ch prose, on desktop only.

**Architecture:** Server renders the notes heading + hidden rail extras + note reader inside a `.detail__notes-layout` grid. `notes.ts` already decides whether a note exceeds the 32rem clamp; that same decision now adds `.is-long` to the layout, reveals the rail extras, populates a contents list from body headings, and wires contents links to expand + scroll.

**Tech Stack:** Astro static components, vanilla TypeScript, CSS grid/sticky, puppeteer-core test script.

**Spec:** `docs/superpowers/specs/2026-12-17-long-note-rail-design.md`

## Tasks

### Task 1: Markup + styles

- [x] Update `DetailLayout.astro` notes section to a layout wrapper with rail aside containing existing section head + hidden `.note-rail` (tag, meta, hidden TOC nav/list) and existing reader body.
- [x] Add CSS in `pages.css`: layout grid, long desktop 2-col sticky rail with constrained max-height/scroll, contents list styling with relative level indentation on desktop and wrapped inline links on narrow, heading scroll-margin-top, reduced motion untouched.
- [x] Verify short/empty notes still render as before (rail extras hidden, single column).

### Task 2: Behaviour in `notes.ts`

- [x] Query layout/rail/meta/toc; compute stats once; build TOC from `h2,h3,h4` headings in note body (ensure IDs, skip if <2 headings).
- [x] In `measure()`, when collapsible add `.is-long` to layout and reveal rail; otherwise remove/hide. Keep existing collapse/expand logic via a shared `setExpanded`; finish callback support for TOC scrolling.
- [x] Contents clicks: expand if collapsed, then scroll target below nav; update hash. Expand on load when URL hash targets a note heading. Keep focus-in auto-open, reduced motion instant, resize/font handling.

### Task 3: Tests + docs + visual verification

- [x] Update `scripts/test-site.mjs`: adjust existing long-note expectations; add checks for rail layout/side-by-side/sticky, contents list + meta, TOC link opens & jumps to heading, short/empty note no rail, mobile stacked rail no overflow, reduced motion note toggle still instant.
- [x] Rebuild (`npm run build`), run full browser suite, visually inspect long-note rail collapsed/expanded in dark/light, scrolled sticky state, and mobile; verify short-note page unchanged.
- [x] Update README notes bullet; fix any issues found.
