import { parse } from 'yaml';

/**
 * Same options Astro uses for its own frontmatter parsing, so our parse and
 * Astro's can never disagree. `core` schema avoids YAML 1.1 footguns
 * (`yes` → boolean, `2015` → Date).
 */
export const yamlOptions = {
  customTags: ['timestamp'],
  merge: true,
  schema: 'core',
} as const;

export function parseYaml(raw: string): Record<string, unknown> {
  try {
    const parsed = parse(raw, yamlOptions as never);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
