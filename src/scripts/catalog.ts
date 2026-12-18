import { formatRating, pad } from '../lib/format';

type SortKey = 'recent' | 'rating' | 'personal' | 'title' | 'newest' | 'oldest';
type ViewMode = 'wall' | 'index';

const VIEW_KEY = 'reel-catalog-view';

interface State {
  q: string;
  type: 'all' | 'movie' | 'series';
  genre: string;
  watched: 'all' | 'watched' | 'unwatched';
  decade: string;
  rating: number;
  sort: SortKey;
}

const SORTS: SortKey[] = ['recent', 'rating', 'personal', 'title', 'newest', 'oldest'];
const DEFAULT_STATE: State = {
  q: '',
  type: 'all',
  genre: 'all',
  watched: 'all',
  decade: 'all',
  rating: 0,
  sort: 'recent',
};

const SORT_FNS: Record<SortKey, (a: HTMLElement, b: HTMLElement) => number> = {
  recent: (a, b) => Number(b.dataset.added ?? 0) - Number(a.dataset.added ?? 0),
  rating: (a, b) => Number(b.dataset.rating ?? 0) - Number(a.dataset.rating ?? 0),
  personal: (a, b) =>
    Number(b.dataset.personal ?? 0) - Number(a.dataset.personal ?? 0) ||
    Number(b.dataset.rating ?? 0) - Number(a.dataset.rating ?? 0),
  title: (a, b) =>
    (a.dataset.title ?? '').localeCompare(b.dataset.title ?? '', 'en', { sensitivity: 'base' }),
  newest: (a, b) => Number(b.dataset.year ?? 0) - Number(a.dataset.year ?? 0),
  oldest: (a, b) => {
    const ya = Number(a.dataset.year ?? 0) || 9999;
    const yb = Number(b.dataset.year ?? 0) || 9999;
    return ya - yb;
  },
};

