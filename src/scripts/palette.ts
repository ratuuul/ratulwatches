import type { ClientMediaItem } from '../lib/types';
import { formatDuration, formatRating } from '../lib/format';
import { escapeHtml, readMediaIndex } from './index-data';
import { closeMenu } from './nav';

const RECENTS_KEY = 'reel-palette-recents';
const MAX_RECENTS = 5;

let open = false;
let bound = false;
let lastFocused: HTMLElement | null = null;
let recents: string[] = readRecents();

export function isPaletteOpen(): boolean {
  return open;
}

function readRecents(): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(RECENTS_KEY) ?? '[]') as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
      .map((value) => value.trim().replace(/\s+/g, ' ').slice(0, 80))
      .slice(0, MAX_RECENTS);
  } catch {
    return [];
  }
}

function saveRecents(): void {
  try {
    localStorage.setItem(RECENTS_KEY, JSON.stringify(recents));
  } catch {
    /* storage disabled — recents still work for this visit */
  }
}

function rememberSearch(query: string): void {
  const cleaned = query.trim().replace(/\s+/g, ' ').slice(0, 80);
  if (!cleaned) return;
  recents = [
    cleaned,
    ...recents.filter((term) => term.toLowerCase() !== cleaned.toLowerCase()),
  ].slice(0, MAX_RECENTS);
  saveRecents();
}

function clearRecents(): void {
  recents = [];
  saveRecents();
}

function scoreItem(item: ClientMediaItem, tokens: string[], raw: string): number {
  const title = item.title.toLowerCase();
  let score = 0;
  if (raw && title.startsWith(raw)) score += 12;
  if (raw && title.includes(raw)) score += 8;
  for (const token of tokens) {
    if (title.includes(token)) score += 4;
    else if (item.genres.some((g) => g.toLowerCase().includes(token))) score += 2;
    else if (
      item.directors.some((d) => d.toLowerCase().includes(token)) ||
      item.actors.some((a) => a.toLowerCase().includes(token))
    ) {
      score += 2;
    } else if (item.plot.toLowerCase().includes(token)) {
      score += 1;
    }
  }
  return score;
}

function titleResultMarkup(item: ClientMediaItem, index: number): string {
  const typeLabel = item.type === 'movie' ? 'Film' : 'Series';
  const duration = formatDuration(item.duration);
  const meta = [
    escapeHtml(item.year),
    typeLabel,
    duration !== '—' ? escapeHtml(duration) : '',
    item.watched ? 'Seen' : '',
  ]
    .filter(Boolean)
    .join(' · ');
  const thumb = item.poster
    ? `<img src="${escapeHtml(item.poster)}" alt="" loading="lazy" decoding="async" />`
    : '';
  return `<li
    class="palette__result palette__option${index === 0 ? ' is-active' : ''}"
    id="palette-opt-${index}"
    role="option"
    aria-selected="${index === 0 ? 'true' : 'false'}"
  >
    <a href="${escapeHtml(item.href)}" tabindex="-1">
      <span class="palette__thumb">${thumb}</span>
      <span class="palette__r-main">
        <span class="palette__r-title">${escapeHtml(item.title)}</span>
        <span class="palette__r-meta">${meta} · <b>★ ${formatRating(item.onlineRating)}</b></span>
      </span>
      <span class="palette__r-arrow" aria-hidden="true">→</span>
    </a>
  </li>`;
}

function syncActiveDescendant(): void {
  const results = document.getElementById('palette-results');
  const input = document.getElementById('palette-input') as HTMLInputElement | null;
  if (!results || !input) return;
  const active = results.querySelector<HTMLElement>('.palette__option.is-active');
  if (active?.id) input.setAttribute('aria-activedescendant', active.id);
  else input.removeAttribute('aria-activedescendant');
}

