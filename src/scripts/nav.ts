import { gsap } from 'gsap';

let menuOpen = false;
let bound = false;
let pillSnap: (() => void) | null = null;

const motionOff = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function isMenuOpen(): boolean {
  return menuOpen;
}

function setBodyLock(lock: boolean): void {
  document.body.classList.toggle('is-locked', lock);
}

function clearMenuMotion(): void {
  const items = Array.from(
    document.querySelectorAll<HTMLElement>('.mobile-menu__links a, .mobile-menu__foot > *'),
  );
  if (!items.length) return;
  gsap.killTweensOf(items);
  gsap.set(items, { clearProps: 'transform,opacity' });
}

function animateMenuIn(): void {
  if (motionOff()) return;
  const links = document.querySelectorAll('.mobile-menu__links a');
  const foot = document.querySelectorAll('.mobile-menu__foot > *');
  gsap.fromTo(
    links,
    { y: 22, opacity: 0 },
    {
      y: 0,
      opacity: 1,
      duration: 0.5,
      stagger: 0.055,
      ease: 'power3.out',
      delay: 0.03,
      overwrite: true,
      clearProps: 'transform,opacity',
    },
  );
  gsap.fromTo(
    foot,
    { y: 14, opacity: 0 },
    {
      y: 0,
      opacity: 1,
      duration: 0.45,
      stagger: 0.04,
      ease: 'power3.out',
      delay: 0.1,
      overwrite: true,
      clearProps: 'transform,opacity',
    },
  );
}

export function closeMenu(): void {
  if (!menuOpen) return;
  menuOpen = false;
  const menu = document.getElementById('mobile-menu');
  const burger = document.querySelector<HTMLElement>('[data-menu-toggle]');
  menu?.classList.remove('is-open');
  menu?.setAttribute('aria-hidden', 'true');
  burger?.setAttribute('aria-expanded', 'false');
  burger?.setAttribute('aria-label', 'Open menu');
  setBodyLock(false);
  clearMenuMotion();
}

function openMenu(): void {
  if (menuOpen) return;
  const menu = document.getElementById('mobile-menu');
  const burger = document.querySelector<HTMLElement>('[data-menu-toggle]');
  if (!menu || !burger) return;
  menuOpen = true;
  menu.classList.add('is-open');
  menu.setAttribute('aria-hidden', 'false');
  burger.setAttribute('aria-expanded', 'true');
  burger.setAttribute('aria-label', 'Close menu');
  setBodyLock(true);
  animateMenuIn();
}

