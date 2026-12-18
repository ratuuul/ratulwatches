#!/usr/bin/env node
/**
 * Vault → staging sync.
 *
 * Reads the private Obsidian vault (one level above this repo), resolves the
 * Media DB plugin settings and the Movie-Series.base view geometry, copies
 * notes verbatim into gitignored staging, copies referenced posters into
 * public/posters, and writes a manifest for build-time normalisation.
 *
 * Plain Node, no dependencies. Warnings never fail the build; hard errors do.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const siteDir = path.resolve(__dirname, '..');

// Default vault is sibling "mediaDB" (private repo); override with VAULT_DIR
const defaultVaultDir = path.join(siteDir, '..', 'mediaDB');
const vaultDir = path.resolve(process.env.VAULT_DIR ?? defaultVaultDir);

const stagingDir = path.join(siteDir, 'src/content/vault');
const dataDir = path.join(siteDir, 'src/data');
const postersDir = path.join(siteDir, 'public/posters');

const c = {
  reset: '\x1b[0m',
  dim: '\x1b[2m',
  bold: '\x1b[1m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  cyan: '\x1b[36m',
};
const useColor = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (code, s) => (useColor ? `${code}${s}${c.reset}` : s);

const warnings = [];
const errors = [];
const warn = (msg) => warnings.push(msg);
const fail = (msg) => errors.push(msg);

function readJson(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function stripQuotes(value = '') {
  const v = String(value).trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
    return v.slice(1, -1);
  }
  return v;
}

function slugify(value) {
  return String(value)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’']/g, '')
    .replace(/[–—]/g, '-')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Minimal frontmatter reader — only the scalar fields the pipeline needs. */
function readFrontmatter(raw) {
  const lines = String(raw).replace(/^\uFEFF/, '').split(/\r?\n/);
  if (lines[0]?.trim() !== '---') return {};
  const data = {};
  let key = null;
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim() === '---') break;
    const pair = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (pair) {
      key = pair[1];
      const value = pair[2].trim();
      if (value === '') {
        data[key] = [];
      } else {
        data[key] = stripQuotes(value);
      }
      continue;
    }
    const item = line.match(/^\s+-\s+(.*)$/);
    if (item && key) {
      if (!Array.isArray(data[key])) data[key] = [];
      data[key].push(stripQuotes(item[1]));
    }
  }
  return data;
}

/**
 * Make Obsidian-authored notes render the way they read in Obsidian.
 * Only the body is touched; frontmatter is preserved byte for byte.
 *
 *  1. Long inline-code spans that are really prose (an accidentally
 *     backtick-wrapped sentence) are unwrapped so they don't become code chips.
 *  2. Single newlines between plain prose lines become hard line breaks,
 *     matching Obsidian's reading view instead of CommonMark folding them
 *     into a space.
 */
