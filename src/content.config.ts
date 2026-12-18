import { defineCollection, z } from 'astro:content';
import { glob } from 'astro/loaders';

const media = defineCollection({
  loader: glob({
    base: './src/content/vault',
    pattern: ['Movies/**/*.md', 'Series/**/*.md'],
    // IMDb id → clean, stable URLs (no `2015–2022` in the slug).
    generateId: ({ entry, data }) => {
      const id = typeof data.id === 'string' ? data.id.trim() : '';
      if (id) return id;
      return entry
        .replace(/\.md$/i, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
    },
  }),
  // PERMISSIVE on purpose: the Media DB plugin lets you rename or remove any
  // property. A strict schema would break the build on the first rename.
  schema: z.object({}).passthrough(),
});

export const collections = { media };