export function updateActiveNav(): void {
  const raw = location.pathname.replace(/\/+$/, '') || '/';
  const activeKey = raw === '/' ? '/' : raw.startsWith('/title') ? '/catalog' : raw;
  document.querySelectorAll<HTMLElement>('[data-nav]').forEach((link) => {
    const isActive = link.dataset.nav === activeKey;
    link.classList.toggle('is-active', isActive);
    if (isActive) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  pillSnap?.();
}

/* ── sliding highlight inside the link cluster ──────────────────────────── */

function initLinkPill(links: HTMLElement, pill: HTMLElement): void {
  const anchors = Array.from(links.querySelectorAll<HTMLAnchorElement>('a'));
  if (!anchors.length) return;

  let active = anchors.find((a) => a.classList.contains('is-active')) ?? null;

  const measure = (link: HTMLAnchorElement) => {
    const lr = links.getBoundingClientRect();
    const ar = link.getBoundingClientRect();
    return { x: ar.left - lr.left, width: ar.width };
  };

  const follow = (link: HTMLAnchorElement, animate: boolean) => {
    const { x, width } = measure(link);
    if (animate && !motionOff()) {
      gsap.to(pill, { x, width, opacity: 1, duration: 0.5, ease: 'elastic.out(1, 0.72)', overwrite: 'auto' });
    } else {
      gsap.set(pill, { x, width, opacity: 1 });
    }
  };

  const snap = () => {
    active = anchors.find((a) => a.classList.contains('is-active')) ?? null;
    if (active) follow(active, false);
    else gsap.set(pill, { opacity: 0 });
  };

  anchors.forEach((link) => {
    link.addEventListener('pointerenter', () => follow(link, true));
    link.addEventListener('pointerleave', () => {
      if (active) follow(active, true);
      else gsap.to(pill, { opacity: 0, duration: 0.2, overwrite: 'auto' });
    });
    link.addEventListener('focus', () => follow(link, true));
    link.addEventListener('blur', () => {
      if (active) follow(active, true);
    });
  });

  snap();
  pillSnap = snap;

  document.fonts?.ready.then(snap).catch(() => {});
  window.addEventListener('resize', snap, { passive: true });
}

/* ── living-island motion (all of it skippable for reduced motion) ──────── */

function initLivingNav(nav: HTMLElement): void {
  const links = nav.querySelector<HTMLElement>('[data-nav-links]');
  const pill = nav.querySelector<HTMLElement>('[data-nav-pill]');
  if (links && pill) initLinkPill(links, pill);

  if (motionOff()) return;

  // Slow breathing of the island, anchored to the top edge.
  gsap.set(nav, { transformOrigin: '50% 0%' });
  gsap.to(nav, {
    scaleY: 1.024,
    duration: 2.9,
    ease: 'sine.inOut',
    repeat: -1,
    yoyo: true,
  });

  const mark = nav.querySelector<HTMLElement>('.brand__mark');
  if (mark) {
    gsap.set(mark, { transformOrigin: '50% 50%' });
    gsap.fromTo(
      mark,
      { rotation: -2.5 },
      { rotation: 2.5, duration: 3.8, ease: 'sine.inOut', repeat: -1, yoyo: true },
    );
    const brand = mark.closest('.brand');
    brand?.addEventListener('pointerenter', () => {
      gsap.to(mark, { scale: 1.12, duration: 0.4, ease: 'back.out(3.2)' });
    });
    brand?.addEventListener('pointerleave', () => {
      gsap.to(mark, { scale: 1, duration: 0.55, ease: 'elastic.out(1, 0.5)' });
    });
  }

  const search = nav.querySelector<HTMLElement>('.nav__search');
  if (search) {
    search.addEventListener('pointerenter', () => {
      gsap.to(search, { scale: 1.04, duration: 0.35, ease: 'back.out(3)', overwrite: 'auto' });
    });
    search.addEventListener('pointerleave', () => {
      gsap.to(search, { scale: 1, duration: 0.45, ease: 'elastic.out(1, 0.55)', overwrite: 'auto' });
    });
    search.addEventListener('pointerdown', () => {
      gsap.to(search, { scale: 0.96, duration: 0.12, ease: 'power2.out', overwrite: 'auto' });
    });
    search.addEventListener('pointerup', () => {
      gsap.to(search, { scale: 1.04, duration: 0.3, ease: 'back.out(3)', overwrite: 'auto' });
    });
  }

  const themeBtn = nav.querySelector<HTMLElement>('.nav__theme');
  if (themeBtn) {
    themeBtn.addEventListener('pointerenter', () => {
      gsap.to(themeBtn, { scale: 1.08, duration: 0.3, ease: 'back.out(3)', overwrite: 'auto' });
    });
    themeBtn.addEventListener('pointerleave', () => {
      gsap.to(themeBtn, { scale: 1, duration: 0.4, ease: 'elastic.out(1, 0.55)', overwrite: 'auto' });
    });
  }
}

export function initNav(): void {
  const nav = document.getElementById('nav');

  if (bound) {
    updateActiveNav();
    return;
  }
  bound = true;
  updateActiveNav();

  const syncScroll = () => nav?.classList.toggle('is-scrolled', window.scrollY > 8);
  syncScroll();
  window.addEventListener('scroll', syncScroll, { passive: true });

  const burger = document.querySelector<HTMLElement>('[data-menu-toggle]');
  burger?.addEventListener('click', () => {
    if (menuOpen) closeMenu();
    else openMenu();
    if (!menuOpen && burger && !motionOff()) {
      gsap.fromTo(
        burger,
        { scale: 0.86 },
        { scale: 1, duration: 0.45, ease: 'back.out(2.6)', clearProps: 'transform' },
      );
    }
  });

  document.querySelectorAll<HTMLElement>('[data-menu-link]').forEach((link) => {
    link.addEventListener('click', () => closeMenu());
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && menuOpen) {
      event.preventDefault();
      closeMenu();
    }
  });

  window.addEventListener(
    'resize',
    () => {
      if (menuOpen && window.innerWidth > 880) closeMenu();
    },
    { passive: true },
  );

  if (nav) initLivingNav(nav);
}
