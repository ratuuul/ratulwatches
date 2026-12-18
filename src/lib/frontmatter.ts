/**
 * Frontmatter splitter that closes on the first line-anchored `---` fence.
 *
 * Astro's internal helper stops at the first `---` after the opening fence,
 * which breaks as soon as a note body contains a horizontal rule — the most
 * common Obsidian idiom. This keeps body rules intact.
 */
export function splitFrontmatter(raw: string): { data: string; body: string } {
  const text = String(raw ?? '').replace(/^\uFEFF/, '');
  const lines = text.split(/\r?\n/);
  if (lines[0]?.trim() !== '---') return { data: '', body: text };

  for (let i = 1; i < lines.length; i += 1) {
    if (lines[i].trim() === '---') {
      return {
        data: lines.slice(1, i).join('\n'),
        body: lines.slice(i + 1).join('\n'),
      };
    }
  }
  return { data: '', body: text };
}
