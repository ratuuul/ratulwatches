/**
 * Home hero poster deck.
 *
 * The newest addition starts on top of a fanned stack of recent posters.
 * After that, the deck periodically "flicks": a random film or series from
 * the vault is flicked onto the top of the stack while a WebGL light sweep
 * crosses the card. The cursor adds only a small soft glow around itself.
 *
 * The stack itself is plain DOM: without JS, without WebGL, or with reduced
 * motion the initial latest-first deck stays complete and static.
 */

import { gsap } from 'gsap';
import { readMediaIndex } from './index-data';
import type { ClientMediaItem } from '../lib/types';

const INITIAL_SWEEP_DELAY = 1400;
const SWEEP_DURATION = 1150;
const SWEEP_AFTER_ENTER = 2200;

const FIRST_FLICK_MIN = 4700;
const FIRST_FLICK_MAX = 6200;
const FLICK_MIN_GAP = 4800;
const FLICK_MAX_GAP = 7400;
const FLICK_SWAP_AT = 0.42;
const FLICK_OUT_DURATION = 0.42;
const FLICK_IN_DURATION = 0.7;

const VERT = `
attribute vec2 aPos;
void main() {
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

const FRAG = `
precision mediump float;

uniform vec2 uRes;
uniform float uTime;
uniform vec2 uPointer;
uniform float uPointerAmt;
uniform float uSweep;
uniform float uSweepAmt;
uniform vec4 uCard;
uniform float uRadius;
uniform float uTheme;
uniform float uDpr;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float sdRoundBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
}

vec3 violetRamp(float t) {
  vec3 deep = vec3(0.545, 0.361, 0.965);
  vec3 mid = vec3(0.663, 0.565, 0.985);
  vec3 pale = vec3(0.914, 0.895, 1.0);
  return mix(mix(deep, mid, smoothstep(0.0, 0.5, t)), pale, smoothstep(0.5, 1.0, t));
}