export function initCatalog(): void {
  const filters = document.getElementById('filters');
  const grid = document.getElementById('catalog-grid');
  const searchInput = document.getElementById('catalog-search') as HTMLInputElement | null;
  if (!filters || !grid) return;

  const cards = Array.from(grid.querySelectorAll<HTMLElement>('[data-card]'));
  const order = new Map<HTMLElement, number>(cards.map((card, index) => [card, index]));
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const genreChips = Array.from(filters.querySelectorAll<HTMLElement>('[data-filter="genre"]'));
  const typeButtons = Array.from(filters.querySelectorAll<HTMLElement>('[data-filter="type"]'));
  const watchedButtons = Array.from(filters.querySelectorAll<HTMLElement>('[data-filter="watched"]'));
  const decadeSelect = document.getElementById('catalog-decade') as HTMLSelectElement | null;
  const ratingInput = document.getElementById('catalog-rating') as HTMLInputElement | null;
  const ratingOut = document.getElementById('catalog-rating-out');
  const sortSelect = document.getElementById('catalog-sort') as HTMLSelectElement | null;
  const resetButton = document.getElementById('catalog-reset');
  const emptyResetButton = document.getElementById('empty-reset');
  const countEl = document.getElementById('catalog-count');
  const summaryEl = document.getElementById('catalog-summary');
  const emptyEl = document.getElementById('catalog-empty');
  const viewButtons = Array.from(document.querySelectorAll<HTMLElement>('.view-switch__btn[data-catalog-view]'));

  /* ── view mode (poster wall or editorial index, remembered locally) ── */

  let view: ViewMode = 'wall';
  try {
    if (document.documentElement.dataset.catalogView === 'index' || localStorage.getItem(VIEW_KEY) === 'index') {
      view = 'index';
    }
  } catch {
    view = document.documentElement.dataset.catalogView === 'index' ? 'index' : 'wall';
  }

  const applyView = (
    next: ViewMode,
    { persist = true, animate = true }: { persist?: boolean; animate?: boolean } = {},
  ) => {
    const changed = view !== next;
    view = next;
    if (next === 'index') document.documentElement.dataset.catalogView = 'index';
    else delete document.documentElement.dataset.catalogView;
    viewButtons.forEach((button) => setPressed(button, button.dataset.catalogView === next));
    if (persist) {
      try {
        localStorage.setItem(VIEW_KEY, next);
      } catch {
        /* storage disabled — the toggle still works for this page */
      }
    }
    if (changed && animate && !reduced) {
      grid.getAnimations().forEach((animation) => animation.cancel());
      grid.animate(
        [
          { opacity: 0.55, transform: 'translateY(5px)' },
          { opacity: 1, transform: 'none' },
        ],
        { duration: 240, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
      );
    }
  };

  viewButtons.forEach((button) => {
    button.addEventListener('click', () => {
      applyView(button.dataset.catalogView === 'index' ? 'index' : 'wall');
    });
  });

  /* ── state ← URL ─────────────────────────────────────────────────────── */

  const params = new URLSearchParams(location.search);
  const state: State = { ...DEFAULT_STATE };

  const rawType = (params.get('type') ?? '').toLowerCase();
  if (rawType === 'movie' || rawType === 'series') state.type = rawType;

  const rawWatched = (params.get('watched') ?? '').toLowerCase();
  if (rawWatched === 'watched' || rawWatched === 'unwatched') state.watched = rawWatched;

  const rawGenre = params.get('genre');
  if (rawGenre) {
    const chip = genreChips.find(
      (candidate) => (candidate.dataset.value ?? '').toLowerCase() === rawGenre.toLowerCase(),
    );
    if (chip) state.genre = chip.dataset.value ?? 'all';
  }

  const rawDecade = params.get('decade');
  if (rawDecade && decadeSelect) {
    if (Array.from(decadeSelect.options).some((option) => option.value === rawDecade)) {
      state.decade = rawDecade;
    }
  }

  const rawRating = Number(params.get('rating'));
  if (Number.isFinite(rawRating) && rawRating > 0) {
    state.rating = Math.min(9.5, Math.max(0, Math.round(rawRating * 2) / 2));
  }

  const rawSort = (params.get('sort') ?? '') as SortKey;
  if (SORTS.includes(rawSort)) state.sort = rawSort;

  state.q = params.get('q') ?? '';

  /* ── UI sync ─────────────────────────────────────────────────────────── */

  const setPressed = (button: HTMLElement, active: boolean) => {
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', String(active));
  };

  const updateRatingUI = () => {
    if (ratingInput) {
      ratingInput.value = String(state.rating);
      ratingInput.style.setProperty('--fill', `${((state.rating / 9.5) * 100).toFixed(1)}%`);
      ratingInput.setAttribute(
        'aria-valuetext',
        state.rating > 0 ? `${formatRating(state.rating)} or higher` : 'Any rating',
      );
    }
    if (ratingOut) {
      ratingOut.textContent = state.rating > 0 ? `≥ ${formatRating(state.rating)}` : 'Any';
    }
  };

  const syncUI = () => {
    if (searchInput && searchInput.value !== state.q) searchInput.value = state.q;
    genreChips.forEach((chip) => setPressed(chip, (chip.dataset.value ?? 'all') === state.genre));
    typeButtons.forEach((button) => setPressed(button, button.dataset.value === state.type));
    watchedButtons.forEach((button) => setPressed(button, (button.dataset.value ?? 'all') === state.watched));
    if (decadeSelect) {
      const hasOption = Array.from(decadeSelect.options).some((option) => option.value === state.decade);
      decadeSelect.value = hasOption ? state.decade : 'all';
      if (!hasOption) state.decade = 'all';
    }
    if (sortSelect) sortSelect.value = state.sort;
    updateRatingUI();
  };

  const writeUrl = () => {
    const next = new URLSearchParams();
    if (state.q.trim()) next.set('q', state.q.trim());
    if (state.type !== 'all') next.set('type', state.type);
    if (state.genre !== 'all') next.set('genre', state.genre);
    if (state.watched !== 'all') next.set('watched', state.watched);
    if (state.decade !== 'all') next.set('decade', state.decade);
    if (state.rating > 0) next.set('rating', String(state.rating));
    if (state.sort !== 'recent') next.set('sort', state.sort);
    const qs = next.toString();
    history.replaceState(history.state, '', `${location.pathname}${qs ? `?${qs}` : ''}${location.hash}`);
  };

  /* ── apply filters + sort ────────────────────────────────────────────── */

  const matches = (card: HTMLElement, tokens: string[]): boolean => {
    if (state.type !== 'all' && card.dataset.type !== state.type) return false;
    if (state.genre !== 'all') {
      const genres = (card.dataset.genres ?? '').split('|');
      if (!genres.includes(state.genre.toLowerCase())) return false;
    }
    if (state.watched !== 'all') {
      const watched = card.dataset.watched === 'true';
      if (state.watched === 'watched' && !watched) return false;
      if (state.watched === 'unwatched' && watched) return false;
    }
    if (state.decade !== 'all') {
      const year = Number(card.dataset.year ?? 0);
      if (Math.floor(year / 10) * 10 !== Number(state.decade)) return false;
    }
    if (state.rating > 0 && Number(card.dataset.rating ?? 0) < state.rating) return false;
    if (tokens.length && !tokens.every((token) => (card.dataset.search ?? '').includes(token))) {
      return false;
    }
    return true;
  };

  const updateSummary = (visibleCount: number) => {
    if (countEl) countEl.textContent = pad(visibleCount);
    if (summaryEl) {
      const parts: string[] = [];
      if (state.type !== 'all') parts.push(state.type === 'movie' ? 'Films' : 'Series');
      if (state.genre !== 'all') parts.push(state.genre);
      if (state.watched !== 'all') parts.push(state.watched === 'watched' ? 'Seen' : 'Unseen');
      if (state.decade !== 'all') parts.push(`${state.decade}s`);
      if (state.rating > 0) parts.push(`IMDb ≥ ${formatRating(state.rating)}`);
      if (state.q.trim()) parts.push(`“${state.q.trim()}”`);
      const sortLabel =
        sortSelect?.selectedOptions[0]?.textContent?.trim().toLowerCase() ?? 'recently added';
      summaryEl.textContent = `${parts.length ? parts.join(' + ') : 'Unfiltered'} · ${sortLabel}`;
    }
    if (emptyEl) emptyEl.hidden = visibleCount > 0;
    grid.hidden = visibleCount === 0;
  };

  const apply = ({ animate = true }: { animate?: boolean } = {}) => {
    const tokens = state.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const visibility = new Map<HTMLElement, boolean>();
    cards.forEach((card) => visibility.set(card, matches(card, tokens)));

    const sorter = SORT_FNS[state.sort] ?? SORT_FNS.recent;
    const sorted = cards.slice().sort((a, b) => {
      const delta = sorter(a, b);
      return delta !== 0 ? delta : (order.get(a) ?? 0) - (order.get(b) ?? 0);
    });
    const fragment = document.createDocumentFragment();
    sorted.forEach((card) => fragment.appendChild(card));
    grid.appendChild(fragment);

    cards.forEach((card) => {
      card.hidden = !visibility.get(card);
    });

    const visibleNow = cards.filter((card) => !card.hidden);
    if (animate && !reduced) {
      visibleNow.forEach((card, index) => {
        card.animate(
          [
            { opacity: 0, transform: 'translateY(6px)' },
            { opacity: 1, transform: 'none' },
          ],
          {
            duration: 260,
            delay: Math.min(index * 28, 140),
            easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
            fill: 'backwards',
          },
        );
      });
    }

    updateSummary(visibleNow.length);
    writeUrl();
  };

  /* ── events ──────────────────────────────────────────────────────────── */

  searchInput?.addEventListener('input', () => {
    state.q = searchInput.value;
    apply();
  });

  genreChips.forEach((chip) => {
    chip.addEventListener('click', () => {
      state.genre = chip.dataset.value ?? 'all';
      genreChips.forEach((candidate) => setPressed(candidate, candidate === chip));
      apply();
    });
  });

  typeButtons.forEach((button) => {
    button.addEventListener('click', () => {
      const value = button.dataset.value;
      state.type = value === 'movie' || value === 'series' ? value : 'all';
      typeButtons.forEach((candidate) => setPressed(candidate, candidate === button));
      apply();
    });
  });

  watchedButtons.forEach((button) => {
    button.addEventListener('click', () => {
      const value = button.dataset.value;
      state.watched = value === 'watched' || value === 'unwatched' ? value : 'all';
      watchedButtons.forEach((candidate) => setPressed(candidate, candidate === button));
      apply();
    });
  });

  decadeSelect?.addEventListener('change', () => {
    state.decade = decadeSelect.value;
    apply();
  });

  ratingInput?.addEventListener('input', () => {
    state.rating = Math.min(9.5, Math.max(0, Number(ratingInput.value) || 0));
    updateRatingUI();
    apply();
  });

  sortSelect?.addEventListener('change', () => {
    const value = sortSelect.value as SortKey;
    state.sort = SORTS.includes(value) ? value : 'recent';
    apply();
  });

  const reset = () => {
    Object.assign(state, DEFAULT_STATE);
    syncUI();
    apply();
  };
  resetButton?.addEventListener('click', reset);
  emptyResetButton?.addEventListener('click', reset);

  /* ── go ──────────────────────────────────────────────────────────────── */

  syncUI();
  applyView(view, { persist: false, animate: false });
  apply({ animate: false });
}