function renderPaletteResults(query: string): void {
  const results = document.getElementById('palette-results');
  const input = document.getElementById('palette-input') as HTMLInputElement | null;
  if (!results) return;

  const items = readMediaIndex();
  const raw = query.trim().toLowerCase();
  const tokens = raw.split(/\s+/).filter(Boolean);

  if (!tokens.length) {
    let optionIndex = 0;
    const parts: string[] = [];
    const nextId = () => `palette-opt-${optionIndex}`;

    if (recents.length > 0) {
      parts.push(
        `<li class="palette__section" role="presentation"><span>Recent searches</span><button type="button" class="palette__clear" data-palette-clear>Clear</button></li>`,
      );
      for (const term of recents) {
        const selected = optionIndex === 0;
        parts.push(`<li
          class="palette__recent palette__option${selected ? ' is-active' : ''}"
          id="${nextId()}"
          role="option"
          aria-selected="${selected ? 'true' : 'false'}"
          data-palette-recent="${escapeHtml(term)}"
        >
          <button type="button" tabindex="-1">
            <span class="palette__action-icon" aria-hidden="true">↺</span>
            <span class="palette__r-main">
              <span class="palette__r-title">${escapeHtml(term)}</span>
              <span class="palette__r-meta">Recent search</span>
            </span>
          </button>
        </li>`);
        optionIndex += 1;
      }
    }

    parts.push(`<li class="palette__section" role="presentation"><span>Jump to</span></li>`);

    const actions: Array<{ key: string; href: string; glyph: string; title: string; meta: string }> = [
      {
        key: 'archive',
        href: '/catalog/',
        glyph: '▤',
        title: 'Browse the archive',
        meta: 'All films and series',
      },
      {
        key: 'top-picks',
        href: '/top-picks/',
        glyph: '✦',
        title: 'Top picks',
        meta: 'The highest-rated shelves',
      },
    ];
    if (items.length > 0) {
      const pick = items[Math.floor(Math.random() * items.length)];
      actions.push({
        key: 'random',
        href: pick.href,
        glyph: '↯',
        title: `Surprise me — ${pick.title}`,
        meta: `Random pick · ${pick.year}`,
      });
    }

    for (const action of actions) {
      const selected = optionIndex === 0;
      parts.push(`<li
        class="palette__action palette__option${selected ? ' is-active' : ''}"
        id="${nextId()}"
        role="option"
        aria-selected="${selected ? 'true' : 'false'}"
        data-palette-action="${action.key}"
      >
        <a href="${escapeHtml(action.href)}" tabindex="-1">
          <span class="palette__action-icon" aria-hidden="true">${action.glyph}</span>
          <span class="palette__r-main">
            <span class="palette__r-title">${escapeHtml(action.title)}</span>
            <span class="palette__r-meta">${escapeHtml(action.meta)}</span>
          </span>
          <span class="palette__r-arrow" aria-hidden="true">→</span>
        </a>
      </li>`);
      optionIndex += 1;
    }

    const top = items
      .slice()
      .sort(
        (a, b) =>
          (b.onlineRating ?? 0) - (a.onlineRating ?? 0) ||
          a.title.localeCompare(b.title, 'en', { sensitivity: 'base' }),
      );

    if (top.length > 0) {
      parts.push(
        `<li class="palette__section" role="presentation"><span>All titles</span><span class="palette__count">${top.length}</span></li>`,
      );
      for (const item of top) {
        parts.push(titleResultMarkup(item, optionIndex));
        optionIndex += 1;
      }
    }

    results.innerHTML = parts.join('');
    syncActiveDescendant();
    results.scrollTop = 0;
    return;
  }

  const matches = items
    .filter((item) => {
      const haystack = [
        item.title,
        item.year,
        item.type,
        ...item.genres,
        ...item.directors,
        ...item.actors,
        item.plot,
      ]
        .join(' ')
        .toLowerCase();
      return tokens.every((token) => haystack.includes(token));
    })
    .map((item) => ({ item, score: scoreItem(item, tokens, raw) }))
    .sort(
      (a, b) =>
        b.score - a.score ||
        (b.item.onlineRating ?? 0) - (a.item.onlineRating ?? 0) ||
        a.item.title.localeCompare(b.item.title, 'en', { sensitivity: 'base' }),
    );

  if (!matches.length) {
    results.innerHTML = `<li class="palette__empty" role="presentation">Nothing in the vault matches “${escapeHtml(
      query.trim(),
    )}”.<span>Try a title, a genre, or a director</span></li>`;
    input?.removeAttribute('aria-activedescendant');
    return;
  }

  results.innerHTML = matches.map(({ item }, index) => titleResultMarkup(item, index)).join('');
  syncActiveDescendant();
  results.scrollTop = 0;
}

function moveActive(delta: number): void {
  const results = document.getElementById('palette-results');
  const input = document.getElementById('palette-input') as HTMLInputElement | null;
  if (!results) return;
  const options = Array.from(results.querySelectorAll<HTMLElement>('.palette__option'));
  if (!options.length) return;
  const currentIndex = options.findIndex((option) => option.classList.contains('is-active'));
  const nextIndex = (currentIndex + delta + options.length) % options.length;
  options.forEach((option, index) => {
    const active = index === nextIndex;
    option.classList.toggle('is-active', active);
    option.setAttribute('aria-selected', active ? 'true' : 'false');
    if (active) {
      if (option.id) input?.setAttribute('aria-activedescendant', option.id);
      option.scrollIntoView({ block: 'nearest' });
    }
  });
}

