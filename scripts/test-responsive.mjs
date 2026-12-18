#!/usr/bin/env node
/**
 * Responsive device-matrix check against a running preview server.
 *
 *   node scripts/test-responsive.mjs [--base http://localhost:4321] [--no-shots]
 *
 * Sweeps phones (including 280 px fold cover screens and landscape heights),
 * foldables, tablets, laptops, desktops and ultrawides. Verifies every page
 * fits horizontally, nav islands stay intact, posters keep their portrait
 * ratio, and the layouts at each breakpoint use the intended composition.
 * Then exercises the palette, mobile menu, archive toggle, top-picks rows,
 * 404 projector and long-note rail at the viewports where they were fragile.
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
const SHOT_DIR = path.resolve('.screenshots/responsive');
const CHROME = process.env.CHROME_PATH || '/usr/bin/chromium';

const VIEWPORTS = [
  { name: 'fold-cover', w: 280, h: 653, mobile: true },
  { name: 'se-1', w: 320, h: 568, mobile: true },
  { name: 'android-360', w: 360, h: 640, mobile: true },
  { name: 'iphone-se', w: 375, h: 667, mobile: true },
  { name: 'iphone-14', w: 390, h: 844, mobile: true },
  { name: 'pixel-7', w: 412, h: 915, mobile: true },
  { name: 'iphone-plus', w: 430, h: 932, mobile: true },
  { name: 'bp-559', w: 559, h: 800, mobile: true },
  { name: 'bp-560', w: 560, h: 800, mobile: true },
  { name: 'phone-land-568', w: 568, h: 320, mobile: true },
  { name: 'phone-land-667', w: 667, h: 375, mobile: true },
  { name: 'fold-open', w: 717, h: 512, mobile: true },
  { name: 'phone-land-740', w: 740, h: 360, mobile: true },
  { name: 'ipad-mini', w: 744, h: 1133, mobile: true },
  { name: 'ipad', w: 768, h: 1024, mobile: true },
  { name: 'ipad-air', w: 820, h: 1180, mobile: true },
  { name: 'phone-land-844', w: 844, h: 390, mobile: true },
  { name: 'phone-land-932', w: 932, h: 430, mobile: true },
  { name: 'ipad-land', w: 1024, h: 768, mobile: true },
  { name: 'ipad-pro', w: 1024, h: 1366, mobile: true },
  { name: 'tablet-1180', w: 1180, h: 820, mobile: true },
  { name: 'laptop-1280', w: 1280, h: 720, mobile: false },
  { name: 'laptop-1366', w: 1366, h: 768, mobile: false },
  { name: 'desktop-1440', w: 1440, h: 900, mobile: false },
  { name: 'fhd-1920', w: 1920, h: 1080, mobile: false },
  { name: 'qhd-2560', w: 2560, h: 1440, mobile: false },
  { name: 'ultrawide-3440', w: 3440, h: 1440, mobile: false },
  { name: 'uhd-3840', w: 3840, h: 2160, mobile: false },
];
const VP = Object.fromEntries(VIEWPORTS.map((v) => [v.name, v]));

const SWEEP_PAGES = [
  ['home', '/'],
  ['catalog', '/catalog/'],
  ['detail', '/title/tt0141842/'],
  ['long-note', '/title/1461490/'],
  ['404', '/this-reel-does-not-exist/'],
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

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: [
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--disable-dev-shm-usage',
    '--hide-scrollbars',
    '--force-color-profile=srgb',
    '--use-gl=swiftshader',
    '--enable-webgl',
    '--ignore-gpu-blocklist',
  ],
});

async function withDevice(vp, fn) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setViewport({
    width: vp.w,
    height: vp.h,
    deviceScaleFactor: 1,
    isMobile: vp.mobile,
    hasTouch: vp.mobile,
  });
  await page.setExtraHTTPHeaders({ 'Accept-Language': 'en-US,en' });
  await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
  const issues = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error' && !/status of 404/.test(msg.text())) issues.push(`[console] ${msg.text()}`);
  });
  page.on('pageerror', (err) => issues.push(`[pageerror] ${err.message}`));
  page.on('requestfailed', (req) => {
    const failure = req.failure()?.errorText ?? '';
    if (!failure.includes('ERR_ABORTED')) issues.push(`[requestfailed] ${req.url()} ${failure}`);
  });
  try {
    await fn(page, issues);
  } finally {
    await context.close();
  }
}

async function settle(page) {
  await page.evaluate(async () => {
    if (document.fonts?.ready) await document.fonts.ready;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  });
  await sleep(280);
}

async function openPalette(page) {
  await page.keyboard.down('Control');
  await page.keyboard.press('k');
  await page.keyboard.up('Control');
  await sleep(350);
}

async function paletteState(page) {
  return page.evaluate(() => {
    const palette = document.getElementById('palette');
    const panel = document.querySelector('.palette__panel');
    const results = document.querySelector('.palette__results');
    const foot = document.querySelector('.palette__foot');
    const p = panel.getBoundingClientRect();
    const f = foot.getBoundingClientRect();
    const r = results.getBoundingClientRect();
    const before = results.scrollTop;
    results.scrollTop = results.scrollHeight;
    const scrolled = results.scrollTop - before;
    results.scrollTop = before;
    return {
      open: !palette.hidden,
      vw: window.innerWidth,
      vh: window.innerHeight,
      top: Math.round(p.top),
      bottom: Math.round(p.bottom),
      left: Math.round(p.left),
      right: Math.round(p.right),
      panelH: Math.round(p.height),
      resultsH: Math.round(r.height),
      resultsScrollH: results.scrollHeight,
      resultsClientH: results.clientHeight,
      resultsOverflowY: getComputedStyle(results).overflowY,
      canScroll:
        results.scrollHeight > results.clientHeight + 1
          ? scrolled > 10
          : true,
      resultsScrollable: results.scrollHeight > results.clientHeight + 1,
      footInside: f.bottom <= p.bottom + 1,
      footTopInside: f.top >= p.top - 1,
    };
  });
}

async function openMenu(page) {
  const visible = await page.evaluate(() => {
    const b = document.querySelector('[data-menu-toggle]');
    return !!b && getComputedStyle(b).display !== 'none';
  });
  if (!visible) return null;
  await page.click('[data-menu-toggle]');
  await sleep(400);
  return page.evaluate(() => {
    const menu = document.getElementById('mobile-menu');
    const foot = menu.querySelector('.mobile-menu__foot');
    const links = Array.from(menu.querySelectorAll('.mobile-menu__links a, .mobile-menu__foot > *'));
    const m = menu.getBoundingClientRect();
    const badLinks = links.filter((el) => {
      const r = el.getBoundingClientRect();
      const ms = getComputedStyle(el);
      return ms.display !== 'none' && (r.left < m.left - 1 || r.right > m.right + 1);
    }).length;
    menu.scrollTop = menu.scrollHeight;
    const fr = foot.getBoundingClientRect();
    return {
      open: menu.classList.contains('is-open'),
      vw: window.innerWidth,
      vh: window.innerHeight,
      clientH: menu.clientHeight,
      scrollH: menu.scrollHeight,
      overflowY: getComputedStyle(menu).overflowY,
      badLinks,
      footBottomAfterScroll: Math.round(fr.bottom),
    };
  });
}

try {
  if (SHOTS) {
    await rm(SHOT_DIR, { recursive: true, force: true });
    await mkdir(SHOT_DIR, { recursive: true });
  }

  /* ── 1. layout sweep across every device class ─────────────────────── */

  console.log('\nResponsive layout sweep');
  for (const vp of VIEWPORTS) {
    await withDevice(vp, async (page, issues) => {
      const violations = [];
      for (const [name, route] of SWEEP_PAGES) {
        issues.length = 0;
        await page.goto(`${BASE}${route}`, { waitUntil: 'domcontentloaded', timeout: 45000 });
        await settle(page);
        const report = await page.evaluate(() => {
          const vw = window.innerWidth;
          const overflow = document.documentElement.scrollWidth - vw;
          const bad = [];
          const ignorable =
            '.u-sr-only, .skip-link, .hero-deck__fx, .nav__links-pill, .note-reader__fade, .note-reader__toggle';
          for (const el of document.querySelectorAll('body *')) {
            if (el.closest('[hidden]')) continue;
            if (el.closest('.palette')) continue;
            const menu = el.closest('.mobile-menu');
            if (menu && !menu.classList.contains('is-open')) continue;
            if (el.matches(ignorable) || el.closest('.u-sr-only, .skip-link')) continue;
            const cs = getComputedStyle(el);
            if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue;
            const r = el.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) continue;
            if (r.left < -1 || r.right > vw + 1) {
              let clipped = false;
              for (let p = el.parentElement; p && p !== document.documentElement; p = p.parentElement) {
                const pcs = getComputedStyle(p);
                if (/(hidden|clip|auto|scroll)/.test(pcs.overflowX)) {
                  const pr = p.getBoundingClientRect();
                  if (r.right > pr.right + 1 || r.left < pr.left - 1) {
                    clipped = true;
                    break;
                  }
                }
              }
              if (!clipped) {
                const cls =
                  typeof el.className === 'string'
                    ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.')
                    : '';
                bad.push(`${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${cls} [${Math.round(r.left)}..${Math.round(r.right)}]`);
                if (bad.length >= 4) break;
              }
            }
          }

          const nav = document.getElementById('nav');
          let navIssue = '';
          if (nav) {
            const nr = nav.getBoundingClientRect();
            if (nr.left < -1 || nr.right > vw + 1) navIssue = `nav width ${Math.round(nr.width)}`;
            for (const el of nav.querySelectorAll('.brand, .nav__links, .nav__right > *')) {
              const cs = getComputedStyle(el);
              if (cs.display === 'none' || cs.visibility === 'hidden') continue;
              const r = el.getBoundingClientRect();
              if (r.width === 0) continue;
              if (r.left < nr.left - 1 || r.right > nr.right + 1) {
                navIssue = `${el.className.split(' ')[0]} outside island`;
                break;
              }
            }
          }

          const tileInfo = (tile) => {
            if (!tile) return null;
            const tr = tile.getBoundingClientRect();
            const img = tile.querySelector('.tile__poster');
            const ir = img?.getBoundingClientRect();
            return {
              w: Math.round(tr.width),
              h: Math.round(tr.height),
              ratio: tr.height ? tr.width / tr.height : 0,
              fit: img ? getComputedStyle(img).objectFit : '',
              radius: getComputedStyle(tile).borderRadius,
            };
          };

          const poster = document.querySelector('.detail__poster');
          let detailPoster = null;
          if (poster) {
            const pr = poster.getBoundingClientRect();
            const tile = poster.querySelector('.tile');
            detailPoster = {
              left: Math.round(pr.left),
              right: Math.round(pr.right),
              w: Math.round(pr.width),
              tile: tileInfo(tile),
            };
          }

          const reel = document.querySelector('.missing-reel__frame');
          let missReel = null;
          if (reel) {
            const r = reel.getBoundingClientRect();
            missReel = {
              left: Math.round(r.left),
              right: Math.round(r.right),
              w: Math.round(r.width),
              ratio: r.height ? r.width / r.height : 0,
            };
          }

          const grid = document.getElementById('catalog-grid');
          const deckTop = document.querySelector('[data-hero-top]');

          return {
            overflow,
            bad,
            navIssue,
            detailPoster,
            missReel,
            catalogCols: grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').length : null,
            deckW: deckTop ? Math.round(deckTop.getBoundingClientRect().width) : null,
            deckH: deckTop ? Math.round(deckTop.getBoundingClientRect().height) : null,
          };
        });

        if (report.overflow > 1) violations.push(`${name}: overflow ${report.overflow}px`);
        if (report.bad.length) violations.push(`${name}: outside viewport ${report.bad.join(', ')}`);
        if (report.navIssue) violations.push(`${name}: ${report.navIssue}`);
        if (report.detailPoster) {
          const p = report.detailPoster;
          if (p.left < -1 || p.right > vp.w + 1) violations.push(`${name}: poster ${p.left}..${p.right} in ${vp.w}`);
          if (!p.tile || p.tile.fit !== 'contain' || Math.abs(p.tile.ratio - 380 / 562) > 0.03) {
            violations.push(`${name}: poster geometry ${JSON.stringify(p.tile)}`);
          }
        }
        if (report.missReel) {
          const m = report.missReel;
          if (m.w < 140 || Math.abs(m.ratio - 4 / 3) > 0.03) violations.push(`${name}: reel frame ${m.w}px ${m.ratio.toFixed(2)}`);
        }
        if (name === 'home' && (report.deckW ?? 0) < 100) violations.push(`home: hero deck width ${report.deckW}`);
        if (issues.length) violations.push(`${name}: ${issues.join(' | ')}`);
      }

      check(
        violations.length === 0,
        `${vp.name} (${vp.w}×${vp.h}): all pages fit, posters intact, no console errors`,
        violations.join(' | '),
      );
    });
  }

  /* ── 2. fold-cover 280 px / small phone layout ─────────────────────── */

  console.log('\nSmall phones (280–360 px)');
  await withDevice(VP['fold-cover'], async (page) => {
    await page.goto(`${BASE}/catalog/`, { waitUntil: 'domcontentloaded' });
    await settle(page);
    const wall = await page.evaluate(() => ({
      cols: getComputedStyle(document.getElementById('catalog-grid')).gridTemplateColumns.split(' ').length,
      overflow: document.documentElement.scrollWidth - innerWidth,
    }));
    check(wall.cols === 1 && wall.overflow <= 1, '280px: archive wall uses one full-width column', JSON.stringify(wall));

    await page.click('.view-switch__btn[data-catalog-view="index"]');
    await sleep(450);
    const idx = await page.evaluate(() => {
      const link = document.querySelector('#catalog-grid .card__link');
      const tile = link.querySelector('.tile');
      const meta = link.querySelector('.card__meta');
      const lr = link.getBoundingClientRect();
      const tr = tile.getBoundingClientRect();
      const mr = meta.getBoundingClientRect();
      const first = document.getElementById('catalog-grid');
      return {
        cols: getComputedStyle(link).gridTemplateColumns.split(' ').length,
        tileW: Math.round(tr.width),
        metaW: Math.round(mr.width),
        linkW: Math.round(lr.width),
        overflow: document.documentElement.scrollWidth - innerWidth,
        attr: document.documentElement.dataset.catalogView,
        gridDisplay: getComputedStyle(first).display,
      };
    });
    check(
      idx.attr === 'index' && idx.gridDisplay === 'flex' && idx.cols === 3 &&
        Math.abs(idx.tileW - 58) <= 1 && idx.metaW >= 118 && idx.overflow <= 1,
      '280px: editorial index stays readable with compact rows',
      JSON.stringify(idx),
    );
    if (SHOTS) await page.screenshot({ path: path.join(SHOT_DIR, 'fold-catalog-index.png') });

    await page.evaluate(() => window.scrollTo(0, 0));
    await openPalette(page);
    const pal = await paletteState(page);
    check(
      pal.open && pal.top >= 0 && pal.bottom <= pal.vh + 1 && pal.left >= 0 && pal.right <= pal.vw + 1 &&
        pal.resultsOverflowY === 'auto' && pal.canScroll && pal.footInside,
      '280px: palette fits the cover screen and scrolls its results',
      JSON.stringify(pal),
    );
    if (SHOTS) await page.screenshot({ path: path.join(SHOT_DIR, 'fold-palette.png') });
    await page.keyboard.press('Escape');
    await sleep(150);

    await page.goto(`${BASE}/top-picks/`, { waitUntil: 'domcontentloaded' });
    await settle(page);
    const picks = await page.evaluate(() => {
      const card = document.querySelector('.pick__link');
      const plot = card.querySelector('.pick__plot');
      const side = card.querySelector('.pick__side');
      const cr = card.getBoundingClientRect();
      const pr = plot.getBoundingClientRect();
      const sr = side.getBoundingClientRect();
      return {
        cardW: Math.round(cr.width),
        plotW: Math.round(pr.width),
        plotBelowSide: pr.top >= sr.bottom - 1 || pr.bottom <= sr.top + 1,
        plotRatio: pr.width / cr.width,
        overflow: document.documentElement.scrollWidth - innerWidth,
      };
    });
    check(
      picks.plotRatio >= 0.82 && picks.plotBelowSide && picks.overflow <= 1,
      '280px: top-pick plot spans the full card width under the poster row',
      JSON.stringify(picks),
    );
    if (SHOTS) await page.screenshot({ path: path.join(SHOT_DIR, 'fold-top-picks.png') });
  });

  await withDevice(VP['se-1'], async (page) => {
    await page.goto(`${BASE}/catalog/`, { waitUntil: 'domcontentloaded' });
    await settle(page);
    const wall = await page.evaluate(() => ({
      cols: getComputedStyle(document.getElementById('catalog-grid')).gridTemplateColumns.split(' ').length,
      overflow: document.documentElement.scrollWidth - innerWidth,
    }));
    check(wall.cols === 2 && wall.overflow <= 1, '320px: archive wall keeps a two-column poster grid', JSON.stringify(wall));

    await page.goto(`${BASE}/title/tt0141842/`, { waitUntil: 'domcontentloaded' });
    await settle(page);
    const detail = await page.evaluate(() => {
      const p = document.querySelector('.detail__poster').getBoundingClientRect();
      const t = document.querySelector('.detail__poster .tile');
      const tr = t.getBoundingClientRect();
      const m = document.querySelector('.detail__main').getBoundingClientRect();
      const img = t.querySelector('.tile__poster');
      return {
        vw: innerWidth,
        left: Math.round(p.left),
        right: Math.round(p.right),
        posterW: Math.round(p.width),
        tileH: Math.round(tr.height),
        radius: getComputedStyle(t).borderRadius,
        mainLeft: Math.round(m.left),
        gap: Math.round(m.top - p.bottom),
        fit: getComputedStyle(img).objectFit,
        gridCols: getComputedStyle(document.querySelector('.detail__grid')).gridTemplateColumns.split(' ').length,
        overflow: document.documentElement.scrollWidth - innerWidth,
      };
    });
    check(
      detail.left === 0 && detail.right === detail.vw && detail.posterW === detail.vw &&
        Math.abs(detail.tileH - detail.vw * (562 / 380)) <= 2 && detail.radius === '0px' &&
        detail.gridCols === 1 && detail.mainLeft >= 18 && detail.gap >= 20 &&
        detail.fit === 'contain' && detail.overflow <= 1,
      '320×568: detail poster is a full-bleed uncropped hero above the facts',
      JSON.stringify(detail),
    );
    if (SHOTS) {
      await page.evaluate(() => window.scrollTo(0, 0));
      await sleep(120);
      await page.screenshot({ path: path.join(SHOT_DIR, 'se-detail-poster.png') });
    }
  });

  /* ── 3. landscape phones ───────────────────────────────────────────── */

  console.log('\nLandscape phones');
  for (const vpName of ['phone-land-568', 'phone-land-667', 'phone-land-740', 'phone-land-844', 'phone-land-932']) {
    const vp = VP[vpName];
    await withDevice(vp, async (page) => {
      await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
      await settle(page);
      await openPalette(page);
      const pal = await paletteState(page);
      check(
        pal.open && pal.top >= 0 && pal.bottom <= pal.vh + 1 && pal.left >= 0 && pal.right <= pal.vw + 1 &&
          pal.resultsH >= 60 && pal.resultsOverflowY === 'auto' &&
          pal.canScroll && pal.footInside && pal.footTopInside,
        `${vpName} (${vp.w}×${vp.h}): palette fits vertically and scrolls results`,
        JSON.stringify(pal),
      );
      if (SHOTS && ['phone-land-667', 'phone-land-844'].includes(vpName)) {
        await page.screenshot({ path: path.join(SHOT_DIR, `${vpName}-palette.png`) });
      }
      await page.keyboard.press('Escape');
      await sleep(160);

      const menu = await openMenu(page);
      if (vp.w <= 880) {
        check(
          !!menu && menu.open && menu.badLinks === 0 &&
            /(auto|scroll)/.test(menu.overflowY) &&
            menu.footBottomAfterScroll <= menu.vh + 1 &&
            (menu.scrollH <= menu.clientH + 1 || menu.overflowY !== 'visible'),
          `${vpName}: mobile menu is reachable and never clipped`,
          JSON.stringify(menu),
        );
        if (SHOTS && ['phone-land-667', 'phone-land-844'].includes(vpName)) {
          await page.evaluate(() => {
            const m = document.getElementById('mobile-menu');
            if (m) m.scrollTop = 0;
          });
          await page.screenshot({ path: path.join(SHOT_DIR, `${vpName}-menu.png`) });
        }
      } else {
        const desktopNav = await page.evaluate(() => ({
          burgerHidden: getComputedStyle(document.querySelector('[data-menu-toggle]')).display === 'none',
          linksShown: getComputedStyle(document.querySelector('.nav__links')).display !== 'none',
        }));
        check(
          menu === null && desktopNav.burgerHidden && desktopNav.linksShown,
          `${vpName}: desktop nav takes over above 880px (no mobile menu needed)`,
          JSON.stringify(desktopNav),
        );
      }
    });
  }

  await withDevice(VP['phone-land-568'], async (page) => {
    await page.goto(`${BASE}/title/tt0141842/`, { waitUntil: 'domcontentloaded' });
    await settle(page);
    const detail = await page.evaluate(() => {
      const g = document.querySelector('.detail__grid');
      const p = document.querySelector('.detail__poster').getBoundingClientRect();
      const t = document.querySelector('.detail__poster .tile');
      const tr = t.getBoundingClientRect();
      const m = document.querySelector('.detail__main').getBoundingClientRect();
      const img = t.querySelector('.tile__poster');
      return {
        vw: innerWidth,
        cols: getComputedStyle(g).gridTemplateColumns.split(' ').length,
        posterW: Math.round(p.width),
        posterH: Math.round(tr.height),
        left: Math.round(p.left),
        right: Math.round(p.right),
        radius: getComputedStyle(t).borderRadius,
        mainLeft: Math.round(m.left),
        mainTop: Math.round(m.top),
        posterTop: Math.round(p.top),
        posterBottom: Math.round(p.bottom),
        fit: getComputedStyle(img).objectFit,
        ratio: tr.width / tr.height,
        overflow: document.documentElement.scrollWidth - innerWidth,
      };
    });
    check(
      detail.cols === 2 && detail.left > 0 && detail.right <= detail.vw - 20 &&
        detail.posterW >= 175 && detail.posterW <= 220 &&
        Math.abs(detail.ratio - 380 / 562) <= 0.03 && detail.radius !== '0px' &&
        detail.fit === 'contain' && detail.mainLeft > detail.right &&
        Math.abs(detail.mainTop - detail.posterTop) <= 30 && detail.overflow <= 1,
      '568×320 landscape: detail uses a compact poster beside the facts',
      JSON.stringify(detail),
    );
    if (SHOTS) await page.screenshot({ path: path.join(SHOT_DIR, 'land568-detail.png') });

    await page.goto(`${BASE}/this-reel-does-not-exist/`, { waitUntil: 'domcontentloaded' });
    await settle(page);
    const reel = await page.evaluate(() => {
      const card = document.querySelector('.missing-reel');
      const frame = document.querySelector('.missing-reel__frame');
      const cr = card.getBoundingClientRect();
      const fr = frame.getBoundingClientRect();
      return {
        vw: innerWidth,
        left: Math.round(cr.left),
        right: Math.round(cr.right),
        w: Math.round(cr.width),
        frameRatio: fr.width / fr.height,
        overflow: document.documentElement.scrollWidth - innerWidth,
      };
    });
    check(
      reel.left >= 18 && reel.right <= reel.vw - 18 && reel.w <= 420 &&
        Math.abs(reel.frameRatio - 4 / 3) <= 0.03 && reel.overflow <= 1,
      '568×320: missing-reel projector stays a calm 4:3 card',
      JSON.stringify(reel),
    );
  });

  await withDevice(VP['phone-land-667'], async (page) => {
    await page.goto(`${BASE}/title/tt0141842/`, { waitUntil: 'domcontentloaded' });
    await settle(page);
    const detail = await page.evaluate(() => {
      const g = document.querySelector('.detail__grid');
      const p = document.querySelector('.detail__poster').getBoundingClientRect();
      const tr = document.querySelector('.detail__poster .tile').getBoundingClientRect();
      const m = document.querySelector('.detail__main').getBoundingClientRect();
      return {
        cols: getComputedStyle(g).gridTemplateColumns.split(' ').length,
        posterW: Math.round(p.width),
        left: Math.round(p.left),
        mainLeft: Math.round(m.left),
        posterRight: Math.round(p.right),
        sideBySide: m.top < p.bottom - 50,
        ratio: tr.width / tr.height,
        overflow: document.documentElement.scrollWidth - innerWidth,
      };
    });
    check(
      detail.cols === 2 && detail.posterW <= 225 && detail.left >= 20 &&
        detail.mainLeft > detail.posterRight && detail.sideBySide &&
        Math.abs(detail.ratio - 380 / 562) <= 0.03 && detail.overflow <= 1,
      '667×375 landscape: detail poster is a two-column card, not a full-bleed sheet',
      JSON.stringify(detail),
    );
    if (SHOTS) {
      await page.evaluate(() => window.scrollTo(0, 0));
      await sleep(100);
      await page.screenshot({ path: path.join(SHOT_DIR, 'land667-detail.png') });
    }

    await page.goto(`${BASE}/top-picks/`, { waitUntil: 'domcontentloaded' });
    await settle(page);
    const pick = await page.evaluate(() => {
      const card = document.querySelector('.pick__link');
      const plot = card.querySelector('.pick__plot');
      const title = card.querySelector('.pick__title').getBoundingClientRect();
      const tile = card.querySelector('.pick__tile').getBoundingClientRect();
      const cr = card.getBoundingClientRect();
      const pr = plot.getBoundingClientRect();
      return {
        plotRatio: pr.width / cr.width,
        tileTitleBeside: title.left > tile.right - 1 && title.top < tile.bottom + 1,
      };
    });
    check(
      pick.plotRatio >= 0.82 && pick.tileTitleBeside,
      '667×375: top-picks rows place plot full-width below the poster/heading row',
      JSON.stringify(pick),
    );
  });

  /* ── 4. tablets and foldables ──────────────────────────────────────── */

  console.log('\nTablets & foldables');
  await withDevice(VP['ipad'], async (page) => {
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
    await settle(page);
    const hero = await page.evaluate(() => {
      const inner = document.querySelector('.hero__inner').getBoundingClientRect();
      const feature = document.querySelector('.hero__feature').getBoundingClientRect();
      const grid = getComputedStyle(document.querySelector('.hero__inner')).gridTemplateColumns.split(' ').length;
      return {
        grid,
        innerLeft: Math.round(inner.left),
        innerRight: Math.round(inner.right),
        innerMid: Math.round(inner.left + inner.width / 2),
        featureLeft: Math.round(feature.left),
        featureRight: Math.round(feature.right),
        featureW: Math.round(feature.width),
        overflow: document.documentElement.scrollWidth - innerWidth,
      };
    });
    check(
      hero.grid === 2 && hero.featureLeft > hero.innerMid && hero.featureRight <= hero.innerRight + 1 &&
        hero.featureW >= 240 && hero.overflow <= 1,
      '768×1024: home hero keeps copy left and deck right',
      JSON.stringify(hero),
    );
    if (SHOTS) await page.screenshot({ path: path.join(SHOT_DIR, 'ipad-home.png') });

    await page.goto(`${BASE}/title/tt0141842/`, { waitUntil: 'domcontentloaded' });
    await settle(page);
    const detail = await page.evaluate(() => {
      const g = document.querySelector('.detail__grid');
      const p = document.querySelector('.detail__poster').getBoundingClientRect();
      const t = document.querySelector('.detail__poster .tile');
      const tr = t.getBoundingClientRect();
      const m = document.querySelector('.detail__main').getBoundingClientRect();
      return {
        cols: getComputedStyle(g).gridTemplateColumns.split(' ').length,
        posterW: Math.round(p.width),
        posterLeft: Math.round(p.left),
        posterRight: Math.round(p.right),
        tileH: Math.round(tr.height),
        radius: getComputedStyle(t).borderRadius,
        mainLeft: Math.round(m.left),
        mainTop: Math.round(m.top),
        posterTop: Math.round(p.top),
        mainW: Math.round(m.width),
        overflow: document.documentElement.scrollWidth - innerWidth,
      };
    });
    check(
      detail.cols === 2 && detail.posterLeft > 0 && detail.posterW >= 210 && detail.posterW <= 250 &&
        detail.radius !== '0px' && detail.mainLeft > detail.posterRight &&
        Math.abs(detail.mainTop - detail.posterTop) <= 30 && detail.mainW >= 400 &&
        Math.abs(detail.posterW / detail.tileH - 380 / 562) <= 0.03 && detail.overflow <= 1,
      '768×1024: detail sits in two balanced columns with a card poster',
      JSON.stringify(detail),
    );
    if (SHOTS) await page.screenshot({ path: path.join(SHOT_DIR, 'ipad-detail.png') });

    await page.goto(`${BASE}/catalog/`, { waitUntil: 'domcontentloaded' });
    await settle(page);
    const catalog = await page.evaluate(() => ({
      cols: getComputedStyle(document.getElementById('catalog-grid')).gridTemplateColumns.split(' ').length,
      overflow: document.documentElement.scrollWidth - innerWidth,
    }));
    check(catalog.cols === 3 && catalog.overflow <= 1, '768×1024: archive wall uses three columns', JSON.stringify(catalog));

    await page.goto(`${BASE}/this-reel-does-not-exist/`, { waitUntil: 'domcontentloaded' });
    await settle(page);
    const reel = await page.evaluate(() => {
      const card = document.querySelector('.missing-reel').getBoundingClientRect();
      const frame = document.querySelector('.missing-reel__frame').getBoundingClientRect();
      return {
        vw: innerWidth,
        w: Math.round(card.width),
        left: Math.round(card.left),
        centerDelta: Math.abs(card.left + card.width / 2 - innerWidth / 2),
        ratio: frame.width / frame.height,
      };
    });
    check(
      reel.w >= 390 && reel.w <= 420 && reel.centerDelta <= 2 &&
        Math.abs(reel.ratio - 4 / 3) <= 0.03,
      '768×1024: missing-reel projector is enlarged and centred when stacked',
      JSON.stringify(reel),
    );
    if (SHOTS) {
      await page.evaluate(() => window.scrollTo(0, 0));
      await sleep(100);
      await page.screenshot({ path: path.join(SHOT_DIR, 'ipad-404.png') });
    }
  });

  await withDevice(VP['ipad-mini'], async (page) => {
    await page.goto(`${BASE}/title/tt0141842/`, { waitUntil: 'domcontentloaded' });
    await settle(page);
    const detail = await page.evaluate(() => {
      const p = document.querySelector('.detail__poster').getBoundingClientRect();
      const m = document.querySelector('.detail__main').getBoundingClientRect();
      return {
        cols: getComputedStyle(document.querySelector('.detail__grid')).gridTemplateColumns.split(' ').length,
        posterLeft: Math.round(p.left),
        posterW: Math.round(p.width),
        mainLeft: Math.round(m.left),
        posterRight: Math.round(p.right),
        overflow: document.documentElement.scrollWidth - innerWidth,
      };
    });
    check(
      detail.cols === 2 && detail.posterLeft > 0 && detail.posterW >= 200 && detail.posterW <= 240 &&
        detail.mainLeft > detail.posterRight && detail.overflow <= 1,
      '744×1133 iPad mini: detail keeps the side-by-side two-column layout',
      JSON.stringify(detail),
    );
  });

  await withDevice(VP['fold-open'], async (page) => {
    await page.goto(`${BASE}/title/tt0141842/`, { waitUntil: 'domcontentloaded' });
    await settle(page);
    const detail = await page.evaluate(() => {
      const p = document.querySelector('.detail__poster').getBoundingClientRect();
      const m = document.querySelector('.detail__main').getBoundingClientRect();
      const heroCols = getComputedStyle(document.querySelector('.detail__grid')).gridTemplateColumns.split(' ').length;
      return {
        cols: heroCols,
        posterW: Math.round(p.width),
        mainLeft: Math.round(m.left),
        posterRight: Math.round(p.right),
        overflow: document.documentElement.scrollWidth - innerWidth,
      };
    });
    check(
      detail.cols === 2 && detail.posterW >= 195 && detail.posterW <= 240 &&
        detail.mainLeft > detail.posterRight && detail.overflow <= 1,
      '717×512 unfolded foldable: detail poster and facts share one row',
      JSON.stringify(detail),
    );
  });

  /* ── 5. breakpoint edges + desktop / ultrawide ─────────────────────── */

  console.log('\nBreakpoints, desktop & ultrawide');
  await withDevice(VP['bp-559'], async (page) => {
    await page.goto(`${BASE}/title/tt0141842/`, { waitUntil: 'domcontentloaded' });
    await settle(page);
    const info = await page.evaluate(() => {
      const p = document.querySelector('.detail__poster').getBoundingClientRect();
      return {
        vw: innerWidth,
        cols: getComputedStyle(document.querySelector('.detail__grid')).gridTemplateColumns.split(' ').length,
        left: Math.round(p.left),
        right: Math.round(p.right),
        overflow: document.documentElement.scrollWidth - innerWidth,
      };
    });
    check(info.cols === 1 && info.left === 0 && info.right === info.vw && info.overflow <= 1, '559px edge: portrait phone still gets the full-bleed poster', JSON.stringify(info));
  });
  await withDevice(VP['bp-560'], async (page) => {
    await page.goto(`${BASE}/title/tt0141842/`, { waitUntil: 'domcontentloaded' });
    await settle(page);
    const info = await page.evaluate(() => {
      const p = document.querySelector('.detail__poster').getBoundingClientRect();
      const m = document.querySelector('.detail__main').getBoundingClientRect();
      return {
        vw: innerWidth,
        cols: getComputedStyle(document.querySelector('.detail__grid')).gridTemplateColumns.split(' ').length,
        posterW: Math.round(p.width),
        left: Math.round(p.left),
        mainLeft: Math.round(m.left),
        posterRight: Math.round(p.right),
        overflow: document.documentElement.scrollWidth - innerWidth,
      };
    });
    check(
      info.cols === 2 && info.left > 0 && info.posterW >= 188 && info.mainLeft > info.posterRight && info.overflow <= 1,
      '560px edge: detail switches cleanly to two columns',
      JSON.stringify(info),
    );
  });
  await withDevice(VP['ipad-land'], async (page) => {
    await page.goto(`${BASE}/title/1461490/`, { waitUntil: 'domcontentloaded' });
    await settle(page);
    const info = await page.evaluate(() => {
      const links = getComputedStyle(document.querySelector('.nav__links')).display;
      const burger = getComputedStyle(document.querySelector('[data-menu-toggle]')).display;
      const rail = document.querySelector('.detail__notes-rail');
      const layout = document.querySelector('[data-note-layout]');
      const progress = document.querySelector('[data-note-progress]');
      return {
        links,
        burger,
        cols: getComputedStyle(document.querySelector('.detail__grid')).gridTemplateColumns.split(' ').length,
        longNote: layout.classList.contains('is-long'),
        railPos: getComputedStyle(rail).position,
        progressVisible: !progress.hidden,
        overflow: document.documentElement.scrollWidth - innerWidth,
      };
    });
    check(
      info.links !== 'none' && info.burger === 'none' && info.cols === 2 &&
        info.longNote && info.railPos === 'sticky' && info.progressVisible && info.overflow <= 1,
      '1024×768: desktop nav, two-column detail and sticky note rail all switch on',
      JSON.stringify(info),
    );
    if (SHOTS) await page.screenshot({ path: path.join(SHOT_DIR, 'ipad-land-detail.png') });
  });

  await withDevice(VP['ultrawide-3440'], async (page) => {
    await page.goto(`${BASE}/catalog/`, { waitUntil: 'domcontentloaded' });
    await settle(page);
    const info = await page.evaluate(() => {
      const grid = document.getElementById('catalog-grid').getBoundingClientRect();
      return {
        vw: innerWidth,
        cols: getComputedStyle(document.getElementById('catalog-grid')).gridTemplateColumns.split(' ').length,
        gridW: Math.round(grid.width),
        gridLeft: Math.round(grid.left),
        gridCenterDelta: Math.abs(grid.left + grid.width / 2 - innerWidth / 2),
        overflow: document.documentElement.scrollWidth - innerWidth,
      };
    });
    check(
      info.cols === 4 && info.gridW <= 1241 && info.gridCenterDelta <= 2 && info.overflow <= 1,
      '3440×1440 ultrawide: content stays in the centred 1240px measure with four columns',
      JSON.stringify(info),
    );
    await openPalette(page);
    const pal = await paletteState(page);
    check(
      pal.open && pal.top >= 0 && pal.bottom <= pal.vh + 1 && Math.abs(pal.left + pal.right - pal.vw) <= 2,
      '3440×1440: palette stays centred and fully on-screen',
      JSON.stringify(pal),
    );
  });

  await withDevice(VP['fhd-1920'], async (page) => {
    await page.goto(`${BASE}/title/1461490/`, { waitUntil: 'domcontentloaded' });
    await settle(page);
    const info = await page.evaluate(() => {
      const rail = document.querySelector('.detail__notes-rail');
      const progress = document.querySelector('[data-note-progress]');
      const layout = document.querySelector('[data-note-layout]');
      return {
        longNote: layout.classList.contains('is-long'),
        railPos: getComputedStyle(rail).position,
        progressVisible: !progress.hidden,
        railW: Math.round(rail.getBoundingClientRect().width),
      };
    });
    check(
      info.longNote && info.railPos === 'sticky' && info.progressVisible && info.railW >= 190 && info.railW <= 229,
      '1920×1080: long-note rail and reading progress remain intact',
      JSON.stringify(info),
    );
  });

  /* ── summary ───────────────────────────────────────────────────────── */

  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} responsive checks passed`);
  if (SHOTS) console.log(`Screenshots → ${SHOT_DIR}`);
  if (failed.length) {
    console.log(`\n${failed.length} FAILED:`);
    for (const f of failed) console.log(`  ✗ ${f.name}${f.detail ? ` — ${f.detail}` : ''}`);
    process.exitCode = 1;
  }
} finally {
  await browser.close();
}
