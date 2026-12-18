#!/usr/bin/env node
/**
 * Local smoke test + screenshot pass against `npm run preview`.
 *
 *   node scripts/test-site.mjs [--base http://localhost:4321] [--no-shots]
 *
 * Drives the system Chromium with puppeteer-core, walks every page on desktop
 * and mobile, exercises the quiet interactive bits (quick search palette,
 * catalog filters + URL state, mobile menu, native navigation) and fails on
 * console errors, page errors, failed requests, broken posters or horizontal
 * overflow. Also verifies portrait posters are never cropped.
 */
import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const args = process.argv.slice(2);
const argValue = (flag, fallback) => {
  const i = args.indexOf(flag);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const BASE = argValue('--base', process.env.BASE_URL || 'http://localhost:4321').replace(/\/$/, '');
const SHOTS = !args.includes('--no-shots');
const SHOT_DIR = path.resolve('.screenshots');
const CHROME = process.env.CHROME_PATH || '/usr/bin/chromium';

const PAGES = [
  { name: 'home', path: '/' },
  { name: 'catalog', path: '/catalog/' },
  { name: 'top-picks', path: '/top-picks/' },
  { name: 'title-sunshine', path: '/title/tt0338013/' },
  { name: 'title-sopranos', path: '/title/tt0141842/' },
  { name: 'title-saul', path: '/title/tt3032476/' },
  { name: 'title-hershey', path: '/title/1461490/' },
  { name: '404', path: '/this-reel-does-not-exist/' },
];

const results = [];
const ok = (name, detail = '') => {
  results.push({ pass: true, name, detail });
  console.log(`  ✓ ${name}${detail ? ` — ${detail}` : ''}`);
};
const fail = (name, detail = '') => {
  results.push({ pass: false, name, detail });
  console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`);
};
const check = (cond, name, detail = '') => (cond ? ok(name, detail) : fail(name, detail));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function collectPageIssues(page, label) {
  const issues = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') issues.push(`[console:${label}] ${msg.text()}`);
  });
  page.on('pageerror', (err) => issues.push(`[pageerror:${label}] ${err.message}`));
  page.on('requestfailed', (req) => {
    const failure = req.failure()?.errorText ?? '';
    if (failure.includes('ERR_ABORTED')) return;
    issues.push(`[requestfailed:${label}] ${req.url()} ${failure}`);
  });
  page.on('response', (res) => {
    if (res.status() >= 400 && !res.url().includes('this-reel-does-not-exist')) {
      issues.push(`[http ${res.status()}:${label}] ${res.url()}`);
    }
  });
  return issues;
}

async function pageSnapshot(page) {
  return page.evaluate(() => {
    const root = document.documentElement;
    const overflow = root.scrollWidth - window.innerWidth;
    const imgs = Array.from(document.querySelectorAll('main img, nav img, #palette img'));
    // Pending lazy images below the fold have complete=false until scrolled near;
    // only a finished load with no intrinsic width counts as broken.
    const brokenPosters = imgs
      .filter((img) => img.getAttribute('src') && img.complete && img.naturalWidth === 0)
      .map((img) => img.getAttribute('src') || '');

    const tiles = Array.from(document.querySelectorAll('.tile')).map((tile) => {
      const poster = tile.querySelector('.tile__poster');
      const tr = tile.getBoundingClientRect();
      const pr = poster?.getBoundingClientRect();
      // Layout size (not the transformed bounding box) so fanned hero cards
      // are still judged by their true portrait ratio.
      const layoutW = tile.offsetWidth;
      const layoutH = tile.offsetHeight;
      return {
        tileW: layoutW,
        tileH: layoutH,
        ratio: layoutH > 0 ? layoutW / layoutH : 0,
        fit: poster ? getComputedStyle(poster).objectFit : null,
        posterW: pr?.width ?? 0,
        posterH: pr?.height ?? 0,
        within: pr ? pr.left >= tr.left - 1 && pr.right <= tr.right + 1 && pr.top >= tr.top - 1 && pr.bottom <= tr.bottom + 1 : false,
        naturalRatio: poster && poster.naturalHeight ? poster.naturalWidth / poster.naturalHeight : 0,
        naturalW: poster?.naturalWidth ?? 0,
        upscaled: !!poster && poster.naturalWidth > 0 && pr ? pr.width > poster.naturalWidth + 1 : false,
      };
    });

    return {
      title: document.title,
      page: document.body.dataset.page,
      overflow,
      brokenPosters,
      tiles,
      h1: document.querySelector('h1')?.innerText.trim() ?? '',
      h1Opacity: (() => {
        const h1 = document.querySelector('h1');
        return h1 ? Number(getComputedStyle(h1).opacity) : 1;
      })(),
      hiddenRise: Array.from(document.querySelectorAll('.rise')).filter(
        (el) => Number(getComputedStyle(el).opacity) < 0.99,
      ).length,
      watchLink: !!document.querySelector('a[href*="/watch"]'),
      bodyText: document.body.innerText.slice(0, 300),
    };
  });
}

async function main() {
  if (SHOTS) {
    await rm(SHOT_DIR, { recursive: true, force: true });
    await mkdir(SHOT_DIR, { recursive: true });
  }

  /* ── 0. the removed picker stays removed ──────────────────────────────── */
  console.log('\nRemoved pages');
  const watchRes = await fetch(`${BASE}/watch/`);
  check(watchRes.status === 404, '/watch is gone (404)', `${watchRes.status}`);

  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--hide-scrollbars',
      '--force-color-profile=srgb',
    ],
  });

  try {
    const desktop = await browser.newPage();
    // Full HD desktop: verify the whole site renders cleanly at 1920×1080.
    await desktop.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 1 });
    await desktop.setExtraHTTPHeaders({ 'Accept-Language': 'en-US,en' });
    await desktop.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
    let issues = await collectPageIssues(desktop, 'desktop');

    /* ── 1. every page, desktop ─────────────────────────────────────────── */

    console.log('\nDesktop pages');
    for (const entry of PAGES) {
      issues.length = 0;
      await desktop.goto(`${BASE}${entry.path}`, { waitUntil: 'networkidle0', timeout: 45000 });
      await sleep(1000);
      const info = await pageSnapshot(desktop);

      check(info.title.includes("What's Ratul watching?"), `page title carries site name: ${entry.name}`, info.title);
      const expectedPage = entry.name === 'home' ? 'home'
        : entry.name === 'catalog' ? 'catalog'
        : entry.name === 'top-picks' ? 'top-picks'
        : entry.name === '404' ? '404'
        : 'detail';
      check(info.page === expectedPage, `body page hook: ${entry.name}`, String(info.page));
      check(info.overflow <= 1, `no horizontal overflow: ${entry.name}`, `${info.overflow}px`);
      check(info.brokenPosters.length === 0, `posters load: ${entry.name}`, info.brokenPosters.join(', '));
      check(info.watchLink === false, `no watch links: ${entry.name}`);
      check(info.h1Opacity >= 0.99, `h1 visible: ${entry.name}`, `opacity ${info.h1Opacity}`);
      check(info.hiddenRise === 0, `reveal animations settle: ${entry.name}`, `${info.hiddenRise} hidden`);
      if (entry.name !== '404') {
        check(info.tiles.length > 0, `tiles present: ${entry.name}`, `${info.tiles.length}`);
      }
      check(
        info.tiles.length === 0 ||
          info.tiles.every((t) => t.fit === 'contain' && Math.abs(t.ratio - 380 / 562) < 0.03 && t.within),
        `posters uncropped portrait: ${entry.name}`,
        info.tiles.map((t) => `${t.fit}:${t.ratio.toFixed(3)}`).slice(0, 3).join(' '),
      );
      check(
        info.tiles.every((t) => !t.upscaled),
        `posters crisp at FHD (never upscaled): ${entry.name}`,
        info.tiles.filter((t) => t.upscaled).map((t) => `${Math.round(t.posterW)}>${t.naturalW}`).join(' ') || 'native or downscaled',
      );

      const realIssues = entry.name === '404'
        ? issues.filter((line) => !/status of 404/.test(line))
        : issues;
      check(realIssues.length === 0, `console clean: ${entry.name}`, realIssues.join(' | '));

      if (SHOTS) {
        await desktop.screenshot({
          path: path.join(SHOT_DIR, `desktop-${entry.name}-viewport.png`),
        });
        await desktop.screenshot({
          path: path.join(SHOT_DIR, `desktop-${entry.name}.png`),
          fullPage: true,
        });
      }
    }

    /* ── 1b. missing reel (404) ─────────────────────────────────────────── */

    console.log('\nMissing reel (404)');
    issues.length = 0;
    await desktop.goto(`${BASE}/this-reel-does-not-exist/`, { waitUntil: 'networkidle0' });
    await sleep(750);
    const missingReel = await desktop.evaluate(() => {
      const frame = document.querySelector('.missing-reel__frame');
      const flicker = document.querySelector('.missing-reel__flicker');
      const lamp = document.querySelector('.missing-reel__lamp');
      const fr = frame?.getBoundingClientRect();
      const links = Array.from(document.querySelectorAll('.notfound__actions a')).map((a) => ({
        text: a.textContent.replace(/\s+/g, ' ').trim(),
        href: a.getAttribute('href') ?? '',
      }));
      return {
        title: document.title,
        h1: document.querySelector('h1')?.innerText.replace(/\s+/g, ' ').trim() ?? '',
        eyebrow: document.querySelector('.notfound .eyebrow')?.textContent.replace(/\s+/g, ' ').trim() ?? '',
        frameW: fr ? Math.round(fr.width) : 0,
        frameH: fr ? Math.round(fr.height) : 0,
        frameBg: frame ? getComputedStyle(frame).backgroundImage : '',
        frameFilter: frame ? getComputedStyle(frame).backdropFilter : '',
        tag: document.querySelector('.missing-reel__tag')?.textContent.trim() ?? '',
        empty: document.querySelector('.missing-reel__empty')?.textContent.trim() ?? '',
        bar: document.querySelector('.missing-reel__bar')?.textContent.replace(/\s+/g, ' ').trim() ?? '',
        flickerAnim: flicker ? getComputedStyle(flicker).animationName : '',
        lampAnim: lamp ? getComputedStyle(lamp).animationName : '',
        links,
        shelf: document.querySelectorAll('.notfound__shelf .card__link').length,
        total: JSON.parse(document.getElementById('media-index')?.textContent || '[]').length,
        overflow: document.documentElement.scrollWidth - window.innerWidth,
      };
    });
    check(
      /Missing reel/i.test(missingReel.title) && missingReel.h1 === 'Missing reel.' &&
        /404/.test(missingReel.eyebrow) && /Missing reel/i.test(missingReel.eyebrow),
      '404 is a Missing reel page',
      `${missingReel.title} · ${missingReel.h1}`,
    );
    check(
      missingReel.frameW >= 220 && missingReel.frameH >= 160 &&
        Math.abs(missingReel.frameW / missingReel.frameH - 4 / 3) < 0.08 &&
        missingReel.frameFilter === 'none' && /gradient/.test(missingReel.frameBg) &&
        missingReel.tag === 'Reel 404' && missingReel.empty === 'No picture' && /No signal/.test(missingReel.bar),
      '404 shows an empty matte projector frame with a quiet flicker',
      JSON.stringify({ w: missingReel.frameW, h: missingReel.frameH, filter: missingReel.frameFilter, bg: missingReel.frameBg.slice(0, 40) }),
    );
    check(
      missingReel.flickerAnim === 'reel-flicker' && missingReel.lampAnim === 'reel-lamp',
      '404 flicker and lamp animate (and stay off under reduced motion)',
      `${missingReel.flickerAnim} / ${missingReel.lampAnim}`,
    );
    check(
      missingReel.links.length === 3 &&
        missingReel.links.some((l) => /Browse the archive/.test(l.text) && l.href === '/catalog/') &&
        missingReel.links.some((l) => /Back home/.test(l.text) && l.href === '/') &&
        missingReel.links.some((l) => /Top picks/.test(l.text) && l.href === '/top-picks/') &&
        missingReel.shelf === missingReel.total && missingReel.shelf > 0 && missingReel.overflow <= 1,
      '404 offers a way back and the vault shelf',
      JSON.stringify({ links: missingReel.links.map((l) => l.href), shelf: missingReel.shelf, overflow: missingReel.overflow }),
    );
    if (SHOTS) await desktop.screenshot({ path: path.join(SHOT_DIR, 'missing-reel.png'), fullPage: true });
    check(issues.filter((line) => !/status of 404/.test(line)).length === 0, '404 console clean', issues.filter((line) => !/status of 404/.test(line)).join(' | '));

    /* ── 2. home: hero + palette + native navigation ────────────────────── */

    console.log('\nHome interactions');
    issues.length = 0;
    await desktop.goto(`${BASE}/`, { waitUntil: 'networkidle0' });
    await sleep(900);

    const hero = await desktop.evaluate(() => {
      const title = document.querySelector('.hero__title');
      const index = JSON.parse(document.getElementById('media-index')?.textContent || '[]');
      const ordered = index.slice().sort((a, b) => (b.addedAt ?? 0) - (a.addedAt ?? 0));
      const latest = ordered[0];
      const deck = document.querySelector('[data-hero-deck]');
      const topCard = document.querySelector('[data-hero-top]');
      const topTile = topCard?.querySelector('.tile');
      const backs = Array.from(document.querySelectorAll('[data-hero-back]'));
      const fx = document.querySelector('[data-hero-deck-fx]');
      const sections = Array.from(document.querySelectorAll('.home-section'));
      const recentEl = sections.find((s) => s.querySelector('#recent-title'));
      const picksEl = sections.find((s) => s.querySelector('#picks-title'));
      const recent = recentEl?.querySelectorAll('.grid .card').length ?? 0;
      const picks = picksEl?.querySelectorAll('.grid .card').length ?? 0;
      const rect = title?.getBoundingClientRect();
      const topRect = topTile?.getBoundingClientRect();
      const deckRect = deck?.getBoundingClientRect();
      return {
        titleText: title?.innerText.trim() ?? '',
        lockedUp: !!title && getComputedStyle(title).fontFamily.includes('Bricolage Grotesque'),
        bodyFont: getComputedStyle(document.body).fontFamily,
        bodySize: getComputedStyle(document.body).fontSize,
        top: rect?.top ?? -1,
        withinViewport: !!rect && rect.top >= 0 && rect.bottom <= window.innerHeight,
        featureRatio: topRect ? topRect.width / topRect.height : 0,
        recentCards: recent,
        pickCards: picks,
        scrollY: window.scrollY,
        totalTitles: index.length,
        latest: latest ? { id: latest.id, title: latest.title, href: latest.href } : null,
        nextIds: ordered.slice(1, 4).map((item) => item.id),
        deck: deck
          ? {
              topId: topCard?.getAttribute('data-id') ?? '',
              topHref: topCard?.getAttribute('href') ?? '',
              topLabel: topCard?.getAttribute('aria-label') ?? '',
              backIds: backs.map((b) => b.getAttribute('data-id')),
              backHidden: backs.every((b) => b.getAttribute('aria-hidden') === 'true'),
              backRotated: backs.every((b) => {
                const t = getComputedStyle(b).transform;
                return t !== 'none' && t.startsWith('matrix(');
              }),
              topZ: topCard ? Number(getComputedStyle(topCard).zIndex) : 0,
              backZ: backs.map((b) => Number(getComputedStyle(b).zIndex)),
              bounds: deckRect
                ? { left: Math.round(deckRect.left), right: Math.round(deckRect.right) }
                : { left: 0, right: 0 },
              kicker: document.querySelector('.hero__feature-kicker')?.textContent?.trim() ?? '',
              captionTitle: document.querySelector('.hero__feature-title')?.textContent?.trim() ?? '',
              captionHref: document.querySelector('.hero__feature-title')?.closest('a')?.getAttribute('href') ?? '',
              captionMeta: document.querySelector('.hero__feature-sub')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
              cardFit: topCard?.querySelector('.tile__poster')
                ? getComputedStyle(topCard.querySelector('.tile__poster')).objectFit
                : '',
              live: deck.classList.contains('is-live'),
              fxHidden: fx ? fx.hidden : true,
              fxW: fx?.width ?? 0,
              fxH: fx?.height ?? 0,
              fxBlend: fx ? getComputedStyle(fx).mixBlendMode : '',
              viewportW: window.innerWidth,
            }
          : null,
      };
    });
    check(/Ratul/i.test(hero.titleText) && /watching/i.test(hero.titleText) && hero.top >= 0, 'hero title visible', hero.titleText);
    check(hero.withinViewport, 'hero title above the fold');
    check(hero.lockedUp, 'display headings use Bricolage Grotesque');
    check(hero.bodyFont.includes('Inter Variable'), 'body copy uses Inter', hero.bodyFont);
    check(parseFloat(hero.bodySize) >= 16.5, 'body copy set at a comfortable reading size', hero.bodySize);

    const navStyle = await desktop.evaluate(() => {
      const nav = document.getElementById('nav');
      const search = document.querySelector('.nav__search');
      const cs = nav ? getComputedStyle(nav) : null;
      const rect = nav?.getBoundingClientRect();
      const srgb = search ? getComputedStyle(search).backgroundColor : '';
      return {
        position: cs?.position,
        top: rect?.top ?? -1,
        radiusTop: parseFloat(cs?.borderTopLeftRadius ?? '0'),
        radiusBottom: parseFloat(cs?.borderBottomLeftRadius ?? '0'),
        width: rect?.width ?? 0,
        height: rect?.height ?? 0,
        centered: rect ? Math.abs(rect.left + rect.width / 2 - window.innerWidth / 2) < 2 : false,
        bg: cs?.backgroundColor,
        searchBg: srgb,
        searchRadius: search ? parseFloat(getComputedStyle(search).borderTopLeftRadius) : 0,
      };
    });
    check(
      navStyle.position === 'fixed' && navStyle.top === 0 && navStyle.centered,
      'nav is a top-docked centered tab (Dynamic Island style)',
      JSON.stringify(navStyle),
    );
    check(
      navStyle.radiusTop === 0 && navStyle.radiusBottom >= 16 && navStyle.width <= 700 && Math.abs(navStyle.height - 56) < 2.5,
      'nav tab geometry: flush top, rounded bottom corners',
      `${navStyle.width}×${navStyle.height} top ${navStyle.radiusTop} / bottom ${navStyle.radiusBottom}`,
    );
    check(navStyle.bg === 'rgb(0, 0, 0)', 'nav tab is solid black', navStyle.bg);
    check(navStyle.searchBg === 'rgb(242, 244, 248)' && navStyle.searchRadius >= 10, 'white rounded search pill CTA', `${navStyle.searchBg} r${navStyle.searchRadius}`);

    const navItems = await desktop.evaluate(() => {
      const links = Array.from(document.querySelectorAll('.nav__links a'));
      const active = document.querySelector('.nav__links a.is-active');
      const pill = document.querySelector('[data-nav-pill]');
      const pr = pill?.getBoundingClientRect();
      const ar = active?.getBoundingClientRect();
      const lr = document.querySelector('.nav__links')?.getBoundingClientRect();
      const br = document.querySelector('.brand')?.getBoundingClientRect();
      const rr = document.querySelector('.nav__right')?.getBoundingClientRect();
      const nav = document.getElementById('nav');
      return {
        labels: links.map((a) => a.textContent.trim()),
        icons: links.map((a) => a.querySelectorAll('svg').length),
        active: active?.dataset.nav,
        activeWeight: active ? Number(getComputedStyle(active).fontWeight) : 0,
        inactiveWeight: links[1] ? Number(getComputedStyle(links[1]).fontWeight) : 0,
        pillOpacity: pill ? Number(getComputedStyle(pill).opacity) : 0,
        pillAligned: !!pr && !!ar && Math.abs(pr.left - ar.left) < 2 && Math.abs(pr.width - ar.width) < 2,
        itemsFit: !!lr && !!br && !!rr && lr.left - br.right >= 8 && rr.left - lr.right >= 8,
        gaps: lr && br && rr ? [Math.round(lr.left - br.right), Math.round(rr.left - lr.right)] : [],
        activeIconColor: active ? getComputedStyle(active.querySelector('svg')).color : '',
        backdrop: nav ? getComputedStyle(nav).backdropFilter : '',
      };
    });
    check(
      navItems.labels.join('|') === 'Home|Archive|Top Picks' && navItems.icons.every((n) => n === 1),
      'nav items: Home / Archive / Top Picks with icons',
      JSON.stringify(navItems.labels),
    );
    check(
      navItems.itemsFit && navItems.active === '/' && navItems.pillOpacity === 1 && navItems.pillAligned,
      'nav items pack a tight inset cluster with active pill',
      `active ${navItems.active}, gaps ${navItems.gaps.join(' / ')}`,
    );
    check(
      navItems.activeIconColor === 'rgb(167, 139, 250)' && navItems.backdrop === 'none',
      'nav accents are Obsidian purple, matte with no glass blur',
      `${navItems.activeIconColor} / ${navItems.backdrop}`,
    );
    check(
      navItems.activeWeight > navItems.inactiveWeight,
      'active nav item is emphasised',
      `${navItems.activeWeight} vs ${navItems.inactiveWeight}`,
    );
    check(Math.abs(hero.featureRatio - 380 / 562) < 0.03, 'hero poster is portrait', hero.featureRatio.toFixed(3));
    check(hero.recentCards === 4, 'home shows 4 recent titles', `${hero.recentCards}`);
    check(hero.pickCards === 3, 'home shows 3 curated picks', `${hero.pickCards}`);
    check(hero.scrollY === 0, 'starts at top');

    // Hero deck: recent posters fanned as a stack, newest addition on top
    const deck = hero.deck;
    check(
      !!deck &&
        !!hero.latest &&
        deck.topId === hero.latest.id &&
        deck.topHref === hero.latest.href &&
        deck.captionTitle === hero.latest.title &&
        /latest in the vault/i.test(deck.kicker) &&
        deck.topLabel.toLowerCase().includes(hero.latest.title.toLowerCase()),
      'hero deck puts the latest added title on top, caption and link match',
      deck ? `${deck.topId} · ${deck.kicker} · ${deck.captionTitle}` : 'no deck',
    );
    check(
      !!deck &&
        deck.backIds.length === 3 &&
        JSON.stringify(deck.backIds) === JSON.stringify(hero.nextIds) &&
        deck.backHidden &&
        deck.backRotated,
      'hero deck fans the next three recent posters behind the top card',
      deck ? JSON.stringify(deck.backIds) : 'no deck',
    );
    check(
      !!deck &&
        deck.topZ > Math.max(...deck.backZ) &&
        deck.cardFit === 'contain' &&
        deck.bounds.left >= 0 &&
        deck.bounds.right <= deck.viewportW,
      'hero top card paints above the stack, poster uncropped and on-screen',
      deck ? `z ${deck.topZ} > ${deck.backZ.join('/')} · ${deck.cardFit} · ${deck.bounds.left}–${deck.bounds.right}` : 'no deck',
    );
    check(
      !!deck && deck.live && !deck.fxHidden && deck.fxW > 0 && deck.fxH > 0 && deck.fxBlend === 'screen',
      'hero deck WebGL flick layer is live over the stack',
      deck ? `${deck.fxW}×${deck.fxH} · ${deck.fxBlend} · live ${deck.live}` : 'no deck',
    );
    const fxClip = await desktop.evaluate(() => {
      const r = document.querySelector('[data-hero-deck-fx]')?.getBoundingClientRect();
      return r ? { x: Math.max(0, r.x), y: Math.max(0, r.y), width: r.width, height: r.height } : null;
    });
    const fxFrameA = fxClip ? await desktop.screenshot({ encoding: 'base64', clip: fxClip }) : '';
    await sleep(190);
    const fxFrameB = fxClip ? await desktop.screenshot({ encoding: 'base64', clip: fxClip }) : '';
    check(fxFrameA.length > 0 && fxFrameA !== fxFrameB, 'hero WebGL flick renders live frames', `${fxFrameA.length} / ${fxFrameB.length}`);
    if (SHOTS) await desktop.screenshot({ path: path.join(SHOT_DIR, 'hero-deck.png') });

    // Hero deck flick: after the latest-first start, a random vault title is
    // flicked onto the top card (with its caption, link and the stack shifting).
    const initialTop = deck?.topId ?? '';
    let flicked = false;
    if (initialTop) {
      try {
        await desktop.waitForFunction(
          (id) => document.querySelector('[data-hero-top]')?.getAttribute('data-id') !== id,
          { timeout: 9500, polling: 40 },
          initialTop,
        );
        flicked = true;
      } catch {
        flicked = false;
      }
    }
    let flickState = null;
    if (flicked) {
      const flickingNow = await desktop.evaluate(() =>
        document.querySelector('[data-hero-deck]')?.classList.contains('is-flicking') ?? false,
      );
      try {
        await desktop.waitForFunction(
          () => !document.querySelector('[data-hero-deck]')?.classList.contains('is-flicking'),
          { timeout: 4000, polling: 40 },
        );
      } catch {
        /* recorded via stillFlicking below */
      }
      flickState = await desktop.evaluate((seenFlickingClass) => {
        const top = document.querySelector('[data-hero-top]');
        const index = JSON.parse(document.getElementById('media-index')?.textContent || '[]');
        const item = index.find((entry) => entry.id === top?.getAttribute('data-id'));
        const backs = Array.from(document.querySelectorAll('[data-hero-back]')).map((b) => b.getAttribute('data-id'));
        return {
          seenFlickingClass,
          stillFlicking: document.querySelector('[data-hero-deck]')?.classList.contains('is-flicking') ?? false,
          topId: top?.getAttribute('data-id') ?? '',
          topHref: top?.getAttribute('href') ?? '',
          topLabel: top?.getAttribute('aria-label') ?? '',
          known: !!item,
          itemTitle: item?.title ?? '',
          itemHref: item?.href ?? '',
          kicker: document.querySelector('.hero__feature-kicker')?.textContent?.trim() ?? '',
          captionTitle: document.querySelector('.hero__feature-title')?.textContent?.trim() ?? '',
          captionMeta: document.querySelector('.hero__feature-sub')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
          cards: document.querySelectorAll('[data-hero-deck] .tile').length,
          backs,
          unique: new Set([top?.getAttribute('data-id'), ...backs]).size === 4,
          topStyle: top?.getAttribute('style') ?? '',
        };
      }, flickingNow);
      if (SHOTS) await desktop.screenshot({ path: path.join(SHOT_DIR, 'hero-deck-flick.png') });
    }
    check(
      !!flickState &&
        flickState.seenFlickingClass &&
        !flickState.stillFlicking &&
        flickState.topId !== initialTop &&
        flickState.known &&
        flickState.topHref === flickState.itemHref &&
        flickState.captionTitle === flickState.itemTitle &&
        flickState.topLabel.toLowerCase().includes(flickState.itemTitle.toLowerCase()) &&
        /on top of the deck/i.test(flickState.kicker) &&
        flickState.captionMeta.length > 0 &&
        flickState.cards === 4 &&
        flickState.unique &&
        !flickState.backs.includes(initialTop) &&
        JSON.stringify(flickState.backs) === JSON.stringify(hero.nextIds) &&
        flickState.topStyle === '',
      'hero deck flicks a random film or series onto the top card',
      flickState
        ? `${initialTop} → ${flickState.topId} (${flickState.itemTitle}) · ${flickState.kicker} · ${flickState.backs.join('/')}`
        : `no flick seen from ${initialTop}`,
    );

    /* ── 2b. the living island: GSAP motion, sliding pill, no glass ─────── */
    const readMotion = () =>
      desktop.evaluate(() => {
        const nav = document.getElementById('nav');
        return {
          transform: nav ? getComputedStyle(nav).transform : 'none',
          hasCanvas: !!document.querySelector('#nav canvas'),
        };
      });
    const motionA = await readMotion();
    await sleep(420);
    const motionB = await readMotion();
    const scaleY = (t) => {
      const m = /matrix\(([^)]+)\)/.exec(t);
      return m ? parseFloat(m[1].split(',')[3]) : 1;
    };
    check(
      motionA.transform !== 'none' && motionA.transform !== motionB.transform && scaleY(motionB.transform) > 1,
      'nav breathes organically (GSAP transform)',
      `${scaleY(motionA.transform).toFixed(4)} → ${scaleY(motionB.transform).toFixed(4)}`,
    );
    check(!motionB.hasCanvas && motionB.transform !== 'matrix(1, 0, 0, 1, 0, 0)', 'living motion is pure GSAP — no aura canvas or glow layer', `${motionB.hasCanvas}`);

    // Sliding pill follows hover with spring, then returns to the active link
    const pillBefore = await desktop.evaluate(() => {
      const r = document.querySelector('[data-nav-pill]').getBoundingClientRect();
      return { left: r.left, width: r.width };
    });
    await desktop.hover('.nav__links a[data-nav="/catalog"]');
    await sleep(700);
    const pillHover = await desktop.evaluate(() => {
      const r = document.querySelector('[data-nav-pill]').getBoundingClientRect();
      const a = document.querySelector('.nav__links a[data-nav="/catalog"]').getBoundingClientRect();
      return { left: r.left, w: r.width, aligned: Math.abs(r.left - a.left) < 2 && Math.abs(r.width - a.width) < 2 };
    });
    check(
      pillHover.aligned && Math.abs(pillHover.left - pillBefore.left) > 40,
      'link pill slides to hovered item',
      `left ${Math.round(pillBefore.left)} → ${Math.round(pillHover.left)}`,
    );
    await desktop.mouse.move(960, 500);
    await sleep(800);
    const pillBack = await desktop.evaluate(() => {
      const r = document.querySelector('[data-nav-pill]').getBoundingClientRect();
      const a = document.querySelector('.nav__links a[data-nav="/"]').getBoundingClientRect();
      return Math.abs(r.left - a.left) < 2 && Math.abs(r.width - a.width) < 2;
    });
    check(pillBack, 'link pill springs back to the active item');

    // Scroll compacts the island (Dynamic Island tuck)
    await desktop.evaluate(() => window.scrollTo(0, 700));
    await sleep(750);
    const navCompact = await desktop.evaluate(() => ({
      h: parseFloat(getComputedStyle(document.getElementById('nav')).height),
      scrolled: document.getElementById('nav').classList.contains('is-scrolled'),
    }));
    check(navCompact.scrolled && Math.abs(navCompact.h - 48) < 0.5, 'nav tucks to compact height on scroll', `${navCompact.h}px`);
    await desktop.evaluate(() => window.scrollTo(0, 0));
    await sleep(750);
    const navRestored = await desktop.evaluate(() => parseFloat(getComputedStyle(document.getElementById('nav')).height));
    check(Math.abs(navRestored - 56) < 0.5, 'nav re-expands at the top', `${navRestored}px`);

    // Palette via `/` on home
    await desktop.keyboard.press('/');
    await sleep(350);
    let paletteState = await desktop.evaluate(() => {
      const p = document.getElementById('palette');
      const input = document.getElementById('palette-input');
      return {
        open: !!p && !p.hidden,
        focused: document.activeElement === input,
        results: document.querySelectorAll('#palette-results .palette__result').length,
      };
    });
    check(paletteState.open && paletteState.focused, 'palette opens with /', JSON.stringify(paletteState));
    check(paletteState.results === hero.totalTitles, 'palette lists all titles', `${paletteState.results} / ${hero.totalTitles}`);
    const paletteQuick = await desktop.evaluate(() => ({
      actions: Array.from(document.querySelectorAll('#palette-results [data-palette-action]')).map((el) => ({
        key: el.getAttribute('data-palette-action'),
        title: el.querySelector('.palette__r-title')?.textContent ?? '',
        href: el.querySelector('a')?.getAttribute('href') ?? '',
      })),
      recents: document.querySelectorAll('#palette-results .palette__recent').length,
      sections: Array.from(document.querySelectorAll('#palette-results .palette__section')).map((el) =>
        el.textContent.replace(/\s+/g, ' ').trim(),
      ),
      active: document.querySelector('#palette-results .palette__option.is-active')?.getAttribute('data-palette-action'),
      activeDesc: document.getElementById('palette-input')?.getAttribute('aria-activedescendant') ?? '',
      activeId: document.querySelector('#palette-results .palette__option.is-active')?.id ?? '',
    }));
    check(
      paletteQuick.actions.length === 3 &&
        paletteQuick.actions[0].key === 'archive' && paletteQuick.actions[0].href === '/catalog/' &&
        paletteQuick.actions[1].key === 'top-picks' && paletteQuick.actions[1].href === '/top-picks/' &&
        paletteQuick.actions[2].key === 'random' && /^\/title\/.+/.test(paletteQuick.actions[2].href) &&
        paletteQuick.recents === 0 &&
        paletteQuick.active === 'archive' &&
        paletteQuick.activeDesc === paletteQuick.activeId && paletteQuick.activeId !== '' &&
        paletteQuick.sections.some((section) => /Jump to/i.test(section)),
      'palette opens with Archive, Top Picks and random-pick quick actions',
      JSON.stringify(paletteQuick),
    );
    if (SHOTS) await desktop.screenshot({ path: path.join(SHOT_DIR, 'interaction-palette.png') });

    // Escape closes
    await desktop.keyboard.press('Escape');
    await sleep(200);
    check(await desktop.evaluate(() => document.getElementById('palette').hidden), 'Escape closes palette');

    // Cmd/Ctrl+K opens
    await desktop.keyboard.down('Control');
    await desktop.keyboard.press('k');
    await desktop.keyboard.up('Control');
    await sleep(300);
    check(await desktop.evaluate(() => !document.getElementById('palette').hidden), 'Ctrl+K opens palette');

    await desktop.type('#palette-input', 'sopranos');
    await sleep(200);
    const paletteFiltered = await desktop.evaluate(() => ({
      items: Array.from(document.querySelectorAll('#palette-results .palette__r-title')).map((el) => el.textContent),
      first: document.querySelector('#palette-results .palette__result.is-active .palette__r-title')?.textContent,
    }));
    check(
      paletteFiltered.items.length === 1 && /Sopranos/i.test(paletteFiltered.items[0] ?? ''),
      'palette search filters',
      paletteFiltered.items.join(', '),
    );

    // Enter opens the detail page
    await Promise.all([
      desktop.waitForNavigation({ waitUntil: 'networkidle0', timeout: 15000 }),
      desktop.keyboard.press('Enter'),
    ]);
    await sleep(900);
    const afterNav = await desktop.evaluate(() => ({
      path: location.pathname,
      page: document.body.dataset.page,
      paletteHidden: document.getElementById('palette')?.hidden,
      title: document.title,
      scrollY: window.scrollY,
      h1: document.querySelector('h1')?.innerText.trim(),
    }));
    check(afterNav.path.replace(/\/+$/, '').endsWith('/title/tt0141842'), 'palette Enter opens detail', afterNav.path);
    check(afterNav.page === 'detail', 'detail body page hook', afterNav.page);
    check(afterNav.paletteHidden === true, 'palette hidden on new page');
    check(afterNav.title.includes('Sopranos'), 'detail title', afterNav.title);
    check(afterNav.h1 === 'The Sopranos', 'detail h1 renders', String(afterNav.h1));
    check(afterNav.scrollY === 0, 'scroll resets on navigation', `${afterNav.scrollY}`);

    const storedRecents = await desktop.evaluate(() => {
      try {
        return JSON.parse(localStorage.getItem('reel-palette-recents') ?? '[]');
      } catch {
        return null;
      }
    });
    check(
      Array.isArray(storedRecents) && storedRecents[0] === 'sopranos',
      'choosing a search result remembers the query locally',
      JSON.stringify(storedRecents),
    );

    // Recents + quick actions share keyboard navigation
    await desktop.keyboard.press('/');
    await sleep(320);
    const recentPalette = await desktop.evaluate(() => ({
      open: !document.getElementById('palette').hidden,
      recents: Array.from(document.querySelectorAll('#palette-results .palette__recent')).map((el) =>
        el.getAttribute('data-palette-recent'),
      ),
      section: document.querySelector('#palette-results .palette__section')?.textContent.replace(/\s+/g, ' ').trim() ?? '',
      activeRecent: document.querySelector('#palette-results .palette__option.is-active')?.getAttribute('data-palette-recent') ?? '',
      clear: !!document.querySelector('[data-palette-clear]'),
      results: document.querySelectorAll('#palette-results .palette__result').length,
      actions: document.querySelectorAll('#palette-results [data-palette-action]').length,
    }));
    check(
      recentPalette.open && recentPalette.recents.length === 1 && recentPalette.recents[0] === 'sopranos' &&
        recentPalette.activeRecent === 'sopranos' && /Recent searches/i.test(recentPalette.section) &&
        recentPalette.clear && recentPalette.results === hero.totalTitles && recentPalette.actions === 3,
      'palette lists recent searches above quick actions',
      JSON.stringify(recentPalette),
    );
    await desktop.keyboard.press('ArrowDown');
    await sleep(120);
    const quickActive = await desktop.evaluate(() => {
      const active = document.querySelector('#palette-results .palette__option.is-active');
      return {
        action: active?.getAttribute('data-palette-action') ?? '',
        selected: active?.getAttribute('aria-selected') ?? '',
        id: active?.id ?? '',
        desc: document.getElementById('palette-input')?.getAttribute('aria-activedescendant') ?? '',
        recentSelected: document.querySelector('#palette-results .palette__recent')?.getAttribute('aria-selected') ?? '',
      };
    });
    check(
      quickActive.action === 'archive' && quickActive.selected === 'true' &&
        quickActive.id !== '' && quickActive.desc === quickActive.id && quickActive.recentSelected === 'false',
      'arrow keys move from recents to quick actions',
      JSON.stringify(quickActive),
    );
    await desktop.keyboard.press('ArrowUp');
    await sleep(120);
    await desktop.keyboard.press('Enter');
    await sleep(300);
    const recalled = await desktop.evaluate(() => ({
      value: document.getElementById('palette-input').value,
      results: Array.from(document.querySelectorAll('#palette-results .palette__result .palette__r-title')).map((el) => el.textContent),
      recentsShown: document.querySelectorAll('#palette-results .palette__recent').length,
    }));
    check(
      recalled.value === 'sopranos' && recalled.results.length === 1 && /Sopranos/.test(recalled.results[0] ?? '') &&
        recalled.recentsShown === 0,
      'Enter on a recent search refills the query and filters titles',
      JSON.stringify(recalled),
    );
    await desktop.keyboard.press('Escape');
    await sleep(220);

    await desktop.keyboard.down('Control');
    await desktop.keyboard.press('k');
    await desktop.keyboard.up('Control');
    await sleep(300);
    await desktop.click('[data-palette-clear]');
    await sleep(260);
    const clearedRecents = await desktop.evaluate(() => ({
      open: !document.getElementById('palette').hidden,
      recents: document.querySelectorAll('#palette-results .palette__recent').length,
      stored: JSON.parse(localStorage.getItem('reel-palette-recents') ?? 'null'),
      actions: document.querySelectorAll('#palette-results [data-palette-action]').length,
      section: document.querySelector('#palette-results .palette__section')?.textContent.replace(/\s+/g, ' ').trim() ?? '',
    }));
    check(
      clearedRecents.open && clearedRecents.recents === 0 && Array.isArray(clearedRecents.stored) &&
        clearedRecents.stored.length === 0 && clearedRecents.actions === 3 && !/Recent searches/i.test(clearedRecents.section),
      'recent searches can be cleared',
      JSON.stringify(clearedRecents),
    );
    await desktop.keyboard.press('Escape');
    await sleep(220);

    // Nav link to catalog
    await Promise.all([
      desktop.waitForNavigation({ waitUntil: 'networkidle0', timeout: 15000 }),
      desktop.click('.nav__links a[data-nav="/catalog"]'),
    ]);
    await sleep(600);
    const onCatalog = await desktop.evaluate(() => ({
      path: location.pathname,
      page: document.body.dataset.page,
      active: document.querySelector('[data-nav].is-active')?.getAttribute('data-nav'),
      title: document.title,
    }));
    check(onCatalog.path.replace(/\/+$/, '') === '/catalog' && onCatalog.page === 'catalog', 'nav link → catalog', onCatalog.path);
    check(onCatalog.active === '/catalog', 'active nav link set', String(onCatalog.active));
    if (SHOTS) await desktop.screenshot({ path: path.join(SHOT_DIR, 'desktop-catalog-after-nav.png') });

    /* ── 3. catalog filters ─────────────────────────────────────────────── */

    console.log('\nCatalog interactions');
    issues.length = 0;
    const visibleTitles = () =>
      desktop.evaluate(() =>
        Array.from(document.querySelectorAll('#catalog-grid [data-card]'))
          .filter((c) => !c.hidden)
          .map((c) => c.dataset.title),
      );
    const initialTitles = await visibleTitles();
    check(initialTitles.length === hero.totalTitles, `catalog shows all ${hero.totalTitles}`, `${initialTitles.length}`);
    const gridCols = await desktop.evaluate(() =>
      getComputedStyle(document.getElementById('catalog-grid')).gridTemplateColumns.split(' ').length,
    );
    check(gridCols === 4, 'catalog grid is 4 columns on desktop', `${gridCols}`);

    // Archive view toggle: poster wall ↔ editorial index, remembered locally
    const viewInitial = await desktop.evaluate(() => ({
      buttons: document.querySelectorAll('.view-switch__btn[data-catalog-view]').length,
      wallPressed: document.querySelector('.view-switch__btn[data-catalog-view="wall"]')?.getAttribute('aria-pressed'),
      indexPressed: document.querySelector('.view-switch__btn[data-catalog-view="index"]')?.getAttribute('aria-pressed'),
      display: getComputedStyle(document.getElementById('catalog-grid')).display,
      stored: localStorage.getItem('reel-catalog-view'),
    }));
    check(
      viewInitial.buttons === 2 && viewInitial.wallPressed === 'true' && viewInitial.indexPressed === 'false' &&
        viewInitial.display === 'grid' && viewInitial.stored !== 'index',
      'archive view toggle starts on the poster wall',
      JSON.stringify(viewInitial),
    );
    await desktop.click('.view-switch__btn[data-catalog-view="index"]');
    await sleep(450);
    const indexView = await desktop.evaluate(() => {
      const grid = document.getElementById('catalog-grid');
      const first = grid.querySelector('[data-card]');
      const link = first?.querySelector('.card__link');
      const tile = first?.querySelector('.tile');
      const title = first?.querySelector('.card__title');
      const lr = link?.getBoundingClientRect();
      const tr = tile?.getBoundingClientRect();
      return {
        attr: document.documentElement.dataset.catalogView ?? '',
        wallPressed: document.querySelector('.view-switch__btn[data-catalog-view="wall"]')?.getAttribute('aria-pressed'),
        indexPressed: document.querySelector('.view-switch__btn[data-catalog-view="index"]')?.getAttribute('aria-pressed'),
        stored: localStorage.getItem('reel-catalog-view'),
        display: getComputedStyle(grid).display,
        direction: getComputedStyle(grid).flexDirection,
        linkDisplay: link ? getComputedStyle(link).display : '',
        numbered: link ? getComputedStyle(link, '::before').content : '',
        titleSize: title ? parseFloat(getComputedStyle(title).fontSize) : 0,
        cards: grid.querySelectorAll('[data-card]').length,
        fits: !!lr && !!tr && lr.left >= 0 && lr.right <= window.innerWidth && tr.width > 60 && tr.height > 80,
        overflow: document.documentElement.scrollWidth - window.innerWidth,
      };
    });
    check(
      indexView.attr === 'index' && indexView.wallPressed === 'false' && indexView.indexPressed === 'true' &&
        indexView.stored === 'index' && indexView.display === 'flex' && indexView.direction === 'column' &&
        indexView.linkDisplay === 'grid' && indexView.numbered !== 'none' && indexView.numbered !== '' &&
        indexView.titleSize >= 28 && indexView.cards === hero.totalTitles && indexView.fits && indexView.overflow <= 1,
      'index view lays out numbered editorial rows with poster, large title and genre',
      JSON.stringify(indexView),
    );
    if (SHOTS) await desktop.screenshot({ path: path.join(SHOT_DIR, 'catalog-index.png'), fullPage: true });

    await desktop.reload({ waitUntil: 'networkidle0' });
    await sleep(650);
    const indexPersisted = await desktop.evaluate(() => ({
      attr: document.documentElement.dataset.catalogView ?? '',
      indexPressed: document.querySelector('.view-switch__btn[data-catalog-view="index"]')?.getAttribute('aria-pressed'),
      display: getComputedStyle(document.getElementById('catalog-grid')).display,
      cards: document.querySelectorAll('#catalog-grid [data-card]').length,
    }));
    check(
      indexPersisted.attr === 'index' && indexPersisted.indexPressed === 'true' &&
        indexPersisted.display === 'flex' && indexPersisted.cards === hero.totalTitles,
      'index view is remembered across reloads',
      JSON.stringify(indexPersisted),
    );
    await desktop.click('.view-switch__btn[data-catalog-view="wall"]');
    await sleep(450);
    const wallRestored = await desktop.evaluate(() => ({
      attr: document.documentElement.dataset.catalogView ?? '',
      wallPressed: document.querySelector('.view-switch__btn[data-catalog-view="wall"]')?.getAttribute('aria-pressed'),
      stored: localStorage.getItem('reel-catalog-view'),
      display: getComputedStyle(document.getElementById('catalog-grid')).display,
      cols: getComputedStyle(document.getElementById('catalog-grid')).gridTemplateColumns.split(' ').length,
    }));
    check(
      wallRestored.attr === '' && wallRestored.wallPressed === 'true' && wallRestored.stored === 'wall' &&
        wallRestored.display === 'grid' && wallRestored.cols === 4,
      'wall restores the four-column poster grid and is remembered',
      JSON.stringify(wallRestored),
    );

    // `/` focuses catalog search here
    await desktop.keyboard.press('/');
    await sleep(150);
    check(await desktop.evaluate(() => document.activeElement?.id === 'catalog-search'), '/ focuses catalog search');
    await desktop.keyboard.type('cards');
    await sleep(450);
    let titles = await visibleTitles();
    let url = await desktop.evaluate(() => location.search);
    check(titles.length === 1 && titles[0] === 'house of cards', 'search filters to House of Cards', titles.join(', '));
    check(url.includes('q=cards'), 'URL carries q', url);

    // clear search, pick genre + type
    await desktop.evaluate(() => {
      const input = document.getElementById('catalog-search');
      input.value = '';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await sleep(400);
    const dramaCount = await desktop.evaluate(() =>
      Array.from(document.querySelectorAll('#catalog-grid [data-card]')).filter((c) =>
        (c.dataset.genres || '').split('|').includes('drama'),
      ).length,
    );
    await desktop.evaluate(() => {
      const chip = Array.from(document.querySelectorAll('[data-filter="genre"]')).find((el) => el.dataset.value === 'Drama');
      chip.click();
    });
    await sleep(400);
    titles = await visibleTitles();
    check(titles.length === dramaCount, `Drama genre shows ${dramaCount}`, titles.join(', '));
    await desktop.evaluate(() => document.querySelector('[data-filter="type"][data-value="series"]').click());
    await sleep(400);
    titles = await visibleTitles();
    url = await desktop.evaluate(() => location.search);
    check(
      titles.length === 3 && titles.every((t) => ['the sopranos', 'better call saul', 'house of cards'].includes(t)),
      'Drama + series → 3 series',
      titles.join(', '),
    );
    check(url.includes('type=series') && url.includes('genre=Drama'), 'URL carries type + genre', url);

    // watched filter → empty state
    await desktop.evaluate(() => document.querySelector('[data-filter="watched"][data-value="watched"]').click());
    await sleep(400);
    titles = await visibleTitles();
    check(titles.length === 0, 'seen + series → empty', `${titles.length}`);
    check(await desktop.evaluate(() => !document.getElementById('catalog-empty').hidden), 'empty state visible');
    check(await desktop.evaluate(() => document.getElementById('catalog-count').textContent.trim() === '00'), 'count shows 00');
    if (SHOTS) await desktop.screenshot({ path: path.join(SHOT_DIR, 'interaction-catalog-empty.png'), fullPage: true });

    // empty reset restores everything
    await desktop.click('#empty-reset');
    await sleep(500);
    titles = await visibleTitles();
    url = await desktop.evaluate(() => location.search);
    check(titles.length === hero.totalTitles, `empty reset restores all ${hero.totalTitles}`, `${titles.length}`);
    check(url === '', 'reset clears URL params', url || '(empty)');

    // sort + rating
    await desktop.select('#catalog-sort', 'title');
    await sleep(450);
    titles = await visibleTitles();
    const sortedExpected = [...titles].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));
    check(JSON.stringify(titles) === JSON.stringify(sortedExpected), 'sort by title', titles.join(' | '));

    const newestExpected = await desktop.evaluate(() => {
      const cards = Array.from(document.querySelectorAll('#catalog-grid [data-card]'));
      return cards
        .map((c) => ({ title: c.dataset.title, year: Number(c.dataset.year ?? 0) }))
        .sort((a, b) => b.year - a.year)[0]?.title;
    });
    await desktop.select('#catalog-sort', 'newest');
    await sleep(450);
    titles = await visibleTitles();
    check(titles[0] === newestExpected, `sort by newest → ${newestExpected} first`, titles.join(' | '));

    const highRated = await desktop.evaluate(() =>
      Array.from(document.querySelectorAll('#catalog-grid [data-card]')).filter((c) => Number(c.dataset.rating) >= 8.5).length,
    );

    await desktop.evaluate(() => {
      const input = document.getElementById('catalog-rating');
      input.value = '8.5';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await sleep(450);
    titles = await visibleTitles();
    check(titles.length === highRated && !titles.includes('eternal sunshine of the spotless mind'), `rating ≥ 8.5 filters (${highRated})`, titles.join(' | '));
    const ratingOut = await desktop.evaluate(() => document.getElementById('catalog-rating-out').textContent);
    check(ratingOut.includes('8.5'), 'rating output text', ratingOut);
    url = await desktop.evaluate(() => location.search);
    check(url.includes('rating=8.5') && url.includes('sort=newest'), 'URL carries rating + sort', url);

    // reload with URL state → restored
    await desktop.goto(`${BASE}/catalog/?type=movie&genre=Sci-Fi&sort=title`, { waitUntil: 'networkidle0' });
    await sleep(600);
    titles = await visibleTitles();
    const restored = await desktop.evaluate(() => ({
      type: document.querySelector('[data-filter="type"].is-active')?.dataset.value,
      genre: document.querySelector('[data-filter="genre"].is-active')?.dataset.value,
      sort: document.getElementById('catalog-sort').value,
      count: document.getElementById('catalog-count').textContent.trim(),
    }));
    check(titles.length === 1 && titles[0] === 'eternal sunshine of the spotless mind', 'URL state restores filters', titles.join(', '));
    check(restored.type === 'movie' && restored.genre === 'Sci-Fi' && restored.sort === 'title', 'controls reflect URL', JSON.stringify(restored));
    check(restored.count === '01', 'filtered count reflects 1', restored.count);
    if (SHOTS) {
      await desktop.screenshot({ path: path.join(SHOT_DIR, 'interaction-catalog-filtered.png'), fullPage: true });
    }

    // card click → detail (native navigation)
    await Promise.all([
      desktop.waitForNavigation({ waitUntil: 'networkidle0', timeout: 15000 }),
      desktop.evaluate(() => {
        const card = Array.from(document.querySelectorAll('#catalog-grid [data-card]')).find((c) => !c.hidden);
        card?.querySelector('.card__link')?.click();
      }),
    ]);
    await sleep(700);
    const detailInfo = await desktop.evaluate(() => ({
      page: document.body.dataset.page,
      path: location.pathname,
      scrollY: window.scrollY,
      title: document.querySelector('h1')?.innerText.trim(),
      poster: document.querySelector('.detail__poster .tile__poster')?.getAttribute('src'),
      notes: !!document.querySelector('.review-empty, .prose'),
      pager: document.querySelectorAll('.detail__pager .pager-link').length,
      related: document.querySelectorAll('.detail__related .card').length,
    }));
    check(detailInfo.page === 'detail' && detailInfo.path.startsWith('/title/'), 'card click opens detail');
    check(detailInfo.scrollY === 0, 'detail starts at top', String(detailInfo.scrollY));
    check(detailInfo.title === 'Eternal Sunshine of the Spotless Mind', 'detail shows the right title', String(detailInfo.title));
    check(!!detailInfo.poster, 'detail shows its poster', String(detailInfo.poster));
    check(detailInfo.notes, 'notes block (or empty note) present');
    check(detailInfo.pager >= 1, 'prev/next pager present', `${detailInfo.pager}`);
    check(detailInfo.related === 3, 'related titles present', `${detailInfo.related}`);

    await desktop.evaluate(() => {
      try {
        for (const key of Object.keys(localStorage)) {
          if (key.startsWith('reel-note-progress:')) localStorage.removeItem(key);
        }
      } catch {
        /* storage unavailable */
      }
    });

    // Obsidian-authored review (Hershey): prose formatting + forgiving rendering
    await desktop.goto(`${BASE}/title/1461490/`, { waitUntil: 'networkidle0' });
    await sleep(650);
    const noteInfo = await desktop.evaluate(() => {
      const body = document.querySelector('.detail__notes-body');
      const prose = document.querySelector('.detail__notes .prose');
      const first = prose?.querySelector('p:first-child');
      const paragraphs = prose ? Array.from(prose.querySelectorAll(':scope > p')) : [];
      const second = paragraphs[1];
      const fs = prose ? parseFloat(getComputedStyle(prose).fontSize) : 0;
      const plot = document.querySelector('.detail__plot');
      const sizeOf = (el) => (el ? parseFloat(getComputedStyle(el).fontSize) : 0);
      const colorOf = (el) => (el ? getComputedStyle(el).color : '');
      return {
        exists: !!prose,
        paragraphs: paragraphs.length,
        codeCount: prose?.querySelectorAll('code').length ?? -1,
        text: prose?.innerText.replace(/\s+/g, ' ').trim() ?? '',
        width: body ? body.getBoundingClientRect().width : 0,
        fontSize: fs,
        firstSize: sizeOf(first),
        secondSize: sizeOf(second),
        firstColor: colorOf(first),
        secondColor: colorOf(second),
        align: first ? getComputedStyle(first).textAlign : '',
        lineHeight: first ? parseFloat(getComputedStyle(first).lineHeight) / (parseFloat(getComputedStyle(first).fontSize) || 1) : 0,
        plotAlign: plot ? getComputedStyle(plot).textAlign : '',
        plotJustify: plot ? getComputedStyle(plot).textJustify : '',
      };
    });
    check(
      noteInfo.exists &&
        noteInfo.paragraphs >= 2 &&
        noteInfo.codeCount === 0 &&
        /charitable works by Mr\. Hershey/.test(noteInfo.text),
      'Obsidian note renders as prose, not a code chip',
      JSON.stringify({ paragraphs: noteInfo.paragraphs, code: noteInfo.codeCount }),
    );
    check(
      noteInfo.align === 'justify' &&
        noteInfo.firstSize === noteInfo.secondSize &&
        noteInfo.firstColor === noteInfo.secondColor &&
        noteInfo.lineHeight >= 1.55 &&
        noteInfo.width <= 720,
      'notes: even, justified prose with a comfortable measure',
      `${Math.round(noteInfo.width)}px · ${noteInfo.firstSize}px / ${noteInfo.fontSize}px · lh ${noteInfo.lineHeight.toFixed(2)} · ${noteInfo.align}`,
    );
    check(
      noteInfo.plotAlign === 'justify' && noteInfo.plotJustify === 'inter-word',
      'movie plot is justified',
      `${noteInfo.plotAlign} / ${noteInfo.plotJustify}`,
    );
    // Long note (Hershey): collapses to a readable preview, opens in place.
    const collapsedNote = await desktop.evaluate(() => {
      const reader = document.querySelector('[data-note-reader]');
      const win = document.querySelector('[data-note-window]');
      const toggle = document.querySelector('[data-note-toggle]');
      const fade = document.querySelector('.note-reader__fade');
      return {
        collapsible: reader?.classList.contains('is-collapsible'),
        clamped: reader?.classList.contains('is-clamped'),
        expanded: toggle?.getAttribute('aria-expanded'),
        toggleHidden: toggle?.hidden ?? true,
        text: toggle?.innerText.replace(/\s+/g, ' ').trim() ?? '',
        height: win?.getBoundingClientRect().height ?? 0,
        scrollHeight: win?.scrollHeight ?? 0,
        fadeOpacity: fade ? parseFloat(getComputedStyle(fade).opacity) : 0,
        controls: toggle?.getAttribute('aria-controls'),
      };
    });
    check(
      collapsedNote.collapsible && collapsedNote.clamped && !collapsedNote.toggleHidden && collapsedNote.expanded === 'false',
      'long note collapses to a preview with an explicit control',
      JSON.stringify({ clamped: collapsedNote.clamped, hidden: collapsedNote.toggleHidden }),
    );
    check(
      collapsedNote.height <= 513 &&
        collapsedNote.scrollHeight > collapsedNote.height + 200 &&
        collapsedNote.fadeOpacity > 0.9 &&
        collapsedNote.controls === 'note-body',
      'collapsed preview is bounded, fading out, full note intact in DOM',
      `${Math.round(collapsedNote.height)} / ${collapsedNote.scrollHeight}px · fade ${collapsedNote.fadeOpacity}`,
    );
    check(
      collapsedNote.text.includes('Keep reading') && /\d+ min read/.test(collapsedNote.text),
      'collapsed note shows reading time affordance',
      collapsedNote.text,
    );

    // Long note rail: sticky left column beside the 66ch prose, with contents
    const railInfo = await desktop.evaluate(() => {
      const layout = document.querySelector('[data-note-layout]');
      const railExtra = document.querySelector('[data-note-rail]');
      const railCol = document.querySelector('.detail__notes-rail');
      const body = document.querySelector('.detail__notes-body');
      const toc = document.querySelector('[data-note-toc]');
      const links = Array.from(document.querySelectorAll('[data-note-toc-list] a'));
      const rr = railCol.getBoundingClientRect();
      const br = body.getBoundingClientRect();
      return {
        isLong: layout?.classList.contains('is-long'),
        railHidden: railExtra?.hidden ?? true,
        tag: document.querySelector('.note-rail__tag')?.textContent ?? '',
        meta: document.querySelector('[data-note-rail-meta]')?.textContent ?? '',
        tocHidden: toc?.hidden ?? true,
        links: links.map((a) => ({
          text: (a.textContent ?? '').trim(),
          href: a.getAttribute('href') ?? '',
          target: !!document.getElementById((a.getAttribute('href') ?? '').replace(/^#/, '')),
        })),
        position: railCol ? getComputedStyle(railCol).position : '',
        columns: layout ? getComputedStyle(layout).gridTemplateColumns.split(' ').length : 0,
        railLeft: Math.round(rr.left),
        railRight: Math.round(rr.right),
        railTop: Math.round(rr.top),
        bodyLeft: Math.round(br.left),
        bodyTop: Math.round(br.top),
        bodyWidth: Math.round(br.width),
        overflow: document.documentElement.scrollWidth - window.innerWidth,
      };
    });
    check(
      railInfo.isLong && !railInfo.railHidden && railInfo.columns === 2 && railInfo.position === 'sticky',
      'long note gets a two-column sticky rail layout',
      `${railInfo.columns} cols · ${railInfo.position} · rail ${railInfo.railLeft}–${railInfo.railRight}`,
    );
    check(
      railInfo.railRight <= railInfo.bodyLeft + 1 &&
        Math.abs(railInfo.railTop - railInfo.bodyTop) <= 2 &&
        railInfo.bodyWidth <= 720 &&
        railInfo.overflow <= 1,
      'rail sits beside the prose column at the start, no overflow',
      `rail right ${railInfo.railRight} ≤ body left ${railInfo.bodyLeft}; body ${railInfo.bodyWidth}px; overflow ${railInfo.overflow}`,
    );
    check(
      !railInfo.tocHidden && railInfo.links.length >= 3 && railInfo.links.every((link) => link.href.startsWith('#') && link.target),
      'rail lists the note headings as working contents links',
      `${railInfo.links.length} links`,
    );
    check(
      /Personal note/i.test(railInfo.tag) && /\d+ min read/.test(railInfo.meta) && /\d[\d,]* words/.test(railInfo.meta),
      'rail shows personal tag, reading time and word count',
      `${railInfo.tag} · ${railInfo.meta}`,
    );
    const progressStart = await desktop.evaluate(() => {
      const wrap = document.querySelector('[data-note-progress]');
      const track = document.querySelector('[data-note-progress-track]');
      const resume = document.querySelector('[data-note-resume]');
      return {
        wrapHidden: wrap?.hidden ?? true,
        pct: document.querySelector('[data-note-progress-pct]')?.textContent ?? '',
        value: track?.getAttribute('aria-valuenow') ?? '',
        resumeHidden: resume?.hidden ?? false,
      };
    });
    check(
      !progressStart.wrapHidden && progressStart.pct === '0%' && progressStart.value === '0' && progressStart.resumeHidden,
      'long note rail starts with a quiet 0% progress marker and no resume link',
      JSON.stringify(progressStart),
    );
    if (SHOTS) await desktop.screenshot({ path: path.join(SHOT_DIR, 'notes-hershey-collapsed.png'), fullPage: true });

    await desktop.click('[data-note-toggle]');
    await sleep(800);
    const openedNote = await desktop.evaluate(() => {
      const reader = document.querySelector('[data-note-reader]');
      const win = document.querySelector('[data-note-window]');
      const toggle = document.querySelector('[data-note-toggle]');
      const fade = document.querySelector('.note-reader__fade');
      return {
        clamped: reader?.classList.contains('is-clamped'),
        expandedClass: reader?.classList.contains('is-expanded'),
        expanded: toggle?.getAttribute('aria-expanded'),
        text: toggle?.innerText.replace(/\s+/g, ' ').trim() ?? '',
        height: win?.getBoundingClientRect().height ?? 0,
        scrollHeight: win?.scrollHeight ?? 0,
        fadeOpacity: fade ? parseFloat(getComputedStyle(fade).opacity) : 1,
      };
    });
    check(
      !openedNote.clamped && openedNote.expandedClass && openedNote.expanded === 'true' && openedNote.text === 'Show less',
      'note expands in place and flips the control to Show less',
      openedNote.text,
    );
    check(
      openedNote.height > 1000 && Math.abs(openedNote.height - openedNote.scrollHeight) <= 2,
      'expanded note shows its full height',
      `${Math.round(openedNote.height)} / ${openedNote.scrollHeight}px`,
    );
    check(openedNote.fadeOpacity < 0.05, 'fade clears once the note is open', String(openedNote.fadeOpacity));
    if (SHOTS) await desktop.screenshot({ path: path.join(SHOT_DIR, 'notes-hershey-expanded.png'), fullPage: true });

    // Reading progress follows manual scroll (no scroll hijacking)
    const progressTarget = await desktop.evaluate(() => {
      const body = document.querySelector('.detail__notes-body');
      const rect = body.getBoundingClientRect();
      const desired = rect.top + window.scrollY + rect.height * 0.45 - window.innerHeight * 0.58;
      const maxY = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      const y = Math.min(Math.max(0, desired), maxY);
      window.scrollTo(0, y);
      return { y: Math.round(y), maxY: Math.round(maxY) };
    });
    await sleep(450);
    const progressMid = await desktop.evaluate((target) => {
      const wrap = document.querySelector('[data-note-progress]');
      const track = document.querySelector('[data-note-progress-track]');
      const fill = document.querySelector('[data-note-progress-fill]');
      const resume = document.querySelector('[data-note-resume]');
      let stored = null;
      try {
        stored = JSON.parse(localStorage.getItem(`reel-note-progress:${location.pathname}`) ?? 'null');
      } catch {
        stored = null;
      }
      return {
        scrollY: Math.round(window.scrollY),
        target,
        wrapVisible: !!wrap && !wrap.hidden && wrap.getBoundingClientRect().width > 30,
        pct: Number(track?.getAttribute('aria-valuenow') ?? -1),
        pctText: document.querySelector('[data-note-progress-pct]')?.textContent ?? '',
        fill: fill ? getComputedStyle(fill).transform : '',
        resumeHidden: resume?.hidden ?? true,
        resumeText: resume?.textContent.replace(/\s+/g, ' ').trim() ?? '',
        resumeLabel: resume?.getAttribute('aria-label') ?? '',
        stored,
      };
    }, progressTarget);
    check(
      progressMid.wrapVisible && progressMid.pct >= 25 && progressMid.pct <= 95 &&
        progressMid.pctText === `${progressMid.pct}%` && /matrix/.test(progressMid.fill) && progressMid.fill !== 'none' &&
        progressMid.scrollY === progressMid.target.y && progressTarget.y > 250,
      'scrolling the long note fills the rail progress hairline without hijacking scroll',
      JSON.stringify({ ...progressMid, fill: progressMid.fill.slice(0, 30), target: progressTarget }),
    );
    check(
      !progressMid.resumeHidden && /Continue reading/.test(progressMid.resumeText) &&
        new RegExp(`${progressMid.pct} percent`).test(progressMid.resumeLabel) &&
        !!progressMid.stored && progressMid.stored.progress >= 0.25,
      'rail shows a subtle Continue reading link once begun',
      `${progressMid.resumeText} · ${progressMid.resumeLabel} · saved ${progressMid.stored?.progress}`,
    );

    // Persisted progress after a reload, without hijacking scroll on load
    await desktop.goto(`${BASE}/title/1461490/`, { waitUntil: 'networkidle0' });
    await sleep(700);
    const progressRestored = await desktop.evaluate(() => {
      const wrap = document.querySelector('[data-note-progress]');
      const track = document.querySelector('[data-note-progress-track]');
      const resume = document.querySelector('[data-note-resume]');
      let stored = null;
      try {
        stored = JSON.parse(localStorage.getItem(`reel-note-progress:${location.pathname}`) ?? 'null');
      } catch {
        stored = null;
      }
      return {
        scrollY: window.scrollY,
        clamped: document.querySelector('[data-note-reader]')?.classList.contains('is-clamped'),
        wrapVisible: !!wrap && !wrap.hidden,
        pct: Number(track?.getAttribute('aria-valuenow') ?? -1),
        storedPct: stored ? Math.round(stored.progress * 100) : -1,
        resumeHidden: resume?.hidden ?? true,
        resumeText: resume?.textContent.replace(/\s+/g, ' ').trim() ?? '',
      };
    });
    check(
      progressRestored.clamped && progressRestored.wrapVisible && progressRestored.pct >= 25 &&
        Math.abs(progressRestored.pct - progressRestored.storedPct) <= 1 &&
        !progressRestored.resumeHidden && /Continue reading/.test(progressRestored.resumeText) &&
        progressRestored.scrollY === 0,
      'long-note progress and Continue reading survive a reload without auto-scrolling',
      JSON.stringify(progressRestored),
    );
    await desktop.click('[data-note-resume]');
    await sleep(1700);
    const resumed = await desktop.evaluate(() => {
      const reader = document.querySelector('[data-note-reader]');
      const body = document.querySelector('.detail__notes-body');
      const rect = body.getBoundingClientRect();
      return {
        expanded: document.querySelector('[data-note-toggle]')?.getAttribute('aria-expanded'),
        unclamped: !reader?.classList.contains('is-clamped'),
        scrollY: Math.round(window.scrollY),
        bodyTop: Math.round(rect.top + window.scrollY),
        bodyHeight: Math.round(rect.height),
        viewport: window.innerHeight,
      };
    });
    check(
      resumed.expanded === 'true' && resumed.unclamped && resumed.scrollY > 250 &&
        resumed.bodyTop < resumed.scrollY && resumed.scrollY < resumed.bodyTop + resumed.bodyHeight,
      'Continue reading opens the note and lands where the reader left off',
      JSON.stringify(resumed),
    );
    if (SHOTS) await desktop.screenshot({ path: path.join(SHOT_DIR, 'notes-hershey-resumed.png') });

    await desktop.click('[data-note-toggle]');
    await sleep(1100);
    const reclosedNote = await desktop.evaluate(() => {
      const reader = document.querySelector('[data-note-reader]');
      const win = document.querySelector('[data-note-window]');
      const toggle = document.querySelector('[data-note-toggle]');
      const section = document.querySelector('.detail__notes');
      const sr = section.getBoundingClientRect();
      return {
        clamped: reader?.classList.contains('is-clamped'),
        expanded: toggle?.getAttribute('aria-expanded'),
        text: toggle?.innerText.replace(/\s+/g, ' ').trim() ?? '',
        height: win?.getBoundingClientRect().height ?? 0,
        sectionTop: sr.top,
        sectionVisible: sr.top >= 40 && sr.top < 180,
      };
    });
    check(
      reclosedNote.clamped && reclosedNote.expanded === 'false' && reclosedNote.text.includes('Keep reading') && reclosedNote.height <= 513,
      'note collapses back to the preview',
      `${Math.round(reclosedNote.height)}px · ${reclosedNote.text}`,
    );
    check(reclosedNote.sectionVisible, 'collapsing returns the reader to the notes heading', `top ${Math.round(reclosedNote.sectionTop)}px`);

    // Contents link while collapsed opens the note, then lands on that heading
    const tocTarget = await desktop.evaluate(() => {
      const links = Array.from(document.querySelectorAll('[data-note-toc-list] a'));
      const link = links[2];
      const result = { href: link?.getAttribute('href') ?? '' };
      link?.click();
      return result;
    });
    await sleep(1500);
    const tocNav = await desktop.evaluate((href) => {
      const reader = document.querySelector('[data-note-reader]');
      const toggle = document.querySelector('[data-note-toggle]');
      const heading = document.getElementById(href.replace(/^#/, ''));
      const rect = heading?.getBoundingClientRect();
      return {
        expanded: toggle?.getAttribute('aria-expanded'),
        unclamped: !reader?.classList.contains('is-clamped'),
        headingTop: rect ? Math.round(rect.top) : -1,
        hash: location.hash,
      };
    }, tocTarget.href);
    check(
      tocNav.expanded === 'true' && tocNav.unclamped,
      'contents link opens a collapsed note before navigating',
      `${tocNav.expanded} / ${tocNav.unclamped}`,
    );
    check(
      tocNav.hash === tocTarget.href && tocNav.headingTop >= 60 && tocNav.headingTop <= 140,
      'contents link jumps to the heading below the nav island',
      `${tocNav.hash} · top ${tocNav.headingTop}px`,
    );
    if (SHOTS) await desktop.screenshot({ path: path.join(SHOT_DIR, 'notes-hershey-section.png') });

    // Short/empty note: no rail, no contents, single column unchanged
    await desktop.goto(`${BASE}/title/tt0338013/`, { waitUntil: 'networkidle0' });
    await sleep(500);
    const shortNote = await desktop.evaluate(() => {
      const layout = document.querySelector('[data-note-layout]');
      const railExtra = document.querySelector('[data-note-rail]');
      const railCol = document.querySelector('.detail__notes-rail');
      const head = document.querySelector('.detail__notes .detail__section-head');
      const body = document.querySelector('.detail__notes-body');
      const hr = head.getBoundingClientRect();
      const br = body.getBoundingClientRect();
      return {
        isLong: layout?.classList.contains('is-long'),
        railHidden: railExtra?.hidden ?? false,
        columns: layout ? getComputedStyle(layout).gridTemplateColumns.split(' ').length : 0,
        position: railCol ? getComputedStyle(railCol).position : '',
        stacked: hr.bottom <= br.top + 1,
        empty: !!document.querySelector('.review-empty'),
        toggle: !!document.querySelector('[data-note-toggle]'),
        progressHidden: document.querySelector('[data-note-progress]')?.hidden ?? false,
        resumeHidden: document.querySelector('[data-note-resume]')?.hidden ?? false,
      };
    });
    check(
      !shortNote.isLong && shortNote.railHidden && shortNote.columns === 1 && shortNote.position !== 'sticky' &&
        shortNote.stacked && shortNote.empty && !shortNote.toggle && shortNote.progressHidden && shortNote.resumeHidden,
      'short/empty note keeps the calm single-column layout, no rail and no progress marker',
      JSON.stringify(shortNote),
    );

    // Quick action actually navigates (random pick)
    await desktop.goto(`${BASE}/`, { waitUntil: 'networkidle0' });
    await sleep(750);
    await desktop.keyboard.down('Control');
    await desktop.keyboard.press('k');
    await desktop.keyboard.up('Control');
    await sleep(300);
    const randomAction = await desktop.evaluate(() => {
      const link = document.querySelector('[data-palette-action="random"] a');
      return {
        href: link?.getAttribute('href') ?? '',
        title: link?.querySelector('.palette__r-title')?.textContent ?? '',
      };
    });
    await Promise.all([
      desktop.waitForNavigation({ waitUntil: 'networkidle0', timeout: 15000 }),
      desktop.click('[data-palette-action="random"] a'),
    ]);
    await sleep(750);
    const randomNav = await desktop.evaluate(() => ({
      page: document.body.dataset.page,
      path: location.pathname,
      paletteHidden: document.getElementById('palette')?.hidden ?? false,
      scrollY: window.scrollY,
    }));
    check(
      /^\/title\/.+/.test(randomAction.href) && /^Surprise me — /.test(randomAction.title) &&
        randomNav.page === 'detail' && randomNav.path === randomAction.href &&
        randomNav.paletteHidden && randomNav.scrollY === 0,
      'random quick action opens a title from the vault',
      JSON.stringify({ randomAction, randomNav }),
    );

    check(issues.filter((line) => !/status of 404/.test(line)).length === 0, 'console clean during catalog flow', issues.join(' | '));

    /* ── 4. mobile ──────────────────────────────────────────────────────── */

    console.log('\nMobile pages');
    const mobile = await browser.newPage();
    await mobile.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await mobile.setExtraHTTPHeaders({ 'Accept-Language': 'en-US,en' });
    await mobile.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
    const mobileIssues = await collectPageIssues(mobile, 'mobile');
    mobileIssues.length = 0;

    for (const entry of PAGES) {
      await mobile.goto(`${BASE}${entry.path}`, { waitUntil: 'networkidle0', timeout: 45000 });
      await sleep(700);
      // scroll through so lazy posters load before checking them
      await mobile.evaluate(async () => {
        for (let y = 0; y <= document.body.scrollHeight; y += 600) {
          window.scrollTo(0, y);
          await new Promise((r) => setTimeout(r, 70));
        }
        window.scrollTo(0, 0);
      });
      await sleep(500);
      const info = await pageSnapshot(mobile);
      check(info.overflow <= 1, `mobile no overflow: ${entry.name}`, `${info.overflow}px`);
      check(info.brokenPosters.length === 0, `mobile posters load: ${entry.name}`, info.brokenPosters.join(', '));
      check(info.h1Opacity >= 0.99, `mobile h1 visible: ${entry.name}`, `opacity ${info.h1Opacity}`);
      check(info.watchLink === false, `mobile no watch links: ${entry.name}`);
      if (SHOTS) {
        await mobile.screenshot({
          path: path.join(SHOT_DIR, `mobile-${entry.name}.png`),
          fullPage: true,
        });
      }
    }
    // mobile detail poster: full-bleed edge-to-edge hero, uncropped portrait
    await mobile.goto(`${BASE}/title/tt0141842/`, { waitUntil: 'networkidle0' });
    await sleep(700);
    const mobilePoster = await mobile.evaluate(() => {
      const poster = document.querySelector('.detail__poster');
      const tile = poster?.querySelector('.tile');
      const img = poster?.querySelector('.tile__poster');
      const pr = poster?.getBoundingClientRect();
      const tr = tile?.getBoundingClientRect();
      const ir = img?.getBoundingClientRect();
      const main = document.querySelector('.detail__main')?.getBoundingClientRect();
      return {
        vw: window.innerWidth,
        left: pr ? Math.round(pr.left) : -1,
        right: pr ? Math.round(pr.right) : -1,
        posterW: pr ? Math.round(pr.width) : 0,
        tileW: tr ? Math.round(tr.width) : 0,
        tileH: tr ? Math.round(tr.height) : 0,
        imgW: ir ? Math.round(ir.width) : 0,
        imgH: ir ? Math.round(ir.height) : 0,
        fit: img ? getComputedStyle(img).objectFit : '',
        radius: tile ? getComputedStyle(tile).borderRadius : '',
        mainLeft: main ? Math.round(main.left) : -1,
        gap: pr && main ? Math.round(main.top - pr.bottom) : -1,
        overflow: document.documentElement.scrollWidth - window.innerWidth,
      };
    });
    check(
      mobilePoster.left <= 1 && mobilePoster.right >= mobilePoster.vw - 1 &&
        Math.abs(mobilePoster.posterW - mobilePoster.vw) <= 1 &&
        Math.abs(mobilePoster.tileW - mobilePoster.vw) <= 1 &&
        Math.abs(mobilePoster.imgW - mobilePoster.vw) <= 1 &&
        Math.abs(mobilePoster.imgH - mobilePoster.imgW * (562 / 380)) <= 2 &&
        mobilePoster.fit === 'contain' && mobilePoster.radius === '0px' &&
        mobilePoster.mainLeft >= 18 && mobilePoster.gap >= 20 && mobilePoster.overflow <= 1,
      'mobile detail poster goes full-bleed across the screen, tall and uncropped',
      JSON.stringify(mobilePoster),
    );
    if (SHOTS) await mobile.screenshot({ path: path.join(SHOT_DIR, 'mobile-detail-poster.png') });

    // mobile hero deck: fanned stack fits the viewport, no overflow
    await mobile.goto(`${BASE}/`, { waitUntil: 'networkidle0' });
    await sleep(650);
    const mobileDeck = await mobile.evaluate(() => {
      const deck = document.querySelector('[data-hero-deck]');
      const fx = document.querySelector('[data-hero-deck-fx]');
      const dr = deck?.getBoundingClientRect();
      const top = document.querySelector('[data-hero-top]')?.getBoundingClientRect();
      const backs = Array.from(document.querySelectorAll('[data-hero-back]')).map((el) => el.getBoundingClientRect());
      const all = [dr, top, ...backs].filter(Boolean);
      return {
        cards: document.querySelectorAll('[data-hero-deck] .tile').length,
        left: all.length ? Math.min(...all.map((r) => r.left)) : -1,
        right: all.length ? Math.max(...all.map((r) => r.right)) : -1,
        vw: window.innerWidth,
        topVisible: !!top && top.width > 150 && top.height > 220,
        fxHidden: fx ? fx.hidden : true,
        live: deck?.classList.contains('is-live') ?? false,
        overflow: document.documentElement.scrollWidth - window.innerWidth,
      };
    });
    check(
      mobileDeck.cards === 4 &&
        mobileDeck.left >= 0 &&
        mobileDeck.right <= mobileDeck.vw &&
        mobileDeck.topVisible &&
        mobileDeck.overflow <= 1,
      'mobile hero deck fits the viewport, fanned cards uncropped',
      JSON.stringify(mobileDeck),
    );
    check(mobileDeck.live && !mobileDeck.fxHidden, 'mobile hero WebGL flick layer is live');

    // mobile long note: rail stacks compactly above the prose, single column
    await mobile.goto(`${BASE}/title/1461490/`, { waitUntil: 'networkidle0' });
    await sleep(700);
    const mobileRail = await mobile.evaluate(() => {
      const layout = document.querySelector('[data-note-layout]');
      const railCol = document.querySelector('.detail__notes-rail');
      const railExtra = document.querySelector('[data-note-rail]');
      const body = document.querySelector('.detail__notes-body');
      const rr = railCol.getBoundingClientRect();
      const br = body.getBoundingClientRect();
      const tocLinks = document.querySelectorAll('[data-note-toc-list] a');
      return {
        isLong: layout?.classList.contains('is-long'),
        columns: layout ? getComputedStyle(layout).gridTemplateColumns.split(' ').length : 0,
        position: getComputedStyle(railCol).position,
        stacked: rr.bottom <= br.top + 1,
        railVisible: railExtra ? !railExtra.hidden : false,
        tocLinks: tocLinks.length,
        overflow: document.documentElement.scrollWidth - window.innerWidth,
      };
    });
    check(
      mobileRail.isLong &&
        mobileRail.railVisible &&
        mobileRail.columns === 1 &&
        mobileRail.position !== 'sticky' &&
        mobileRail.stacked &&
        mobileRail.tocLinks >= 3 &&
        mobileRail.overflow <= 1,
      'mobile long note stacks the rail above the prose',
      JSON.stringify(mobileRail),
    );
    if (SHOTS) await mobile.screenshot({ path: path.join(SHOT_DIR, 'mobile-notes-rail.png'), fullPage: true });

    check(
      (await browser.pages()).length >= 2 && mobileIssues.filter((line) => !/status of 404/.test(line)).length === 0,
      'mobile console clean',
      mobileIssues.filter((line) => !/status of 404/.test(line)).join(' | '),
    );

    // mobile grid is 2 columns on catalog
    await mobile.goto(`${BASE}/catalog/`, { waitUntil: 'networkidle0' });
    await sleep(600);
    const mobileCols = await mobile.evaluate(() =>
      getComputedStyle(document.getElementById('catalog-grid')).gridTemplateColumns.split(' ').length,
    );
    check(mobileCols === 2, 'catalog grid is 2 columns on mobile', `${mobileCols}`);

    await mobile.click('.view-switch__btn[data-catalog-view="index"]');
    await sleep(450);
    const mobileIndex = await mobile.evaluate(() => {
      const grid = document.getElementById('catalog-grid');
      const first = grid.querySelector('[data-card]');
      const link = first?.querySelector('.card__link');
      const tile = first?.querySelector('.tile');
      const title = first?.querySelector('.card__title');
      const lr = link?.getBoundingClientRect();
      const tr = tile?.getBoundingClientRect();
      return {
        attr: document.documentElement.dataset.catalogView ?? '',
        display: getComputedStyle(grid).display,
        pressed: document.querySelector('.view-switch__btn[data-catalog-view="index"]')?.getAttribute('aria-pressed'),
        linkDisplay: link ? getComputedStyle(link).display : '',
        titleSize: title ? parseFloat(getComputedStyle(title).fontSize) : 0,
        tileW: tr ? Math.round(tr.width) : 0,
        fits: !!lr && lr.left >= 0 && lr.right <= window.innerWidth + 1 && lr.height > 80,
        overflow: document.documentElement.scrollWidth - window.innerWidth,
      };
    });
    check(
      mobileIndex.attr === 'index' && mobileIndex.display === 'flex' && mobileIndex.pressed === 'true' &&
        mobileIndex.linkDisplay === 'grid' && mobileIndex.titleSize <= 23 && mobileIndex.tileW >= 60 &&
        mobileIndex.fits && mobileIndex.overflow <= 1,
      'mobile index view fits compact editorial rows without overflow',
      JSON.stringify(mobileIndex),
    );
    if (SHOTS) {
      await mobile.evaluate(() => window.scrollTo(0, 0));
      await sleep(160);
      await mobile.screenshot({ path: path.join(SHOT_DIR, 'mobile-catalog-index.png'), fullPage: true });
    }
    await mobile.click('.view-switch__btn[data-catalog-view="wall"]');
    await sleep(450);
    const mobileWallBack = await mobile.evaluate(() => {
      const grid = document.getElementById('catalog-grid');
      return {
        attr: document.documentElement.dataset.catalogView ?? '',
        display: getComputedStyle(grid).display,
        cols: getComputedStyle(grid).gridTemplateColumns.split(' ').length,
        stored: localStorage.getItem('reel-catalog-view'),
      };
    });
    check(
      mobileWallBack.attr === '' && mobileWallBack.display === 'grid' && mobileWallBack.cols === 2 && mobileWallBack.stored === 'wall',
      'mobile wall restores the two-column poster grid',
      JSON.stringify(mobileWallBack),
    );

    // mobile menu
    await mobile.click('[data-menu-toggle]');
    await sleep(350);
    const menuOpen = await mobile.evaluate(() => ({
      open: document.getElementById('mobile-menu').classList.contains('is-open'),
      expanded: document.querySelector('[data-menu-toggle]').getAttribute('aria-expanded'),
      hidden: document.getElementById('mobile-menu').getAttribute('aria-hidden'),
    }));
    check(menuOpen.open && menuOpen.expanded === 'true' && menuOpen.hidden === 'false', 'mobile menu opens', JSON.stringify(menuOpen));
    if (SHOTS) await mobile.screenshot({ path: path.join(SHOT_DIR, 'interaction-mobile-menu.png') });

    await mobile.keyboard.press('Escape');
    await sleep(250);
    check(
      await mobile.evaluate(() => !document.getElementById('mobile-menu').classList.contains('is-open')),
      'Escape closes mobile menu',
    );

    // mobile search lives inside the menu (nav CTA is hidden on phones, like the reference)
    check(
      await mobile.evaluate(() => getComputedStyle(document.querySelector('.nav__search')).display === 'none'),
      'mobile nav hides search CTA (theme + menu remain)',
    );
    await mobile.click('[data-menu-toggle]');
    await sleep(350);
    await mobile.click('#mobile-menu [data-search-open]');
    await sleep(400);
    check(
      await mobile.evaluate(() => !document.getElementById('palette').hidden && !document.getElementById('mobile-menu').classList.contains('is-open')),
      'mobile menu search opens palette and closes menu',
    );
    if (SHOTS) await mobile.screenshot({ path: path.join(SHOT_DIR, 'interaction-mobile-palette.png') });

    // light mode straight from the mobile menu
    await mobile.keyboard.press('Escape');
    await sleep(350);
    await mobile.click('[data-menu-toggle]');
    await sleep(700);
    await mobile.click('.mobile-menu__theme');
    await sleep(950);
    const mobileLight = await mobile.evaluate(() => ({
      theme: document.documentElement.dataset.theme,
      open: document.getElementById('mobile-menu').classList.contains('is-open'),
      bg: getComputedStyle(document.getElementById('mobile-menu')).backgroundColor,
      label: document.querySelector('.mobile-menu__theme').getAttribute('aria-label'),
      menuColor: getComputedStyle(document.querySelector('.mobile-menu__links a:not(.is-active)')).color,
      bodyBg: getComputedStyle(document.body).backgroundColor,
      moonShown: getComputedStyle(document.querySelector('.nav__theme .icon-moon')).display !== 'none',
    }));
    check(
      mobileLight.theme === 'light' && mobileLight.open && mobileLight.bg.includes('238, 241, 246') && mobileLight.menuColor === 'rgb(11, 14, 20)',
      'mobile menu switches to light mode, stays open, ink flips dark',
      JSON.stringify(mobileLight),
    );
    check(mobileLight.bodyBg === 'rgb(238, 241, 246)' && mobileLight.moonShown && /dark mode/i.test(mobileLight.label ?? ''), 'mobile toggle updates page + icon + label', `${mobileLight.bodyBg} / ${mobileLight.label}`);
    if (SHOTS) await mobile.screenshot({ path: path.join(SHOT_DIR, 'light-mobile-menu.png') });
    await mobile.keyboard.press('Escape');
    await sleep(600);
    if (SHOTS) await mobile.screenshot({ path: path.join(SHOT_DIR, 'light-mobile-home.png') });

    /* ── 4b. light / dark theme (desktop) ──────────────────────────────── */

    console.log('\nTheme');
    // Fresh browsing context so storage starts empty (mobile run wrote a preference).
    const themeContext = await browser.createBrowserContext();
    const themed = await themeContext.newPage();
    await themed.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
    await themed.setExtraHTTPHeaders({ 'Accept-Language': 'en-US,en' });
    await themed.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }]);
    const themeIssues = await collectPageIssues(themed, 'theme');
    await themed.goto(`${BASE}/`, { waitUntil: 'networkidle0' });
    await sleep(900);
    const lightInfo = await themed.evaluate(() => ({
      theme: document.documentElement.dataset.theme,
      scheme: getComputedStyle(document.documentElement).colorScheme,
      bg: getComputedStyle(document.body).backgroundColor,
      color: getComputedStyle(document.body).color,
      navBg: getComputedStyle(document.getElementById('nav')).backgroundColor,
      searchBg: getComputedStyle(document.querySelector('.nav__search')).backgroundColor,
      meta: document.querySelector('#theme-color')?.getAttribute('content'),
      label: document.querySelector('.nav__theme')?.getAttribute('aria-label'),
      moonShown: getComputedStyle(document.querySelector('.nav__theme .icon-moon')).display !== 'none',
      sunShown: getComputedStyle(document.querySelector('.nav__theme .icon-sun')).display !== 'none',
      stored: localStorage.getItem('reel-theme'),
      h1Color: getComputedStyle(document.querySelector('h1')).color,
    }));
    check(lightInfo.theme === 'light' && lightInfo.scheme === 'light', 'light mode follows system preference', `${lightInfo.theme}/${lightInfo.scheme}`);
    check(
      lightInfo.bg === 'rgb(238, 241, 246)' && lightInfo.color === 'rgb(11, 14, 20)',
      'light theme: cool paper + graphite ink',
      `${lightInfo.bg} / ${lightInfo.color}`,
    );
    check(lightInfo.navBg === 'rgb(0, 0, 0)' && lightInfo.searchBg === 'rgb(242, 244, 248)', 'nav island stays black in light mode', lightInfo.navBg);
    check(lightInfo.meta === '#eef1f6' && lightInfo.moonShown && !lightInfo.sunShown, 'meta theme-color + moon icon in light mode', String(lightInfo.meta));
    check(lightInfo.stored === null, 'system preference is not written to storage');
    if (SHOTS) {
      await themed.screenshot({ path: path.join(SHOT_DIR, 'light-home-viewport.png') });
      await themed.screenshot({ path: path.join(SHOT_DIR, 'light-home.png'), fullPage: true });
    }
    await themed.goto(`${BASE}/catalog/`, { waitUntil: 'networkidle0' });
    await sleep(800);
    const lightCatalog = await themed.evaluate(() => ({
      h1: document.querySelector('h1')?.innerText.trim(),
      chips: document.querySelectorAll('.chip').length,
      bodyBg: getComputedStyle(document.body).backgroundColor,
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      broken: Array.from(document.querySelectorAll('main img')).filter((img) => !img.complete || !img.naturalWidth).length,
    }));
    check(
      lightCatalog.h1 === 'The Archive' && lightCatalog.bodyBg === 'rgb(238, 241, 246)' && lightCatalog.overflow <= 1 && lightCatalog.broken === 0 && lightCatalog.chips > 0,
      'light catalog renders cleanly',
      JSON.stringify(lightCatalog),
    );
    if (SHOTS) await themed.screenshot({ path: path.join(SHOT_DIR, 'light-catalog.png'), fullPage: true });

    // Toggle to dark, persists across reload
    await themed.click('.nav__theme');
    await sleep(850);
    const afterToggle = await themed.evaluate(() => ({
      theme: document.documentElement.dataset.theme,
      bg: getComputedStyle(document.body).backgroundColor,
      meta: document.querySelector('#theme-color')?.getAttribute('content'),
      stored: localStorage.getItem('reel-theme'),
      label: document.querySelector('.nav__theme')?.getAttribute('aria-label'),
      sunShown: getComputedStyle(document.querySelector('.nav__theme .icon-sun')).display !== 'none',
    }));
    check(
      afterToggle.theme === 'dark' && afterToggle.bg === 'rgb(8, 9, 12)' && afterToggle.meta === '#08090c',
      'nav toggle switches to dark mode',
      JSON.stringify(afterToggle),
    );
    check(
      afterToggle.stored === 'dark' && afterToggle.sunShown && /light mode/i.test(afterToggle.label ?? ''),
      'dark preference persists + label/icon update',
      `${afterToggle.stored} / ${afterToggle.label}`,
    );
    await themed.reload({ waitUntil: 'networkidle0' });
    await sleep(700);
    check(
      await themed.evaluate(() => document.documentElement.dataset.theme === 'dark' && getComputedStyle(document.body).backgroundColor === 'rgb(8, 9, 12)'),
      'stored dark wins over light system preference on reload',
    );

    // Toggle back to light; reload under a dark system preference keeps light
    await themed.click('.nav__theme');
    await sleep(850);
    await themed.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
    await themed.reload({ waitUntil: 'networkidle0' });
    await sleep(700);
    check(
      await themed.evaluate(() => document.documentElement.dataset.theme === 'light' && localStorage.getItem('reel-theme') === 'light'),
      'stored light wins over dark system preference on reload',
    );
    // Palette only hijacks `/` on catalog; test it from the home page.
    await themed.goto(`${BASE}/`, { waitUntil: 'networkidle0' });
    await sleep(700);
    await themed.keyboard.press('/');
    await sleep(500);
    const lightPalette = await themed.evaluate(() => {
      const panel = document.querySelector('.palette__panel');
      const field = document.querySelector('.palette__field input');
      return {
        open: !document.getElementById('palette').hidden,
        bg: getComputedStyle(panel).backgroundColor,
        results: document.querySelectorAll('#palette-results .palette__result').length,
        actions: document.querySelectorAll('#palette-results [data-palette-action]').length,
        inputColor: getComputedStyle(field).color,
      };
    });
    check(
      lightPalette.open && lightPalette.bg === 'rgb(248, 249, 252)' && lightPalette.results === hero.totalTitles && lightPalette.actions === 3,
      'search palette wears the light theme with quick actions',
      JSON.stringify(lightPalette),
    );
    if (SHOTS) await themed.screenshot({ path: path.join(SHOT_DIR, 'light-palette.png') });
    await themed.keyboard.press('Escape');
    check(themeIssues.length === 0, 'theme console clean', themeIssues.join(' | '));
    await themeContext.close();

    /* ── 5. reduced motion ──────────────────────────────────────────────── */

    console.log('\nReduced motion');
    const calm = await browser.newPage();
    await calm.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1 });
    await calm.emulateMediaFeatures([
      { name: 'prefers-color-scheme', value: 'dark' },
      { name: 'prefers-reduced-motion', value: 'reduce' },
    ]);
    const calmIssues = await collectPageIssues(calm, 'reduced');
    calmIssues.length = 0;
    await calm.goto(`${BASE}/`, { waitUntil: 'networkidle0' });
    await sleep(350);
    const calmInfo = await calm.evaluate(() => {
      const hero = document.querySelector('.hero__title');
      const styles = hero ? getComputedStyle(hero) : null;
      const nav = document.getElementById('nav');
      const deck = document.querySelector('[data-hero-deck]');
      const fx = document.querySelector('[data-hero-deck-fx]');
      const top = document.querySelector('[data-hero-top]')?.getBoundingClientRect();
      return {
        opacity: styles ? Number(styles.opacity) : 0,
        duration: styles?.animationDuration ?? '',
        overflow: document.documentElement.scrollWidth - window.innerWidth,
        navTransform: nav ? getComputedStyle(nav).transform : '',
        deckLive: deck?.classList.contains('is-live') ?? false,
        fxHidden: fx ? fx.hidden : false,
        fxOpacity: fx ? getComputedStyle(fx).opacity : '',
        topVisible: !!top && top.width > 100 && top.height > 150,
        backRotated: !!document.querySelector('[data-hero-back]') && getComputedStyle(document.querySelector('[data-hero-back]')).transform !== 'none',
      };
    });
    check(calmInfo.opacity >= 0.99, 'reduced motion: content visible immediately', `opacity ${calmInfo.opacity}`);
    check(parseFloat(calmInfo.duration) < 0.01, 'reduced motion: animations neutralised', calmInfo.duration);
    check(calmInfo.overflow <= 1, 'reduced motion: no overflow');
    check(calmInfo.navTransform === 'none', 'reduced motion: nav island stays completely still', calmInfo.navTransform);
    check(
      !calmInfo.deckLive && calmInfo.fxHidden && calmInfo.fxOpacity === '0' && calmInfo.topVisible && calmInfo.backRotated,
      'reduced motion: hero deck stays fanned and static, WebGL flick off',
      `live ${calmInfo.deckLive} · fx hidden ${calmInfo.fxHidden}`,
    );
    await calm.goto(`${BASE}/title/1461490/`, { waitUntil: 'networkidle0' });
    await sleep(400);
    const calmNoteBefore = await calm.evaluate(() => ({
      clamped: document.querySelector('[data-note-reader]')?.classList.contains('is-clamped'),
      transition: getComputedStyle(document.querySelector('[data-note-window]')).transitionDuration,
      railVisible: !document.querySelector('[data-note-rail]')?.hidden,
      progressVisible: !document.querySelector('[data-note-progress]')?.hidden,
      progressTransition: getComputedStyle(document.querySelector('[data-note-progress-fill]')).transitionDuration,
    }));
    await calm.click('[data-note-toggle]');
    await sleep(60);
    const calmNoteAfter = await calm.evaluate(() => ({
      expanded: document.querySelector('[data-note-toggle]')?.getAttribute('aria-expanded'),
      height: Math.round(document.querySelector('[data-note-window]').getBoundingClientRect().height),
    }));
    check(
      calmNoteBefore.clamped && calmNoteBefore.railVisible && calmNoteBefore.progressVisible &&
        parseFloat(calmNoteBefore.transition) < 0.01 && parseFloat(calmNoteBefore.progressTransition) < 0.01 &&
        calmNoteAfter.expanded === 'true' && calmNoteAfter.height > 1000,
      'reduced motion: long note opens instantly with no animation and a still progress marker',
      `${calmNoteBefore.transition} / ${calmNoteBefore.progressTransition} → ${calmNoteAfter.height}px`,
    );
    await calm.goto(`${BASE}/this-reel-does-not-exist/`, { waitUntil: 'networkidle0' });
    await sleep(350);
    const calm404 = await calm.evaluate(() => {
      const flicker = document.querySelector('.missing-reel__flicker');
      const lamp = document.querySelector('.missing-reel__lamp');
      return {
        h1: document.querySelector('h1')?.innerText.replace(/\s+/g, ' ').trim() ?? '',
        flickerAnim: flicker ? getComputedStyle(flicker).animationName : '',
        lampAnim: lamp ? getComputedStyle(lamp).animationName : '',
        flickerOpacity: flicker ? parseFloat(getComputedStyle(flicker).opacity) : 0,
        overflow: document.documentElement.scrollWidth - window.innerWidth,
      };
    });
    check(
      calm404.h1 === 'Missing reel.' && calm404.flickerAnim === 'none' && calm404.lampAnim === 'none' &&
        calm404.flickerOpacity >= 0.25 && calm404.flickerOpacity <= 0.45 && calm404.overflow <= 1,
      'reduced motion: missing reel frame holds still with no flicker',
      JSON.stringify(calm404),
    );
    const calmRealIssues = calmIssues.filter((line) => !/status of 404/.test(line));
    check(calmRealIssues.length === 0, 'reduced motion console clean', calmRealIssues.join(' | '));

    /* ── summary ────────────────────────────────────────────────────────── */

    const failed = results.filter((r) => !r.pass);
    console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
    if (SHOTS) console.log(`Screenshots → ${SHOT_DIR}`);
    if (failed.length) {
      console.log(`\n${failed.length} FAILED:`);
      for (const f of failed) console.log(`  ✗ ${f.name}${f.detail ? ` — ${f.detail}` : ''}`);
      process.exitCode = 1;
    }
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