const PROSE_PUNCTUATION = /[{}<>=;`$|\\]|https?:\/\/|\(\)/;

function looksLikeProse(value) {
  const text = String(value ?? '').trim();
  if (text.length < 48) return false;
  const words = text.split(/\s+/).filter((word) => /[A-Za-z]{2,}/.test(word));
  if (words.length < 7) return false;
  return !PROSE_PUNCTUATION.test(text);
}

function prepareNoteMarkdown(raw) {
  const lines = String(raw).replace(/^\uFEFF/, '').split(/\r?\n/);
  let bodyStart = 0;
  if (lines[0]?.trim() === '---') {
    for (let i = 1; i < lines.length; i += 1) {
      if (lines[i].trim() === '---') {
        bodyStart = i + 1;
        break;
      }
    }
  }

  const head = lines.slice(0, bodyStart);
  const body = lines.slice(bodyStart);
  const isBlockLine = (line) =>
    /^(\s{2,}|\t)/.test(line) ||
    /^(#{1,6}\s|[-*+]\s|\d+[.)]\s|>|\||```|~~~|<|[-*_]{3,}\s*$|\[[^\]]+\]:)/.test(line);

  let inFence = false;
  const prepared = body.map((line) => {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      return line;
    }
    if (inFence) return line;
    const unwrapped = line.replace(/(`+)([^`\n]+?)\1/g, (match, _ticks, content) =>
      looksLikeProse(content) ? content.trim() : match,
    );
    return unwrapped;
  });

  inFence = false;
  const withBreaks = prepared.map((line, index) => {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      return line;
    }
    const next = prepared[index + 1];
    if (inFence || !line.trim() || line !== line.trimEnd()) return line;
    if (!next || !next.trim() || inFence) return line;
    if (isBlockLine(line) || isBlockLine(next)) return line;
    if (/^\s*(```|~~~)/.test(next)) return line;
    return `${line}  `;
  });

  return [...head, ...withBreaks].join('\n');
}

/** Parse the subset of Movie-Series.base we depend on. */
function parseBaseViews(raw) {
  const views = [];
  let current = null;
  for (const line of String(raw).split(/\r?\n/)) {
    const t = line.trim();
    if (/^-\s*type:\s*cards\b/.test(t)) {
      current = { type: 'cards' };
      views.push(current);
      continue;
    }
    if (!current) continue;
    let m;
    if ((m = t.match(/^name:\s*(.+)$/))) current.name = stripQuotes(m[1]);
    if ((m = t.match(/^cardSize:\s*([\d.]+)/))) current.cardSize = Number(m[1]);
    if ((m = t.match(/^imageFit:\s*([A-Za-z]+)/))) current.imageFit = m[1];
    if ((m = t.match(/^imageAspectRatio:\s*([\d.]+)/))) current.imageAspectRatio = Number(m[1]);
    if ((m = t.match(/file\.folder\s*==\s*["']([^"']+)["']/))) current.folder = stripQuotes(m[1]);
  }
  return views;
}

function listNotes(folder) {
  const dir = path.join(vaultDir, folder);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((name) => name.toLowerCase().endsWith('.md'))
    .sort((a, b) => a.localeCompare(b))
    .map((name) => ({ name, full: path.join(dir, name) }));
}

// ---------------------------------------------------------------------------
// 1. Plugin config → effective folders / date format / property map
// ---------------------------------------------------------------------------

const pluginPath = path.join(
  vaultDir,
  '.obsidian/plugins/obsidian-media-db-plugin/data.json',
);
const plugin = readJson(pluginPath, null);
if (!plugin) {
  warn(`plugin config not found at ${path.relative(vaultDir, pluginPath)} — using defaults`);
}

const movieFolder = plugin?.movieFolder || 'Movies';
const seriesFolder = plugin?.seriesFolder || 'Series';
const imageFolder = plugin?.imageFolder || 'Media DB/images';
const customDateFormat = plugin?.customDateFormat || 'L';

const propertyMap = { movie: {}, series: {} };
for (const model of plugin?.propertyMappingModels ?? []) {
  if (!propertyMap[model.type]) continue;
  for (const prop of model.properties ?? []) {
    if (prop.mapping === 'remove') {
      propertyMap[model.type][prop.property] = null;
    } else if (prop.mapping === 'remap' && prop.newProperty) {
      propertyMap[model.type][prop.property] = prop.newProperty;
    } else {
      propertyMap[model.type][prop.property] = prop.property;
    }
  }
}

// ---------------------------------------------------------------------------
// 2. Base view geometry → site.config.json
// ---------------------------------------------------------------------------

const basePath = path.join(vaultDir, 'Movie-Series.base');
const baseRaw = fs.existsSync(basePath) ? fs.readFileSync(basePath, 'utf8') : '';
if (!baseRaw) warn('Movie-Series.base not found — falling back to default card geometry');

const baseViews = parseBaseViews(baseRaw);
const defaults = {
  movie: { name: 'Movies', folder: movieFolder, cardSize: 290, imageFit: 'contain', imageAspectRatio: 1.5 },
  series: { name: 'Series', folder: seriesFolder, cardSize: 300, imageFit: 'contain', imageAspectRatio: 1.45 },
};

const views = { movie: { ...defaults.movie }, series: { ...defaults.series } };
for (const view of baseViews) {
  const type =
    view.folder === movieFolder || view.name?.toLowerCase().includes('movie')
      ? 'movie'
      : view.folder === seriesFolder || view.name?.toLowerCase().includes('series')
        ? 'series'
        : null;
  if (!type) continue;
  views[type] = {
    ...views[type],
    ...(view.name ? { name: view.name } : {}),
    ...(view.folder ? { folder: view.folder } : {}),
    ...(Number.isFinite(view.cardSize) ? { cardSize: view.cardSize } : {}),
    ...(view.imageFit ? { imageFit: view.imageFit } : {}),
    ...(Number.isFinite(view.imageAspectRatio) ? { imageAspectRatio: view.imageAspectRatio } : {}),
  };
}

// ---------------------------------------------------------------------------
// 3. Copy notes verbatim + 4. copy posters + 5/6. snapshots & manifest
// ---------------------------------------------------------------------------

fs.rmSync(stagingDir, { recursive: true, force: true });
fs.rmSync(postersDir, { recursive: true, force: true });
ensureDir(stagingDir);
ensureDir(dataDir);
ensureDir(postersDir);

const manifest = {
  generatedAt: new Date().toISOString(),
  vault: path.basename(vaultDir),
  imageFolder,
  customDateFormat,
  items: [],
  posters: {},
};

const usedSlugs = new Set();
const seenIds = new Map();
const notes = [
  ...listNotes(movieFolder).map((n) => ({ ...n, folder: movieFolder, type: 'movie' })),
  ...listNotes(seriesFolder).map((n) => ({ ...n, folder: seriesFolder, type: 'series' })),
];

for (const note of notes) {
  const raw = fs.readFileSync(note.full, 'utf8');
  const data = readFrontmatter(raw);
  const destDir = path.join(stagingDir, note.folder);
  const dest = path.join(destDir, note.name);
  ensureDir(destDir);
  fs.writeFileSync(dest, prepareNoteMarkdown(raw));

  const stat = fs.statSync(note.full);
  fs.utimesSync(dest, stat.atime, stat.mtime);

  const type = data.type === 'series' ? 'series' : data.type === 'movie' ? 'movie' : note.type;
  const title = data.title || path.basename(note.name, '.md');
  const id = data.id || slugify(`${title} ${data.year ?? ''}`);

  if (seenIds.has(id)) {
    fail(`duplicate id "${id}" in ${note.folder}/${note.name} and ${seenIds.get(id)}`);
  } else {
    seenIds.set(id, `${note.folder}/${note.name}`);
  }

  // Poster: resolve the wikilink, copy the referenced JPG with a clean slug.
  let poster = null;
  const image = String(data.image ?? '');
  const wiki = image.match(/^\[\[(.+?)\]\]$/);
  if (wiki) {
    const sourceRel = wiki[1].trim();
    const sourceBase = path.basename(sourceRel);
    const sourceFull = path.join(vaultDir, sourceRel);
    if (fs.existsSync(sourceFull)) {
      const base = sourceBase.replace(/\.(jpe?g|png|webp)$/i, '');
      const withoutPrefix = base.replace(/^(movie|series)_/i, '');
      let slug = slugify(withoutPrefix) || slugify(base);
      if (usedSlugs.has(slug)) {
        let n = 2;
        while (usedSlugs.has(`${slug}-${n}`)) n += 1;
        slug = `${slug}-${n}`;
      }
      usedSlugs.add(slug);
      const ext = path.extname(sourceBase).toLowerCase() || '.jpg';
      const publicPath = `/posters/${slug}${ext}`;
      fs.copyFileSync(sourceFull, path.join(postersDir, `${slug}${ext}`));
      poster = { source: sourceRel, publicPath };
      manifest.posters[sourceBase] = publicPath;
    } else {
      warn(`missing poster: ${sourceRel} (${note.folder}/${note.name})`);
    }
  } else if (/^https?:\/\//i.test(image)) {
    poster = { source: image, publicPath: image, remote: true };
  } else if (image) {
    warn(`unrecognised image value in ${note.folder}/${note.name}: ${image}`);
  }

  manifest.items.push({
    file: `${note.folder}/${note.name}`,
    folder: note.folder,
    type,
    id,
    title,
    year: data.year ?? null,
    mtimeMs: stat.mtimeMs,
    poster,
  });

  const mark = poster ? paint(c.green, '✓') : paint(c.yellow, '!');
  const extra = poster ? paint(c.dim, `→ ${poster.publicPath}`) : paint(c.yellow, 'no poster');
  console.log(`  ${mark} ${note.folder}/${note.name}  ${extra}`);
}

// ---------------------------------------------------------------------------
// 7. Write generated config + manifest
// ---------------------------------------------------------------------------

const siteConfig = {
  generatedAt: new Date().toISOString(),
  source: 'Movie-Series.base',
  views,
};
fs.writeFileSync(
  path.join(dataDir, 'site.config.json'),
  `${JSON.stringify(siteConfig, null, 2)}\n`,
);

const pluginConfig = {
  generatedAt: new Date().toISOString(),
  customDateFormat,
  imageFolder,
  movieFolder,
  seriesFolder,
  propertyMap,
};
fs.writeFileSync(
  path.join(dataDir, 'plugin-config.json'),
  `${JSON.stringify(pluginConfig, null, 2)}\n`,
);

fs.writeFileSync(
  path.join(stagingDir, '_manifest.json'),
  `${JSON.stringify(manifest, null, 2)}\n`,
);

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------

const movieCount = notes.filter((n) => n.type === 'movie').length;
const seriesCount = notes.filter((n) => n.type === 'series').length;
console.log('');
console.log(
  `${paint(c.bold, 'sync')}  ${paint(c.cyan, String(notes.length))} notes  ` +
    `${paint(c.dim, `(${movieCount} movies, ${seriesCount} series)`)}  ` +
    `${paint(c.dim, `→ src/content/vault`)}`,
);
console.log(
  `      ${paint(c.dim, 'base view:')} movies ${views.movie.cardSize}px @ ${views.movie.imageAspectRatio} (${views.movie.imageFit}) · ` +
    `series ${views.series.cardSize}px @ ${views.series.imageAspectRatio} (${views.series.imageFit})`,
);
for (const w of warnings) console.log(`  ${paint(c.yellow, '!')} ${w}`);
for (const e of errors) console.log(`  ${paint(c.red, '✗')} ${e}`);

if (errors.length) {
  console.error(`\n${paint(c.red, `${errors.length} error(s)`)} — build stopped.`);
  process.exit(1);
}
console.log(
  `\n${paint(c.green, '✓ vault synced')}  ${paint(c.dim, `${warnings.length} warning(s)`)}\n`,
);
