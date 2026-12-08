import gsap from './gsap.min.js';
import { animate, spring, stagger } from './motion.min.js';

// Warm Amber / Fresh Emerald / Terracotta / Gold celebration palette (ZERO purple/blue)
export const CONFETTI_COLORS = [
  '#F59E0B', // warm solar amber
  '#FF9F43', // soft amber
  '#22C55E', // fresh emerald
  '#26C26A', // bright emerald
  '#EA6A4F', // warm terracotta
  '#FBBF24', // warm gold
  '#34D399', // sage emerald
  '#D97706', // deep ochre
];

export const EASE_CURVES = {
  out: [0.23, 1, 0.32, 1],
  inOut: [0.77, 0, 0.175, 1],
  drawer: [0.32, 0.72, 0, 1],
};

export const SPRING_PRESETS = {
  ui: { type: 'spring', bounce: 0, duration: 0.28 },
  press: { duration: 0.08, ease: EASE_CURVES.out },
  release: { type: 'spring', bounce: 0.22, duration: 0.32 },
  delight: { type: 'spring', bounce: 0.25, duration: 0.4 },
  modal: { type: 'spring', bounce: 0, duration: 0.3 },
  pill: { type: 'spring', bounce: 0.12, duration: 0.28 },
};

const activePressControls = new WeakMap();

export { gsap, animate as motionAnimate, spring as motionSpring, stagger as motionStagger };

