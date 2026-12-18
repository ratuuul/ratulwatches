import manifestJson from '../content/vault/_manifest.json';

export interface ManifestPoster {
  source: string;
  publicPath: string;
  remote?: boolean;
}

export interface ManifestItem {
  file: string;
  folder: string;
  type: 'movie' | 'series';
  id: string;
  title: string;
  year: string | null;
  mtimeMs: number;
  poster: ManifestPoster | null;
}

interface Manifest {
  items: ManifestItem[];
  posters: Record<string, string>;
}

let cached: Manifest | undefined;

/**
 * The manifest is imported statically so Vite bundles it with the build —
 * reading it via `fs` + `import.meta.url` breaks once modules are bundled
 * (the SSR chunk no longer sits next to `src/content/vault`).
 */
export function getManifest(): Manifest {
  if (!cached) {
    const raw = manifestJson as Partial<Manifest>;
    cached = {
      items: Array.isArray(raw.items) ? raw.items : [],
      posters: raw.posters && typeof raw.posters === 'object' ? raw.posters : {},
    };
  }
  return cached;
}

export function manifestItemFor(
  id: string,
  filePath?: string,
): ManifestItem | undefined {
  const manifest = getManifest();
  const byId = manifest.items.find((item) => item.id === id);
  if (byId) return byId;
  if (!filePath) return undefined;
  const base = filePath.split('/').pop();
  return manifest.items.find((item) => item.file.endsWith(`/${base}`));
}

/**
 * Resolve `[[Media DB/images/foo.jpg]]` through the manifest, or pass a remote
 * URL through untouched. Returns null when a poster is genuinely missing.
 */
export function resolvePoster(
  image: unknown,
  manifestItem?: ManifestItem,
): { poster: string | null; remote: boolean } {
  if (manifestItem?.poster?.publicPath) {
    return {
      poster: manifestItem.poster.publicPath,
      remote: Boolean(manifestItem.poster.remote),
    };
  }

  const value = String(image ?? '').trim();
  if (!value) return { poster: null, remote: false };
  if (/^https?:\/\//i.test(value)) return { poster: value, remote: true };

  const wiki = value.match(/^\[\[(.+?)\]\]$/);
  if (wiki) {
    const source = wiki[1].trim();
    const base = source.split('/').pop() ?? source;
    const manifest = getManifest();
    const publicPath = manifest.posters[base];
    if (publicPath) return { poster: publicPath, remote: false };
  }

  return { poster: null, remote: false };
}