export function openPalette(): void {
  const palette = document.getElementById('palette');
  const input = document.getElementById('palette-input') as HTMLInputElement | null;
  if (!palette || !input || open) return;

  closeMenu();
  open = true;
  lastFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;

  palette.hidden = false;
  document.body.classList.add('is-locked', 'palette-open');
  input.setAttribute('aria-expanded', 'true');
  input.value = '';
  renderPaletteResults('');
  input.focus({ preventScroll: true });
}

export function closePalette(): void {
  if (!open) return;
  const palette = document.getElementById('palette');
  const input = document.getElementById('palette-input') as HTMLInputElement | null;
  open = false;
  if (palette) palette.hidden = true;
  document.body.classList.remove('palette-open');
  if (!document.getElementById('mobile-menu')?.classList.contains('is-open')) {
    document.body.classList.remove('is-locked');
  }
  input?.setAttribute('aria-expanded', 'false');

  if (lastFocused && lastFocused.isConnected) {
    try {
      lastFocused.focus({ preventScroll: true });
    } catch {
      /* noop */
    }
  }
  lastFocused = null;
}

export function initPalette(): void {
  if (bound) return;
  bound = true;

  const palette = document.getElementById('palette');
  const input = document.getElementById('palette-input') as HTMLInputElement | null;
  const results = document.getElementById('palette-results');
  if (!palette || !input || !results) return;

  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-expanded', 'false');

  document.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const trigger = target?.closest<HTMLElement>('[data-search-open]');
    if (trigger) {
      event.preventDefault();
      if (open) closePalette();
      else openPalette();
    }
  });

  input.addEventListener('input', () => renderPaletteResults(input.value));

  results.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;

    const clear = target.closest<HTMLElement>('[data-palette-clear]');
    if (clear) {
      event.preventDefault();
      clearRecents();
      renderPaletteResults(input.value);
      input.focus({ preventScroll: true });
      return;
    }

    const recent = target.closest<HTMLElement>('[data-palette-recent]');
    if (recent) {
      event.preventDefault();
      const term = recent.dataset.paletteRecent ?? '';
      input.value = term;
      renderPaletteResults(term);
      input.focus({ preventScroll: true });
      return;
    }

    const link = target.closest('a');
    if (link) {
      if (input.value.trim()) rememberSearch(input.value);
      closePalette();
    }
  });

  palette.querySelectorAll<HTMLElement>('[data-palette-close]').forEach((el) => {
    el.addEventListener('click', (event) => {
      event.preventDefault();
      closePalette();
    });
  });

  document.addEventListener('keydown', (event) => {
    const target = event.target as HTMLElement | null;
    const editable =
      !!target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable);

    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      if (open) closePalette();
      else openPalette();
      return;
    }

    if (open) {
      if (event.key === 'Escape') {
        event.preventDefault();
        closePalette();
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        moveActive(1);
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        moveActive(-1);
      } else if (event.key === 'Enter') {
        const active = results.querySelector<HTMLElement>('.palette__option.is-active');
        if (!active) return;
        const recent = active.dataset.paletteRecent;
        if (recent !== undefined) {
          event.preventDefault();
          input.value = recent;
          renderPaletteResults(recent);
          input.focus({ preventScroll: true });
          return;
        }
        const link = active.querySelector<HTMLAnchorElement>('a[href]');
        if (link) {
          event.preventDefault();
          if (input.value.trim() && active.classList.contains('palette__result')) {
            rememberSearch(input.value);
          }
          link.click();
        }
      } else if (event.key === 'Tab') {
        const focusables = Array.from(
          palette.querySelectorAll<HTMLElement>('button, a[href], input'),
        ).filter((el) => el.offsetParent !== null);
        if (focusables.length) {
          const first = focusables[0];
          const last = focusables[focusables.length - 1];
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
          }
        }
      }
      return;
    }

    // `/` focuses the catalog search when it exists, otherwise opens the palette
    if (event.key === '/' && !editable && !event.metaKey && !event.ctrlKey && !event.altKey) {
      const catalogSearch = document.querySelector<HTMLInputElement>('#catalog-search');
      if (catalogSearch) {
        event.preventDefault();
        catalogSearch.focus();
        catalogSearch.select();
        return;
      }
      event.preventDefault();
      openPalette();
    }
  });
}