export function prefersReducedMotion() {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export function markAnimated(el, animType) {
  if (!el || !el.setAttribute) return;
  el.setAttribute('data-last-anim', animType);
  el.classList.add('is-animating');
  clearTimeout(el._animFlagTimer);
  el._animFlagTimer = setTimeout(() => {
    el.classList.remove('is-animating');
  }, 650);
}

function safeMotionAnimate(target, keyframes, options) {
  if (!target) return null;
  try {
    return animate(target, keyframes, options);
  } catch {
    return null;
  }
}

/**
 * Runs a GSAP timeline/tween through gsap.matchMedia() so responsive &
 * prefers-reduced-motion rules are enforced natively by GSAP.
 */
function runGsapMotion(buildFn) {
  if (typeof window === 'undefined' || !gsap) return null;
  try {
    const mm = gsap.matchMedia();
    let result = null;
    mm.add(
      {
        reduce: '(prefers-reduced-motion: reduce)',
        isCompact: '(max-width: 640px)',
      },
      (context) => {
        result = buildFn(context.conditions);
      },
    );
    return result;
  } catch {
    return null;
  }
}

export function animateSpring(el, keyframesOrTarget, options = {}) {
  if (!el) return null;
  const reduced = prefersReducedMotion();

  if (!Array.isArray(keyframesOrTarget) && typeof keyframesOrTarget === 'object') {
    const durationSec = reduced
      ? Math.min(0.14, (options.duration ?? 280) / 1000)
      : (options.duration ?? 300) / 1000;
    const delaySec = reduced ? 0 : (options.delay ?? 0) / 1000;
    const bounce = reduced ? 0 : (options.bounce ?? 0);

    const motionOpts = reduced
      ? { duration: durationSec, delay: delaySec, ease: EASE_CURVES.out }
      : { type: 'spring', bounce, duration: durationSec, delay: delaySec };

    const ctrl = safeMotionAnimate(el, keyframesOrTarget, motionOpts);
    if (options.animType) markAnimated(el, options.animType);
    return ctrl;
  }

  if (typeof el.animate !== 'function') return null;
  const duration = reduced ? Math.min(120, options.duration ?? 280) : (options.duration ?? 280);
  const frames =
    reduced && keyframesOrTarget.length >= 2
      ? [keyframesOrTarget[0], keyframesOrTarget[keyframesOrTarget.length - 1]]
      : keyframesOrTarget;

  try {
    const anim = el.animate(frames, {
      duration,
      easing: options.easing || 'cubic-bezier(0.23, 1, 0.32, 1)',
      delay: reduced ? 0 : (options.delay ?? 0),
      fill: options.fill || 'none',
    });
    if (options.animType) markAnimated(el, options.animType);
    return anim;
  } catch {
    return null;
  }
}

export function animateElastic(el, scalePeak = 1.12, duration = 380, animType = 'elastic') {
  if (!el) return null;
  const reduced = prefersReducedMotion();
  if (reduced) {
    const ctrl = safeMotionAnimate(el, { opacity: [0.82, 1] }, { duration: 0.14, ease: EASE_CURVES.out });
    if (animType) markAnimated(el, animType);
    return ctrl;
  }

  const peak = Math.max(1.02, Math.min(1.24, scalePeak));
  const ctrl = safeMotionAnimate(
    el,
    { scale: [0.92, peak, 1] },
    { type: 'spring', bounce: 0.25, duration: Math.max(0.22, duration / 1000) },
  );
  if (animType) markAnimated(el, animType);
  return ctrl;
}

export function spawnSpecularGlint(el, event = null) {
  if (!el || prefersReducedMotion()) return null;
  const rect = el.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;

  if (window.getComputedStyle(el).position === 'static') {
    el.style.position = 'relative';
  }

  const host = document.createElement('span');
  host.className = 'liquid-glint-host';
  host.setAttribute('aria-hidden', 'true');
  host.style.cssText =
    'position:absolute;inset:0;overflow:hidden;border-radius:inherit;pointer-events:none;z-index:2;';

  const sheen = document.createElement('span');
  sheen.className = 'liquid-glint-sheen';
  const startOffset =
    event && typeof event.clientX === 'number' && rect.width > 0
      ? Math.max(-110, Math.min(20, ((event.clientX - rect.left) / rect.width) * 100 - 110))
      : -115;

  sheen.style.cssText =
    'position:absolute;top:-20%;left:0;width:55%;height:140%;' +
    'background:linear-gradient(105deg,rgba(255,255,255,0) 15%,rgba(255,252,244,0.58) 50%,rgba(255,255,255,0) 85%);' +
    'transform:translateX(-120%);pointer-events:none;';

  host.appendChild(sheen);
  el.appendChild(host);

  const ctrl = safeMotionAnimate(
    sheen,
    { x: [`${startOffset}%`, '220%'], opacity: [0, 0.85, 0] },
    { duration: 0.4, ease: EASE_CURVES.out },
  );

  const cleanup = () => {
    if (host.parentNode) host.remove();
  };
  if (ctrl && typeof ctrl.then === 'function') ctrl.then(cleanup, cleanup);
  setTimeout(cleanup, 500);
  return host;
}

// Tactile Neumorphic press: convex -> subtle inset squish (<90ms), interruptible
export function animatePressDown(el, { scale = 0.96 } = {}) {
  if (!el) return null;
  const prev = activePressControls.get(el);
  if (prev && typeof prev.stop === 'function') {
    try { prev.stop(); } catch { /* ignore */ }
  }

  el.classList.add('is-pressed');
  const reduced = prefersReducedMotion();
  const ctrl = safeMotionAnimate(el, reduced ? { opacity: 0.86 } : { scale }, SPRING_PRESETS.press);
  if (ctrl) activePressControls.set(el, ctrl);
  markAnimated(el, 'press-down');
  return ctrl;
}

export function animatePressUp(
  el,
  { bounce = 0.22, glint = true, cancelled = false, event = null } = {},
) {
  if (!el) return null;
  const prev = activePressControls.get(el);
  if (prev && typeof prev.stop === 'function') {
    try { prev.stop(); } catch { /* ignore */ }
  }

  el.classList.remove('is-pressed');
  const reduced = prefersReducedMotion();
  const opts = reduced
    ? { duration: 0.12, ease: EASE_CURVES.out }
    : { type: 'spring', bounce: cancelled ? 0 : bounce, duration: cancelled ? 0.2 : 0.32 };

  const ctrl = safeMotionAnimate(el, reduced ? { opacity: 1 } : { scale: 1 }, opts);
  if (ctrl) activePressControls.set(el, ctrl);
  if (glint && !cancelled && !reduced) spawnSpecularGlint(el, event);
  markAnimated(el, cancelled ? 'press-cancel' : 'press-release');
  return ctrl;
}

// Frosted crystal Light/Dark toggle pill luminous warm-white halo pulse (Image 2)
export function animateCrystalToggle(toggleEl) {
  if (!toggleEl) return null;
  const knob = toggleEl.querySelector?.('.crystal-lens-knob');

  return runGsapMotion(({ reduce }) => {
    const tl = gsap.timeline({ defaults: { ease: 'power3.out', overwrite: 'auto' } });

    if (reduce) {
      tl.fromTo(toggleEl, { opacity: 0.85 }, { opacity: 1, duration: 0.14 });
      markAnimated(toggleEl, 'crystal-toggle');
      return tl;
    }

    if (window.getComputedStyle(toggleEl).position === 'static') {
      toggleEl.style.position = 'relative';
    }

    const halo = document.createElement('span');
    halo.className = 'crystal-halo-pulse';
    halo.setAttribute('aria-hidden', 'true');
    halo.style.cssText =
      'position:absolute;inset:-4px;border-radius:inherit;pointer-events:none;z-index:0;' +
      'background:radial-gradient(circle,rgba(255,252,242,0.72) 0%,rgba(245,158,11,0.18) 55%,rgba(255,255,255,0) 78%);' +
      'opacity:0;';
    toggleEl.appendChild(halo);

    tl.to(toggleEl, { scale: 0.95, duration: 0.08, ease: 'power2.out' })
      .to(toggleEl, { scale: 1, duration: 0.26, ease: 'back.out(1.6)', clearProps: 'transform' })
      .fromTo(
        halo,
        { scale: 0.88, opacity: 0.9 },
        {
          scale: 1.28,
          opacity: 0,
          duration: 0.42,
          ease: 'power2.out',
          onComplete: () => { if (halo.parentNode) halo.remove(); },
        },
        0.04,
      );

    if (knob) {
      tl.fromTo(
        knob,
        { scale: 0.9 },
        { scale: 1, duration: 0.3, ease: 'back.out(2)', clearProps: 'transform' },
        0.06,
      );
    }

    markAnimated(toggleEl, 'crystal-toggle');
    return tl;
  });
}

export function animateSegmentedIndicator(indicatorEl, targetEl, containerEl = null) {
  if (!indicatorEl || !targetEl) return null;
  const host = containerEl || indicatorEl.offsetParent || indicatorEl.parentElement;
  if (!host) return null;

  const hostRect = host.getBoundingClientRect();
  const targetRect = targetEl.getBoundingClientRect();
  if (!targetRect.width) return null;

  const x = Math.round(targetRect.left - hostRect.left);
  indicatorEl.style.width = `${Math.round(targetRect.width)}px`;

  const reduced = prefersReducedMotion();
  const ctrl = safeMotionAnimate(
    indicatorEl,
    { x },
    reduced ? { duration: 0.12, ease: EASE_CURVES.out } : SPRING_PRESETS.pill,
  );
  markAnimated(indicatorEl, 'pill-slide');
  return ctrl;
}

export function animateModalEnter(el) {
  if (!el) return null;
  return runGsapMotion(({ reduce }) => {
    const tl = gsap.timeline({ defaults: { overwrite: 'auto' } });
    if (reduce) {
      tl.fromTo(el, { opacity: 0 }, { opacity: 1, duration: 0.14, ease: 'power2.out', clearProps: 'opacity' });
    } else {
      tl.fromTo(
        el,
        { opacity: 0, y: 12, scale: 0.95 },
        { opacity: 1, y: 0, scale: 1, duration: 0.28, ease: 'power3.out', clearProps: 'transform,opacity' },
      );
    }
    markAnimated(el, 'modal-enter');
    return tl;
  });
}

export function animateViewEnter(el) {
  if (!el) return null;
  return runGsapMotion(({ reduce, isCompact }) => {
    const tl = gsap.timeline({ defaults: { overwrite: 'auto' } });
    if (reduce) {
      tl.fromTo(el, { opacity: 0 }, { opacity: 1, duration: 0.12, ease: 'power2.out', clearProps: 'opacity' });
    } else {
      tl.fromTo(
        el,
        { opacity: 0, y: isCompact ? 6 : 8, scale: 0.985 },
        { opacity: 1, y: 0, scale: 1, duration: 0.24, ease: 'power3.out', clearProps: 'transform,opacity' },
      );
    }
    markAnimated(el, 'view-enter');
    return tl;
  });
}

// Choreographed GSAP timeline for Today/Dashboard view entrance
export function animateDashboardEntrance(root = document) {
  if (!root || typeof root.querySelectorAll !== 'function') return null;
  const header = root.querySelector('.glass-topbar, .top-metrics-bar');
  const cards = Array.from(root.querySelectorAll('.habit-card, .widget-item'));
  const railCards = Array.from(root.querySelectorAll('.workspace-rail > *'));

  if (!header && cards.length === 0 && railCards.length === 0) return null;

  return runGsapMotion(({ reduce, isCompact }) => {
    const tl = gsap.timeline({ defaults: { ease: 'power3.out', overwrite: 'auto' } });
    const dy = isCompact ? 6 : 10;

    if (reduce) {
      const targets = [header, ...cards, ...railCards].filter(Boolean);
      tl.fromTo(targets, { opacity: 0 }, { opacity: 1, duration: 0.14, clearProps: 'opacity' });
      return tl;
    }

    if (header) {
      tl.fromTo(
        header,
        { opacity: 0, y: -6 },
        { opacity: 1, y: 0, duration: 0.22, clearProps: 'transform,opacity' },
        0,
      );
    }
    if (cards.length) {
      tl.fromTo(
        cards,
        { opacity: 0, y: dy, scale: 0.96 },
        { opacity: 1, y: 0, scale: 1, duration: 0.28, stagger: 0.035, clearProps: 'transform,opacity' },
        header ? 0.05 : 0,
      );
    }
    if (railCards.length) {
      tl.fromTo(
        railCards,
        { opacity: 0, y: dy, scale: 0.97 },
        { opacity: 1, y: 0, scale: 1, duration: 0.26, stagger: 0.045, clearProps: 'transform,opacity' },
        0.08,
      );
    }

    cards.forEach((el) => markAnimated(el, 'stagger'));
    return tl;
  });
}

// Warm Amber / Fresh Emerald Liquid Fill Countdown choreography (GSAP timeline)
export function animateTimerStart(cardEl, fillEl = null) {
  if (!cardEl) return null;
  const fill = fillEl || cardEl.querySelector?.('.habit-liquid-fill');

  return runGsapMotion(({ reduce }) => {
    const tl = gsap.timeline({ defaults: { ease: 'power3.out', overwrite: 'auto' } });
    if (reduce) {
      tl.fromTo(cardEl, { opacity: 0.92 }, { opacity: 1, duration: 0.12, clearProps: 'opacity' });
      if (fill) tl.to(fill, { opacity: 1, duration: 0.12 }, 0);
    } else {
      tl.fromTo(
        cardEl,
        { scale: 0.985 },
        { scale: 1, duration: 0.28, ease: 'back.out(1.6)', clearProps: 'transform' },
        0,
      );
      if (fill) {
        tl.fromTo(fill, { opacity: 0.72 }, { opacity: 1, duration: 0.22 }, 0);
      }
      spawnSpecularGlint(cardEl);
    }
    markAnimated(cardEl, 'timer-start');
    return tl;
  });
}

export function animateTimerPause(cardEl, fillEl = null) {
  if (!cardEl) return null;
  const fill = fillEl || cardEl.querySelector?.('.habit-liquid-fill');

  return runGsapMotion(({ reduce }) => {
    const tl = gsap.timeline({ defaults: { ease: 'power2.out', overwrite: 'auto' } });
    if (!reduce) {
      tl.fromTo(cardEl, { scale: 0.992 }, { scale: 1, duration: 0.2, clearProps: 'transform' }, 0);
    }
    if (fill) {
      tl.to(fill, { opacity: 0.84, duration: reduce ? 0.1 : 0.18 }, 0);
    }
    markAnimated(cardEl, 'timer-pause');
    return tl;
  });
}

export function animateTimerComplete(
  cardEl,
  { fillEl = null, ringEl = null, color = null, confettiCount = 22 } = {},
) {
  const fill = fillEl || cardEl?.querySelector?.('.habit-liquid-fill');
  const ring =
    ringEl ||
    (typeof document !== 'undefined'
      ? document.querySelector('.rail-ring-card svg, .progress-ring, [data-testid="progress-ring"]')
      : null);

  let resolvedColor = color;
  if (!resolvedColor && cardEl && typeof window !== 'undefined') {
    resolvedColor =
      window.getComputedStyle(cardEl).getPropertyValue('--habit-color').trim() || '#22C55E';
  }
  resolvedColor = resolvedColor || '#22C55E';

  return runGsapMotion(({ reduce }) => {
    const tl = gsap.timeline({ defaults: { ease: 'power3.out', overwrite: 'auto' } });

    if (fill) {
      tl.to(fill, { opacity: 0.62, duration: reduce ? 0.08 : 0.14 })
        .to(fill, { opacity: 1, duration: reduce ? 0.1 : 0.22 });
    }

    if (cardEl) {
      if (reduce) {
        tl.fromTo(cardEl, { opacity: 0.88 }, { opacity: 1, duration: 0.16, clearProps: 'opacity' }, 0);
      } else {
        tl.fromTo(
          cardEl,
          { scale: 0.97 },
          { scale: 1, duration: 0.36, ease: 'back.out(1.8)', clearProps: 'transform' },
          0,
        );
        spawnSpecularGlint(cardEl);
      }
      spawnShockwave(cardEl, resolvedColor);
      burstParticles(cardEl, { count: confettiCount, spread: 120, colors: CONFETTI_COLORS });
      markAnimated(cardEl, 'timer-complete');
    }

    if (ring && !reduce) {
      tl.fromTo(
        ring,
        { scale: 0.94 },
        { scale: 1, duration: 0.38, ease: 'back.out(2)', clearProps: 'transform' },
        0.04,
      );
      markAnimated(ring, 'ring-pop');
    }

    return tl;
  });
}

export function spawnRipple(el, event, color = 'rgba(245, 158, 11, 0.22)') {
  if (!el) return null;
  const rect = el.getBoundingClientRect();
  if (!rect.width && !rect.height) return null;

  const size = Math.max(rect.width, rect.height, 28) * 1.9;
  let x = rect.width / 2;
  let y = rect.height / 2;

  if (event && typeof event.clientX === 'number' && event.clientX > 0) {
    x = event.clientX - rect.left;
    y = event.clientY - rect.top;
  }

  const wave = document.createElement('span');
  wave.className = 'ripple-wave';
  wave.style.width = `${size}px`;
  wave.style.height = `${size}px`;
  wave.style.left = `${x - size / 2}px`;
  wave.style.top = `${y - size / 2}px`;
  wave.style.background = color;

  if (window.getComputedStyle(el).position === 'static') {
    el.style.position = 'relative';
  }
  el.appendChild(wave);
  markAnimated(el, 'ripple');

  const durationSec = prefersReducedMotion() ? 0.16 : 0.44;
  const ctrl = safeMotionAnimate(
    wave,
    { scale: [0.2, 1], opacity: [0.7, 0] },
    { duration: durationSec, ease: EASE_CURVES.out },
  );

  const cleanup = () => {
    if (wave.parentNode) wave.remove();
  };
  if (ctrl && typeof ctrl.then === 'function') ctrl.then(cleanup, cleanup);
  setTimeout(cleanup, Math.round(durationSec * 1000) + 120);
  return wave;
}

function getFxLayer() {
  return document.getElementById('fx-layer') || document.body;
}

function getOriginCoords(originElOrPoint) {
  if (!originElOrPoint) return { x: window.innerWidth / 2, y: window.innerHeight / 3 };
  if (typeof originElOrPoint.x === 'number' && typeof originElOrPoint.y === 'number') {
    return originElOrPoint;
  }
  if (typeof originElOrPoint.getBoundingClientRect === 'function') {
    const r = originElOrPoint.getBoundingClientRect();
    if (r.width || r.height) return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }
  return { x: window.innerWidth / 2, y: window.innerHeight / 3 };
}

export function burstParticles(originElOrPoint, opts = {}) {
  const layer = getFxLayer();
  if (!layer) return [];

  const { x, y } = getOriginCoords(originElOrPoint);
  const reduced = prefersReducedMotion();
  const count = reduced ? Math.min(6, opts.count ?? 18) : (opts.count ?? 18);
  const spread = opts.spread ?? 110;
  const durationMs = reduced ? 300 : (opts.duration ?? 760);
  const colors = Array.isArray(opts.colors) && opts.colors.length ? opts.colors : CONFETTI_COLORS;
  const created = [];

  for (let i = 0; i < count; i++) {
    const shard = document.createElement('span');
    const isStar = i % 4 === 0;
    shard.className = `confetti-particle${isStar ? ' is-star' : ''}`;
    const size = isStar ? 8 + (i % 3) * 2 : 6 + (i % 4) * 2;
    const h = isStar ? size : Math.max(4, size * 0.65);
    shard.style.left = `${x - size / 2}px`;
    shard.style.top = `${y - h / 2}px`;
    shard.style.width = `${size}px`;
    shard.style.height = `${h}px`;
    shard.style.background = colors[i % colors.length];

    const angle = (Math.PI * 2 * i) / count + ((i % 3) - 1) * 0.18;
    const dist = spread * (0.45 + ((i * 37) % 100) / 150);
    const dx = Math.cos(angle) * dist;
    const dy = Math.sin(angle) * dist - (opts.lift ?? 26);
    const rot = (i % 2 === 0 ? 1 : -1) * (140 + ((i * 53) % 220));

    layer.appendChild(shard);
    created.push(shard);

    const ctrl = safeMotionAnimate(
      shard,
      {
        x: [0, dx * 0.72, dx],
        y: [0, dy * 0.85, dy + 34],
        scale: [0.45, 1.08, 0.35],
        rotate: [0, rot * 0.6, rot],
        opacity: [1, 1, 0],
      },
      { duration: (durationMs + (i % 4) * 45) / 1000, ease: EASE_CURVES.out },
    );

    const cleanup = () => {
      if (shard.parentNode) shard.remove();
    };
    if (ctrl && typeof ctrl.then === 'function') ctrl.then(cleanup, cleanup);
    setTimeout(cleanup, durationMs + 320);
  }

  return created;
}

export function spawnShockwave(originEl, color = '#F59E0B') {
  const layer = getFxLayer();
  if (!layer || !originEl) return null;
  const r = originEl.getBoundingClientRect();
  if (!r.width && !r.height) return null;

  const ring = document.createElement('span');
  ring.className = 'fx-shockwave';
  const size = Math.max(r.width, r.height, 32);
  ring.style.width = `${size}px`;
  ring.style.height = `${size}px`;
  ring.style.left = `${r.left + r.width / 2 - size / 2}px`;
  ring.style.top = `${r.top + r.height / 2 - size / 2}px`;
  ring.style.borderColor = color;

  layer.appendChild(ring);
  const durationSec = prefersReducedMotion() ? 0.16 : 0.44;
  const ctrl = safeMotionAnimate(
    ring,
    { scale: [0.8, 1.95], opacity: [0.85, 0] },
    { duration: durationSec, ease: EASE_CURVES.out },
  );

  const cleanup = () => {
    if (ring.parentNode) ring.remove();
  };
  if (ctrl && typeof ctrl.then === 'function') ctrl.then(cleanup, cleanup);
  setTimeout(cleanup, Math.round(durationSec * 1000) + 120);
  return ring;
}

export function animateSvgCheck(svgEl) {
  if (!svgEl) return;
  const paths = svgEl.querySelectorAll('path, polyline');
  const durationSec = prefersReducedMotion() ? 0.12 : 0.28;
  paths.forEach((p) => {
    const len = typeof p.getTotalLength === 'function' ? p.getTotalLength() : 28;
    p.style.strokeDasharray = String(len);
    p.style.strokeDashoffset = String(len);
    const ctrl = safeMotionAnimate(
      p,
      { strokeDashoffset: [len, 0] },
      { duration: durationSec, ease: EASE_CURVES.out },
    );
    if (!ctrl) p.style.strokeDashoffset = '0';
  });
}

export function animateNumberPop(el) {
  if (!el) return null;
  const reduced = prefersReducedMotion();
  const ctrl = safeMotionAnimate(
    el,
    reduced ? { opacity: [0.75, 1] } : { scale: [0.9, 1.12, 1] },
    reduced ? { duration: 0.12, ease: EASE_CURVES.out } : SPRING_PRESETS.delight,
  );
  markAnimated(el, 'number-pop');
  return ctrl;
}

// Choreographed GSAP stagger entrance (composite-only y/scale/opacity, never scale(0))
export function animateStaggerCards(elements, { stepMs = 40, distanceY = 10 } = {}) {
  const list = Array.from(elements || []);
  if (list.length === 0) return null;

  return runGsapMotion(({ reduce, isCompact }) => {
    const tl = gsap.timeline({ defaults: { ease: 'power3.out', overwrite: 'auto' } });
    if (reduce) {
      tl.fromTo(list, { opacity: 0 }, { opacity: 1, duration: 0.14, clearProps: 'opacity' });
    } else {
      tl.fromTo(
        list,
        { opacity: 0, y: isCompact ? Math.min(6, distanceY) : distanceY, scale: 0.96 },
        {
          opacity: 1,
          y: 0,
          scale: 1,
          duration: 0.28,
          stagger: Math.min(stepMs, 65) / 1000,
          clearProps: 'transform,opacity',
        },
      );
    }
    list.forEach((el) => markAnimated(el, 'stagger'));
    return tl;
  });
}