void main() {
  vec2 frag = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  vec2 halfSize = uCard.zw * 0.5;
  vec2 cardMid = uCard.xy + halfSize;
  float radius = min(uRadius, min(halfSize.x, halfSize.y));
  float sd = sdRoundBox(frag - cardMid, halfSize, radius);
  float inside = 1.0 - smoothstep(-uDpr, uDpr, sd);

  vec2 q = (frag - uCard.xy) / uCard.zw;
  vec3 light = vec3(0.0);

  // Automatic light sweep: a soft core, violet bloom and two cool fringe bands.
  float t = dot(q, vec2(0.82, 0.57)) / 1.39;
  float c = mix(-0.30, 1.30, uSweep);
  float d = t - c;
  float core = exp(-(d * d) / 0.0032);
  float soft = exp(-(d * d) / 0.024);
  float wide = exp(-(d * d) / 0.120);
  float fringeV = d - 0.070;
  float fringeM = d + 0.060;
  vec3 sweepCol = vec3(0.97, 0.96, 1.0) * core * 0.38
                + violetRamp(0.45) * soft * 0.32
                + violetRamp(0.72) * wide * 0.14
                + vec3(0.58, 0.42, 0.99) * exp(-(fringeV * fringeV) / 0.020) * 0.20
                + vec3(0.62, 0.90, 0.80) * exp(-(fringeM * fringeM) / 0.016) * 0.05;
  light += sweepCol * uSweepAmt * inside;

  // Faint film flicker + grain, inside the card only.
  float flicker = 0.55 + 0.45 * sin(uTime * 5.7) * sin(uTime * 2.3 + 0.8);
  vec2 grainCell = floor((frag / uDpr) * 0.9);
  float grain = hash21(grainCell + floor(uTime * 18.0) * vec2(7.13, 3.71)) - 0.5;
  light += (vec3(0.80, 0.74, 1.0) * (0.014 + 0.016 * flicker) + vec3(grain) * 0.028) * inside;

  // Soft violet aura hugging the card edge, strongest while the sweep passes.
  float outside = 1.0 - inside;
  float edgeDist = max(sd, 0.0) / uDpr;
  float aura = exp(-edgeDist / 20.0) * outside;
  float themeDim = mix(1.0, 0.4, uTheme);
  light += violetRamp(0.35) * aura * (0.055 + uSweepAmt * 0.20) * themeDim;

  // Cursor glow: a compact soft light at the pointer, nothing card-wide.
  vec2 gp = (frag - uPointer) / (uDpr * 42.0);
  float gd = dot(gp, gp);
  float glow = exp(-gd * 1.7);
  float hot = exp(-gd * 8.0);
  vec3 glowCol = mix(violetRamp(0.42), vec3(0.95, 0.93, 1.0), hot * 0.8);
  light += glowCol * (glow * 0.26 + hot * 0.22) * uPointerAmt;

  // Fade toward the canvas bounds so the aura never ends in a hard box.
  vec2 edge = min(frag, uRes - frag) / (uDpr * 14.0);
  light *= smoothstep(0.0, 1.0, min(edge.x, edge.y));

  light = clamp(light, 0.0, 1.0);
  float alpha = clamp(max(light.r, max(light.g, light.b)), 0.0, 1.0);
  gl_FragColor = vec4(light, alpha);
}
`;

interface GlState {
  program: WebGLProgram;
  buffer: WebGLBuffer;
  u: {
    res: WebGLUniformLocation | null;
    time: WebGLUniformLocation | null;
    pointer: WebGLUniformLocation | null;
    pointerAmt: WebGLUniformLocation | null;
    sweep: WebGLUniformLocation | null;
    sweepAmt: WebGLUniformLocation | null;
    card: WebGLUniformLocation | null;
    radius: WebGLUniformLocation | null;
    theme: WebGLUniformLocation | null;
    dpr: WebGLUniformLocation | null;
  };
}

function compile(gl: WebGLRenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function createGlState(gl: WebGLRenderingContext): GlState | null {
  const vs = compile(gl, gl.VERTEX_SHADER, VERT);
  const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG);
  if (!vs || !fs) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    return null;
  }
  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return null;
  }
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  const buffer = gl.createBuffer();
  if (!buffer) {
    gl.deleteProgram(program);
    return null;
  }
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const aPos = gl.getAttribLocation(program, 'aPos');
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
  gl.disable(gl.DEPTH_TEST);
  gl.disable(gl.BLEND);
  return {
    program,
    buffer,
    u: {
      res: gl.getUniformLocation(program, 'uRes'),
      time: gl.getUniformLocation(program, 'uTime'),
      pointer: gl.getUniformLocation(program, 'uPointer'),
      pointerAmt: gl.getUniformLocation(program, 'uPointerAmt'),
      sweep: gl.getUniformLocation(program, 'uSweep'),
      sweepAmt: gl.getUniformLocation(program, 'uSweepAmt'),
      card: gl.getUniformLocation(program, 'uCard'),
      radius: gl.getUniformLocation(program, 'uRadius'),
      theme: gl.getUniformLocation(program, 'uTheme'),
      dpr: gl.getUniformLocation(program, 'uDpr'),
    },
  };
}

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));
const smoothstep = (edge0: number, edge1: number, x: number): number => {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
};
const easeInOutCubic = (t: number): number =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const randRange = (min: number, max: number): number => min + Math.random() * (max - min);

function randomItem<T>(items: T[]): T {
  const values = new Uint32Array(1);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(values);
  else values[0] = Math.floor(Math.random() * 0xffffffff);
  return items[values[0] % items.length];
}

function formatDuration(minutes: number | null): string {
  if (!minutes) return '—';
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

function formatRating(value: number | null): string {
  if (value === null || Number.isNaN(value)) return '—';
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function ratingTone(value: number | null): 'high' | 'mid' | 'low' | 'none' {
  if (value === null || Number.isNaN(value)) return 'none';
  if (value >= 8.5) return 'high';
  if (value >= 8) return 'mid';
  return 'low';
}

export function initHeroDeck(): void {
  const deck = document.querySelector<HTMLElement>('[data-hero-deck]');
  const top = deck?.querySelector<HTMLAnchorElement>('[data-hero-top]');
  const canvas = deck?.querySelector<HTMLCanvasElement>('[data-hero-deck-fx]');
  if (!deck || !top || !canvas) return;

  const topTile = top.querySelector<HTMLElement>('.tile');
  if (!topTile) return;
  const backEls = Array.from(deck.querySelectorAll<HTMLElement>('[data-hero-back]'));
  const backTiles = backEls
    .map((el) => el.querySelector<HTMLElement>('.tile'))
    .filter((el): el is HTMLElement => !!el);
  const cap = document.querySelector<HTMLElement>('.hero__feature-cap');
  const capKicker = cap?.querySelector<HTMLElement>('.hero__feature-kicker') ?? null;
  const capTitle = cap?.querySelector<HTMLElement>('.hero__feature-title') ?? null;
  const capRating = cap?.querySelector<HTMLElement>('.rating') ?? null;
  const capSub = cap?.querySelector<HTMLElement>('.hero__feature-sub') ?? null;

  const media = readMediaIndex();
  const byId = new Map(media.map((item) => [item.id, item]));
  const initialIds = [top.dataset.id ?? '', ...backEls.map((el) => el.dataset.id ?? '')];
  let visible = initialIds
    .map((id) => (id ? byId.get(id) : undefined))
    .filter((item): item is ClientMediaItem => !!item);

  /* ── deck content painting ───────────────────────────────────────────── */

  const paintTile = (tile: HTMLElement, item: ClientMediaItem, eager: boolean) => {
    tile.className = `tile tile--${item.type}`;
    tile.replaceChildren();
    if (item.poster) {
      const img = document.createElement('img');
      img.className = 'tile__poster';
      img.src = item.poster;
      img.alt = `${item.title} poster`;
      img.width = 380;
      img.height = 562;
      img.loading = eager ? 'eager' : 'lazy';
      img.decoding = 'async';
      img.draggable = false;
      if (eager) img.setAttribute('fetchpriority', 'high');
      tile.appendChild(img);
    } else {
      const missing = document.createElement('div');
      missing.className = 'tile__missing';
      missing.setAttribute('role', 'img');
      missing.setAttribute('aria-label', `${item.title} — no poster`);
      const span = document.createElement('span');
      span.textContent = 'No poster';
      missing.appendChild(span);
      tile.appendChild(missing);
    }
  };

  const paintCaption = (item: ClientMediaItem, latest: boolean) => {
    const rating = formatRating(item.onlineRating);
    top.setAttribute('href', item.href);
    top.dataset.id = item.id;
    top.setAttribute(
      'aria-label',
      `${item.title} — ${latest ? 'latest in the vault' : 'on top of the deck'}`,
    );
    if (capKicker) capKicker.textContent = latest ? 'Latest in the vault' : 'On top of the deck';
    if (capTitle) capTitle.textContent = item.title;
    if (capSub) {
      const type = item.type === 'movie' ? 'Film' : 'Series';
      capSub.textContent = `${type} · ${item.year} · ${formatDuration(item.duration)}`;
    }
    if (capRating) {
      capRating.className = `rating rating--${ratingTone(item.onlineRating)}`;
      capRating.textContent = rating;
      capRating.setAttribute('title', `IMDb ${rating} / 10`);
      capRating.setAttribute('aria-label', `IMDb rating ${rating} out of 10`);
    }
  };

  const applyDeck = (next: ClientMediaItem[]) => {
    visible = next;
    const [lead, ...rest] = next;
    paintTile(topTile, lead, true);
    paintCaption(lead, false);
    backEls.forEach((backEl, index) => {
      const tile = backEl.querySelector<HTMLElement>('.tile');
      const item = rest[index];
      if (!tile || !item) {
        backEl.hidden = true;
        backEl.dataset.id = '';
        return;
      }
      backEl.hidden = false;
      const changed = backEl.dataset.id !== item.id;
      backEl.dataset.id = item.id;
      if (tile && changed) paintTile(tile, item, false);
    });
  };

  const preloadPoster = (item: ClientMediaItem): Promise<void> => {
    if (!item.poster) return Promise.resolve();
    return new Promise((resolve) => {
      let settled = false;
      let timer = 0;
      const finish = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        resolve();
      };
      timer = window.setTimeout(finish, 700);
      const img = new Image();
      let loaded = false;
      const ready = () => {
        if (loaded) return;
        loaded = true;
        if (typeof img.decode === 'function') img.decode().catch(() => {}).then(finish);
        else finish();
      };
      img.onload = ready;
      img.onerror = finish;
      img.src = item.poster;
      if (img.complete) {
        if (img.naturalWidth > 0) ready();
        else finish();
      }
    });
  };

  const nextDeck = (): ClientMediaItem[] | null => {
    if (media.length < 2 || !visible.length) return null;
    const activeIds = new Set(visible.map((item) => item.id));
    let pool = media.filter((item) => !activeIds.has(item.id));
    if (!pool.length) pool = media.filter((item) => item.id !== visible[0]?.id);
    if (!pool.length) return null;

    const lead = randomItem(pool);
    const seen = new Set([lead.id]);
    const next: ClientMediaItem[] = [lead];
    // The outgoing top card leaves the deck; the cards fanned behind it stay
    // in place, so it never ghosts back underneath the incoming card.
    for (const item of visible.slice(1)) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      next.push(item);
      if (next.length === 4) break;
    }
    for (const item of media) {
      if (next.length >= 4) break;
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      next.push(item);
    }
    return next;
  };

  /* ── flick cycle (GSAP timeline + random scheduling) ─────────────────── */

  const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  let enabled = !motionQuery.matches;
  let onScreen = true;
  let cycleTimer = 0;
  let preloadToken = 0;
  let preloading = false;
  let firstFlick = true;
  let timeline: gsap.core.Timeline | null = null;
  let lightSweep: () => void = () => {};

  const movingEls = (): HTMLElement[] => [top, ...backTiles, ...(cap ? [cap] : [])];

  const settleFlick = () => {
    if (timeline) {
      timeline.kill();
      timeline = null;
    }
    deck.classList.remove('is-flicking');
    gsap.set(movingEls(), { clearProps: 'all' });
  };

  const scheduleNextFlick = () => {
    if (cycleTimer) {
      window.clearTimeout(cycleTimer);
      cycleTimer = 0;
    }
    if (!enabled || !onScreen || document.hidden || timeline || preloading) return;
    if (media.length < 2 || !visible.length) return;
    const min = firstFlick ? FIRST_FLICK_MIN : FLICK_MIN_GAP;
    const max = firstFlick ? FIRST_FLICK_MAX : FLICK_MAX_GAP;
    firstFlick = false;
    cycleTimer = window.setTimeout(() => {
      cycleTimer = 0;
      requestFlick();
    }, randRange(min, max));
  };

  const startFlick = (next: ClientMediaItem[]) => {
    lightSweep();
    deck.classList.add('is-flicking');
    timeline = gsap.timeline({ onComplete: finishFlick });
    timeline.to(
      top,
      { y: -28, x: 26, rotate: 5, opacity: 0, duration: FLICK_OUT_DURATION, ease: 'power2.in' },
      0,
    );
    if (backTiles.length) {
      timeline.to(
        backTiles,
        { y: 8, scale: 0.96, opacity: 0.5, duration: 0.34, stagger: 0.025, ease: 'power2.in' },
        0,
      );
    }
    if (cap) timeline.to(cap, { opacity: 0, y: 5, duration: 0.2, ease: 'power1.out' }, 0.14);
    timeline.call(
      () => {
        gsap.set(top, { clearProps: 'all' });
        applyDeck(next);
        gsap.set(top, {
          y: 26,
          x: -8,
          rotate: -3,
          scale: 0.9,
          opacity: 1,
          transformOrigin: '50% 70%',
        });
      },
      null,
      FLICK_SWAP_AT,
    );
    timeline.to(
      top,
      { y: 0, x: 0, rotate: 0, scale: 1, duration: FLICK_IN_DURATION, ease: 'expo.out' },
      FLICK_SWAP_AT,
    );
    if (backTiles.length) {
      timeline.to(
        backTiles,
        { y: 0, scale: 1, opacity: 1, duration: 0.7, stagger: 0.045, ease: 'expo.out' },
        FLICK_SWAP_AT + 0.1,
      );
    }
    if (cap) {
      timeline.to(
        cap,
        { opacity: 1, y: 0, duration: 0.42, ease: 'power2.out' },
        FLICK_SWAP_AT + 0.1,
      );
    }
  };

  function finishFlick() {
    timeline = null;
    deck.classList.remove('is-flicking');
    gsap.set(movingEls(), { clearProps: 'all' });
    scheduleNextFlick();
  }

  function requestFlick() {
    if (!enabled || timeline || preloading || !onScreen || document.hidden) return;
    const next = nextDeck();
    if (!next) {
      scheduleNextFlick();
      return;
    }
    const token = ++preloadToken;
    preloading = true;
    preloadPoster(next[0]).then(() => {
      if (token === preloadToken) preloading = false;
      if (!enabled || token !== preloadToken || timeline) return;
      if (!onScreen || document.hidden) {
        scheduleNextFlick();
        return;
      }
      startFlick(next);
    });
  }

  /* ── WebGL light pass (optional — the deck still flicks without it) ──── */

  let gl: WebGLRenderingContext | null = null;
  let glState: GlState | null = null;
  try {
    const raw = canvas.getContext('webgl', {
      alpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: true,
      preserveDrawingBuffer: false,
      powerPreference: 'low-power',
    });
    gl = raw ? (raw as WebGLRenderingContext) : null;
    glState = gl ? createGlState(gl) : null;
  } catch {
    gl = null;
    glState = null;
  }
  if (!gl || !glState) {
    gl = null;
    glState = null;
    canvas.hidden = true;
  }

  let glRunning = false;
  let raf = 0;
  let lastFrame = 0;
  let lastRender = 0;
  let elapsed = 0;
  let sweepStart = -1;
  let lastSweepEnd = -Infinity;
  let initialSweepDone = false;

  let viewW = 1;
  let viewH = 1;
  let dpr = 1;
  const card = { x: 0, y: 0, w: 1, h: 1, r: 12 };
  const pointer = { x: 0, y: 0, tx: 0, ty: 0, amt: 0, target: 0 };
  const tilt = { x: 0, y: 0, tx: 0, ty: 0 };

  const syncSize = () => {
    if (!gl) return;
    const deckRect = deck.getBoundingClientRect();
    const topRect = top.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(deckRect.width * dpr));
    const h = Math.max(1, Math.round(deckRect.height * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    viewW = w;
    viewH = h;
    gl.viewport(0, 0, w, h);
    card.x = (topRect.left - deckRect.left) * dpr;
    card.y = (topRect.top - deckRect.top) * dpr;
    card.w = topRect.width * dpr;
    card.h = topRect.height * dpr;
    card.r = (parseFloat(getComputedStyle(top).borderTopLeftRadius) || 12) * dpr;
    if (!pointer.target && pointer.amt < 0.01) {
      pointer.x = pointer.tx = w * 0.5;
      pointer.y = pointer.ty = h * 0.42;
    }
  };

  const setGlLive = (live: boolean) => {
    const show = live && !!gl;
    deck.classList.toggle('is-live', show);
    canvas.hidden = !show;
    if (!show) {
      deck.style.removeProperty('--deck-x');
      deck.style.removeProperty('--deck-y');
    }
  };

  const draw = (now: number) => {
    if (!glRunning || !gl || !glState) return;
    raf = requestAnimationFrame(draw);
    const dt = Math.min(0.05, Math.max(0.001, (now - lastFrame) / 1000));
    lastFrame = now;
    elapsed += dt * 1000;

    if (!initialSweepDone && elapsed >= INITIAL_SWEEP_DELAY) {
      initialSweepDone = true;
      if (sweepStart < 0) sweepStart = elapsed;
    }
    let sweep = 0;
    let sweepAmt = 0;
    if (sweepStart >= 0) {
      const progress = (elapsed - sweepStart) / SWEEP_DURATION;
      if (progress >= 1) {
        sweepStart = -1;
        lastSweepEnd = elapsed;
      } else {
        sweep = easeInOutCubic(progress);
        sweepAmt = smoothstep(0, 0.14, progress) * (1 - smoothstep(0.72, 1, progress));
      }
    }

    // Idle grain only needs ~30fps; sweeps and pointer motion run at full rate.
    const settling =
      Math.abs(pointer.amt - pointer.target) > 0.002 ||
      Math.abs(tilt.x - tilt.tx) > 0.002 ||
      Math.abs(tilt.y - tilt.ty) > 0.002;
    const active = sweepStart >= 0 || pointer.target > 0 || settling;
    if (!active && now - lastRender < 32) return;
    lastRender = now;

    const ease = 1 - Math.exp(-dt * 10);
    pointer.x += (pointer.tx - pointer.x) * ease;
    pointer.y += (pointer.ty - pointer.y) * ease;
    pointer.amt += (pointer.target - pointer.amt) * ease;
    tilt.x += (tilt.tx - tilt.x) * ease;
    tilt.y += (tilt.ty - tilt.y) * ease;

    deck.style.setProperty('--deck-x', tilt.x.toFixed(4));
    deck.style.setProperty('--deck-y', tilt.y.toFixed(4));

    const themeLight = document.documentElement.dataset.theme === 'light' ? 1 : 0;
    const { u } = glState;
    gl.uniform2f(u.res, viewW, viewH);
    gl.uniform1f(u.time, elapsed / 1000);
    gl.uniform2f(u.pointer, pointer.x, pointer.y);
    gl.uniform1f(u.pointerAmt, pointer.amt);
    gl.uniform1f(u.sweep, sweep);
    gl.uniform1f(u.sweepAmt, sweepAmt);
    gl.uniform4f(u.card, card.x, card.y, card.w, card.h);
    gl.uniform1f(u.radius, card.r);
    gl.uniform1f(u.theme, themeLight);
    gl.uniform1f(u.dpr, dpr);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  };

  const startGl = () => {
    if (glRunning || !enabled || !gl || !glState || !onScreen || document.hidden) return;
    glRunning = true;
    lastFrame = performance.now();
    raf = requestAnimationFrame(draw);
  };

  const stopGl = () => {
    glRunning = false;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  };

  if (gl && glState) {
    lightSweep = () => {
      if (!enabled || !glRunning) return;
      sweepStart = elapsed;
    };
  }

  /* ── pointer glow + back-card tilt ───────────────────────────────────── */

  const outsidePointer = () => {
    pointer.target = 0;
    tilt.tx = 0;
    tilt.ty = 0;
  };

  const setPointer = (event: PointerEvent) => {
    if (!enabled || !gl || event.pointerType === 'touch') return;
    const rect = deck.getBoundingClientRect();
    pointer.tx = (event.clientX - rect.left) * dpr;
    pointer.ty = (event.clientY - rect.top) * dpr;
    pointer.target = 1;
    tilt.tx = Math.max(-1, Math.min(1, ((event.clientX - rect.left) / rect.width) * 2 - 1));
    tilt.ty = Math.max(-1, Math.min(1, ((event.clientY - rect.top) / rect.height) * 2 - 1));
  };

  deck.addEventListener('pointerenter', (event) => {
    if (!enabled || event.pointerType === 'touch') return;
    setPointer(event);
    if (glRunning && sweepStart < 0 && elapsed > 700 && elapsed - lastSweepEnd >= SWEEP_AFTER_ENTER) {
      sweepStart = elapsed;
    }
  });
  deck.addEventListener('pointermove', setPointer);
  deck.addEventListener('pointerleave', outsidePointer);
  deck.addEventListener('pointercancel', outsidePointer);
  window.addEventListener('blur', outsidePointer);

  /* ── accessibility, visibility, motion preference ────────────────────── */

  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    stopGl();
    setGlLive(false);
  });
  canvas.addEventListener('webglcontextrestored', () => {
    if (!gl) return;
    glState = createGlState(gl);
    if (!glState) return;
    syncSize();
    if (enabled) {
      setGlLive(true);
      startGl();
    }
  });

  const syncGlRunning = () => {
    if (enabled && onScreen && !document.hidden && gl && glState) startGl();
    else stopGl();
  };

  const handleScreenChange = () => {
    syncGlRunning();
    if (!enabled) return;
    if (onScreen && !document.hidden) {
      if (!timeline && !cycleTimer && !preloading) scheduleNextFlick();
    } else if (cycleTimer) {
      window.clearTimeout(cycleTimer);
      cycleTimer = 0;
    }
  };

  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        onScreen = entry.isIntersecting;
        handleScreenChange();
      },
      { rootMargin: '60px' },
    );
    observer.observe(deck);
  }
  document.addEventListener('visibilitychange', handleScreenChange);

  const applyMotionPreference = () => {
    enabled = !motionQuery.matches;
    if (enabled) {
      setGlLive(true);
      syncSize();
      syncGlRunning();
      scheduleNextFlick();
    } else {
      preloadToken += 1;
      preloading = false;
      if (cycleTimer) {
        window.clearTimeout(cycleTimer);
        cycleTimer = 0;
      }
      settleFlick();
      sweepStart = -1;
      stopGl();
      setGlLive(false);
    }
  };
  motionQuery.addEventListener?.('change', applyMotionPreference);

  if ('ResizeObserver' in window) new ResizeObserver(syncSize).observe(deck);
  else window.addEventListener('resize', syncSize);

  applyMotionPreference();
}
