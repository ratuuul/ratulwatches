import { gsap } from 'gsap';

type Theme = 'dark' | 'light';

const STORAGE_KEY = 'reel-theme';
const META_COLOR: Record<Theme, string> = { dark: '#08090c', light: '#eef1f6' };
let bound = false;

function getStoredTheme(): Theme | null {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return value === 'light' || value === 'dark' ? value : null;
  } catch {
    return null;
  }
}

function currentTheme(): Theme {
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
}

function syncThemeUi(theme: Theme): void {
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.style.colorScheme = theme;
  document.querySelector('meta#theme-color')?.setAttribute('content', META_COLOR[theme]);
  const label = theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';
  document.querySelectorAll<HTMLElement>('[data-theme-toggle]').forEach((btn) => {
    btn.setAttribute('aria-label', label);
    btn.setAttribute('title', label);
  });
}

function reduceMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function commitTheme(theme: Theme, persist: boolean): void {
  if (persist) {
    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      /* private mode / storage disabled — theme still applies for this page */
    }
  }
  const update = () => syncThemeUi(theme);
  const doc = document as Document & {
    startViewTransition?: (cb: () => void) => unknown;
  };
  if (doc.startViewTransition && !reduceMotion()) {
    doc.startViewTransition(update);
  } else {
    update();
  }
}

export function initTheme(): void {
  syncThemeUi(currentTheme());
  if (bound) return;
  bound = true;

  document.querySelectorAll<HTMLElement>('[data-theme-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next: Theme = currentTheme() === 'dark' ? 'light' : 'dark';
      commitTheme(next, true);
      if (!reduceMotion()) {
        gsap.fromTo(
          btn,
          { scale: 0.84, rotate: -14 },
          { scale: 1, rotate: 0, duration: 0.5, ease: 'back.out(2.4)', clearProps: 'transform' },
        );
      }
    });
  });

  // Until the visitor picks a side explicitly, follow the OS setting live.
  const mq = window.matchMedia('(prefers-color-scheme: light)');
  mq.addEventListener?.('change', (event) => {
    if (getStoredTheme()) return;
    commitTheme(event.matches ? 'light' : 'dark', false);
  });

  window.addEventListener('storage', (event) => {
    if (event.key !== STORAGE_KEY) return;
    const theme: Theme =
      event.newValue === 'light' ? 'light' : event.newValue === 'dark' ? 'dark' : mq.matches ? 'light' : 'dark';
    commitTheme(theme, false);
  });
}
