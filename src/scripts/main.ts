import { initTheme } from './theme';
import { initNav } from './nav';
import { initPalette } from './palette';
import { initCatalog } from './catalog';
import { initNotes } from './notes';
import { initHeroDeck } from './hero-deck';

/**
 * All client behaviour for the site: light/dark theme, the living navigation
 * island, quick-search palette, catalog filters, long-note previews and the
 * home hero deck's WebGL light pass.
 * Pages are static, so this runs once per page load.
 */
initTheme();
initNav();
initPalette();
initCatalog();
initNotes();
initHeroDeck();
