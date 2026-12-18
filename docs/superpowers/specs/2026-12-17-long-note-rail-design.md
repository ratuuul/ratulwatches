# Long-note rail — short design

## Intent

Long field notes currently collapse to a 32rem preview with “Keep reading”. On desktop the notes area is a single 66ch column inside a 1240px container, leaving the right side empty. For long notes only, add a slim sticky left rail so the section reads as two columns and the empty space becomes useful navigation.

## Agreed behaviour

- **Trigger:** exactly the same length check as the “Keep reading” preview (≥ ~32rem of note body). Short notes keep today's single-column layout with no rail and no extra chrome.
- **Long note, desktop (≥ 1024px):** two-column grid — sticky rail on the left, 66ch prose on the right. Rail holds the “Field notes / From the notebook.” heading, a “Personal note” tag, reading time and word count. If the note body contains at least two `h2`/`h3`/`h4` headings, the rail also shows an “In this note” contents list linking to each heading.
- **Long note, narrow (< 1024px):** single column; rail content stacks compactly above the prose, with contents links wrapping horizontally.
- **Long note, no headings:** no contents list and no placeholder — the rail still shows heading, “Personal note”, reading time and word count.
- **No JS / print:** no rail extras are shown; the full note stays in the HTML in the original single-column layout. Print reveals the whole note without controls.
- **Contents links:** clicking a section while the note is collapsed expands it first, then scrolls that heading below the nav island; history hash updates.
- **Deep links:** loading a detail page with a hash pointing at a heading inside a long note expands the note.
- **Motion/accessibility:** respects `prefers-reduced-motion` (instant open/scroll), preserves existing collapse/expand, focus-in auto-open, and heading scroll offset below the dark nav island.

## Files

- `src/layouts/DetailLayout.astro` — wrap notes section in a layout with rail aside; move existing heading into the rail; add hidden rail extras menu placeholders.
- `src/scripts/notes.ts` — populate contents from note headings, show rail when collapsible, sync meta, handle contents clicks/deep links.
- `src/styles/pages.css` — long-note grid, sticky rail, contents list, narrow-screen stacked compact rail, heading scroll margins.
- `scripts/test-site.mjs` — update/add checks for rail layout, contents, navigation, short-note fallback, mobile stacking, reduced motion.
- `README.md` — note long-note rail behaviour.
