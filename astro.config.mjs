import { defineConfig } from 'astro/config';

// The vault is private; this repo only ever contains the site + generated
// public assets. See plan.md for the full pipeline.
export default defineConfig({
  output: 'static',
  build: {
    format: 'directory',
  },
  prefetch: {
    prefetchAll: true,
    defaultStrategy: 'hover',
  },
  devToolbar: {
    enabled: false,
  },
});
