/**
 * Long field notes on a detail page: show a readable preview with a fade and
 * an explicit "Keep reading" control that opens the full text in place.
 *
 * The same length check gives long notes a slim rail beside the prose —
 * section heading, reading meta, and an "In this note" list built from the
 * note's own headings. No headings, no list: nothing is invented.
 *
 * Without JS (or for a note that fits under the clamp) nothing is hidden —
 * the full note is always in the HTML; this only layers the preview on top.
 */

const CLAMP_REM = 32;
const MIN_OVERFLOW = 28;
const PROGRESS_KEY_PREFIX = 'reel-note-progress:';
const READING_LINE = 0.58;

function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function initNotes(): void {
  const reader = document.querySelector<HTMLElement>('[data-note-reader]');
  const win = reader?.querySelector<HTMLElement>('[data-note-window]');
  const body = reader?.querySelector<HTMLElement>('[data-note-body]');
  const toggle = reader?.querySelector<HTMLButtonElement>('[data-note-toggle]');
  if (!reader || !win || !body || !toggle) return;

  const layout = reader.closest<HTMLElement>('[data-note-layout]');
  const rail = layout?.querySelector<HTMLElement>('[data-note-rail]');
  const railMeta = layout?.querySelector<HTMLElement>('[data-note-rail-meta]');
  const toc = layout?.querySelector<HTMLElement>('[data-note-toc]');
  const tocList = layout?.querySelector<HTMLElement>('[data-note-toc-list]');
  const label = toggle.querySelector<HTMLElement>('[data-note-toggle-label]');
  const meta = toggle.querySelector<HTMLElement>('[data-note-meta]');
  const progressWrap = layout?.querySelector<HTMLElement>('[data-note-progress]');
  const progressTrack = layout?.querySelector<HTMLElement>('[data-note-progress-track]');
  const progressFill = layout?.querySelector<HTMLElement>('[data-note-progress-fill]');
  const progressPct = layout?.querySelector<HTMLElement>('[data-note-progress-pct]');
  const resumeLink = layout?.querySelector<HTMLAnchorElement>('[data-note-resume]');
  const section = reader.closest<HTMLElement>('.detail__notes');

  let expanded = false;
  let savedProgress = 0;
  let furthestProgress = 0;
  let progressFrame = 0;
  const progressKey = `${PROGRESS_KEY_PREFIX}${location.pathname}`;
  try {
    const stored = JSON.parse(localStorage.getItem(progressKey) ?? 'null') as { progress?: unknown } | null;
    if (stored && typeof stored.progress === 'number' && Number.isFinite(stored.progress)) {
      savedProgress = Math.min(1, Math.max(0, stored.progress));
    }
  } catch {
    savedProgress = 0;
  }
  furthestProgress = savedProgress;
  let animating = false;
  let fallbackTimer = 0;
  let afterAnimation: (() => void) | null = null;

  const clampPx = () => CLAMP_REM * (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16);

  const syncUi = () => {
    toggle.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    if (label) label.textContent = expanded ? 'Show less' : 'Keep reading';
    if (meta) meta.hidden = expanded;
    reader.classList.toggle('is-expanded', expanded);
    reader.classList.toggle('is-clamped', !expanded);
  };

  const setMeta = () => {
    const words = (body.textContent ?? '').trim().split(/\s+/).filter(Boolean).length;
    const minutes = Math.max(1, Math.round(words / 220));
    if (meta) meta.textContent = `${minutes} min read`;
    if (railMeta) railMeta.textContent = `${minutes} min read · ${words.toLocaleString('en-US')} words`;
  };

  const buildToc = () => {
    if (!toc || !tocList) return;
    const headings = Array.from(body.querySelectorAll<HTMLElement>('h2, h3, h4')).filter(
      (heading) => heading.textContent?.trim(),
    );
    tocList.textContent = '';
    if (headings.length < 2) {
      toc.hidden = true;
      return;
    }

    const minLevel = Math.min(...headings.map((heading) => Number(heading.tagName.slice(1))));
    const usedIds = new Set(
      Array.from(document.querySelectorAll<HTMLElement>('[id]'))
        .map((el) => el.id)
        .filter(Boolean),
    );
    const fragment = document.createDocumentFragment();

    headings.forEach((heading, index) => {
      if (!heading.id) {
        const base =
          (heading.textContent ?? '')
            .toLowerCase()
            .normalize('NFKD')
            .replace(/[^\w]+/g, '-')
            .replace(/^-+|-+$/g, '') || `note-section-${index + 1}`;
        let candidate = base;
        let suffix = 1;
        while (usedIds.has(candidate)) candidate = `${base}-${suffix++}`;
        usedIds.add(candidate);
        heading.id = candidate;
      }

      const item = document.createElement('li');
      item.dataset.level = String(Math.max(0, Number(heading.tagName.slice(1)) - minLevel));
      const link = document.createElement('a');
      link.href = `#${heading.id}`;
      link.textContent = heading.textContent?.trim() ?? `Section ${index + 1}`;
      item.appendChild(link);
      fragment.appendChild(item);
    });

    tocList.appendChild(fragment);
    toc.hidden = false;
  };

  const renderProgress = () => {
    const pct = Math.round(furthestProgress * 100);
    if (progressFill) progressFill.style.transform = `scaleX(${furthestProgress.toFixed(4)})`;
    if (progressPct) progressPct.textContent = `${pct}%`;
    if (progressTrack) progressTrack.setAttribute('aria-valuenow', String(pct));
    if (resumeLink) {
      const show = layout?.classList.contains('is-long') === true && furthestProgress >= 0.03;
      resumeLink.hidden = !show;
      resumeLink.setAttribute(
        'aria-label',
        show ? `Continue reading from ${pct} percent of the note` : 'Continue reading',
      );
    }
  };

  const updateProgress = () => {
    if (!layout?.classList.contains('is-long')) return;
    const rect = body.getBoundingClientRect();
    if (rect.height <= 0) return;
    const live = Math.min(
      1,
      Math.max(0, (window.innerHeight * READING_LINE - rect.top) / rect.height),
    );
    if (live > furthestProgress + 0.001) {
      furthestProgress = live;
      renderProgress();
      if (furthestProgress > savedProgress + 0.01) {
        savedProgress = furthestProgress;
        try {
          localStorage.setItem(progressKey, JSON.stringify({ progress: Math.round(savedProgress * 1000) / 1000 }));
        } catch {
          /* storage disabled — progress still tracks for this visit */
        }
      }
    }
  };

  const scheduleProgress = () => {
    if (progressFrame) return;
    progressFrame = requestAnimationFrame(() => {
      progressFrame = 0;
      updateProgress();
    });
  };

  const measure = () => {
    if (animating) return;
    const full = win.scrollHeight;
    const clamp = clampPx();
    const collapsible = full > clamp + MIN_OVERFLOW;

    if (!collapsible) {
      expanded = false;
      reader.classList.remove('is-collapsible', 'is-clamped', 'is-expanded');
      win.style.maxHeight = '';
      toggle.hidden = true;
      toggle.setAttribute('aria-expanded', 'false');
      layout?.classList.remove('is-long');
      if (rail) rail.hidden = true;
      if (progressWrap) progressWrap.hidden = true;
      if (resumeLink) resumeLink.hidden = true;
      return;
    }

    reader.classList.add('is-collapsible');
    toggle.hidden = false;
    layout?.classList.add('is-long');
    if (rail) rail.hidden = false;
    if (progressWrap) progressWrap.hidden = false;
    setMeta();
    syncUi();
    renderProgress();
    updateProgress();
  };

  const scrollBackToNotes = (smooth: boolean) => {
    if (!section) return;
    if (section.getBoundingClientRect().top < 0) {
      section.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' });
    }
  };

  const finish = () => {
    if (!animating) return;
    animating = false;
    window.clearTimeout(fallbackTimer);
    win.removeEventListener('transitionend', onTransitionEnd);
    win.style.maxHeight = '';
    if (!expanded) scrollBackToNotes(!prefersReducedMotion());
    const after = afterAnimation;
    afterAnimation = null;
    if (after) after();
  };

  function onTransitionEnd(event: TransitionEvent) {
    if (event.target === win && event.propertyName === 'max-height') finish();
  }

  const setExpanded = (opening: boolean, after?: () => void) => {
    if (animating) return;

    if (prefersReducedMotion()) {
      expanded = opening;
      win.style.maxHeight = '';
      syncUi();
      if (!opening) scrollBackToNotes(false);
      if (after) after();
      return;
    }

    const full = win.scrollHeight;
    const clamp = clampPx();
    animating = true;
    afterAnimation = after ?? null;
    const from = win.getBoundingClientRect().height;
    win.style.maxHeight = `${from}px`;
    expanded = opening;
    syncUi();
    // Commit the start height before animating to the target.
    void win.offsetHeight;
    win.style.maxHeight = `${opening ? full : clamp}px`;
    win.addEventListener('transitionend', onTransitionEnd);
    fallbackTimer = window.setTimeout(finish, 750);
  };

  toggle.addEventListener('click', () => setExpanded(!expanded));

  // Resume where the note left off — only on an explicit click, never on load.
  resumeLink?.addEventListener('click', (event) => {
    event.preventDefault();
    if (animating || !layout?.classList.contains('is-long')) return;
    const target = Math.min(1, Math.max(savedProgress, furthestProgress));
    const jump = () => {
      const rect = body.getBoundingClientRect();
      const bodyTop = rect.top + window.scrollY;
      const top = bodyTop + target * rect.height - window.innerHeight * READING_LINE;
      window.scrollTo({
        top: Math.max(0, top),
        behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      });
    };
    if (!expanded) setExpanded(true, jump);
    else jump();
  });

  // Contents links open the note first if the section is still behind the clamp.
  toc?.addEventListener('click', (event) => {
    const target = event.target as Element | null;
    const link = target?.closest<HTMLAnchorElement>('a[href^="#"]');
    if (!link) return;
    const id = safeDecode(link.hash.slice(1));
    const heading = id ? document.getElementById(id) : null;
    if (!heading || !body.contains(heading)) return;
    event.preventDefault();
    history.replaceState(null, '', `#${id}`);
    const go = () => heading.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
    if (!expanded) setExpanded(true, go);
    else go();
  });

  // Keyboard focus landing on a link inside a clamped note opens it first,
  // so no focusable element can sit hidden behind the preview.
  reader.addEventListener('focusin', (event) => {
    if (expanded || animating) return;
    const target = event.target as Node | null;
    if (target && body.contains(target)) setExpanded(true);
  });

  buildToc();
  measure();
  document.fonts?.ready.then(measure).catch(() => {});
  body.querySelectorAll('img').forEach((img) => {
    if (!img.complete) img.addEventListener('load', measure, { once: true });
  });

  // A shared link to a heading inside a long note opens the note on arrival.
  if (location.hash) {
    const anchor = document.getElementById(safeDecode(location.hash.slice(1)));
    if (anchor && body.contains(anchor)) {
      setExpanded(true, () => anchor.scrollIntoView({ block: 'start' }));
    }
  }

  window.addEventListener('scroll', scheduleProgress, { passive: true });

  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      measure();
      scheduleProgress();
    }, 140);
  });
}
