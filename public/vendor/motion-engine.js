import { animate, spring, stagger } from './motion.min.js';

// Liquid Glass pastel celebration palette
export const CONFETTI_COLORS = [
  '#F68D77', // coral-peach
  '#B8A2FF', // lavender
  '#7EE0B8', // mint
  '#FFC48C', // peach
  '#8AD4FF', // sky
  '#FFA8C5', // rose
  '#FFE28A', // lemon
  '#9BB5FF', // periwinkle
];

// Apple / Emil design-engineering motion tokens
export const EASE_CURVES = {
  out: [0.23, 1, 0.32, 1],
  inOut: [0.77, 0, 0.175, 1],
  drawer: [0.32, 0.72, 0, 1],
};

export const SPRING_PRESETS = {
  // Critically damped default for UI transitions (Apple bounce: 0)
  ui: { type: 'spring', bounce: 0, duration: 0.28 },
  // Snappy press feedback (<100ms)
  press: { duration: 0.08, ease: EASE_CURVES.out },
  // Tactile spring release with subtle momentum
  release: { type: 'spring', bounce: 0.25, duration: 0.34 },
  // Playful delight / completion bounce
  delight: { type: 'spring', bounce: 0.25, duration: 0.42 },
  // Modal / sheet critically damped spring
  modal: { type: 'spring', bounce: 0, duration: 0.32 },
  // Segmented pill indicator slide
  pill: { type: 'spring', bounce: 0.12, duration: 0.28 },
};

const activePressControls = new WeakMap();

export { animate as motionAnimate, spring as motionSpring, stagger as motionStagger };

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
 * Backward-compatible spring helper:
 * - Accepts Motion target objects (e.g. { scale: 1, opacity: 1 }) -> real Motion spring
 * - Accepts legacy WAAPI keyframe arrays (e.g. [{ transform: '...' }, ...]) -> WAAPI with strong ease-out
 */
export function animateSpring(el, keyframesOrTarget, options = {}) {
  if (!el) return null;
  const reduced = prefersReducedMotion();

  // Motion-native object target path (preferred)
  if (!Array.isArray(keyframesOrTarget) && typeof keyframesOrTarget === 'object') {
    const durationSec = reduced
      ? Math.min(0.14, (options.duration ?? 280) / 1000)
      : (options.duration ?? 300) / 1000;
    const delaySec = reduced ? 0 : (options.delay ?? 0) / 1000;
    const bounce = reduced ? 0 : (options.bounce ?? 0);

    const motionOpts = reduced
      ? { duration: durationSec, delay: delaySec, ease: EASE_CURVES.out }
      : {
          type: 'spring',
          bounce,
          duration: durationSec,
          delay: delaySec,
        };

    const ctrl = safeMotionAnimate(el, keyframesOrTarget, motionOpts);
    if (options.animType) markAnimated(el, options.animType);
    return ctrl;
  }

  // Legacy WAAPI keyframe array path
  if (typeof el.animate !== 'function') return null;
  const keyframes = keyframesOrTarget;
  const duration = reduced ? Math.min(120, options.duration ?? 280) : (options.duration ?? 280);
  const easing = options.easing || 'cubic-bezier(0.23, 1, 0.32, 1)';
  const delay = reduced ? 0 : (options.delay ?? 0);
  const fill = options.fill || 'none';

  const frames =
    reduced && keyframes.length >= 2
      ? [keyframes[0], keyframes[keyframes.length - 1]]
      : keyframes;

  try {
    const anim = el.animate(frames, {
      duration,
      easing,
      delay,
      fill,
    });
    if (options.animType) {
      markAnimated(el, options.animType);
    }
    return anim;
  } catch {
    return null;
  }
}

export function animateElastic(el, scalePeak = 1.12, duration = 380, animType = 'elastic') {
  if (!el) return null;
  const reduced = prefersReducedMotion();
  if (reduced) {
    const ctrl = safeMotionAnimate(
      el,
      { opacity: [0.82, 1] },
      { duration: 0.14, ease: EASE_CURVES.out },
    );
    if (animType) markAnimated(el, animType);
    return ctrl;
  }

  // Real Motion spring with bounce for celebratory/tactile pop
  const peak = Math.max(1.02, Math.min(1.24, scalePeak));
  const ctrl = safeMotionAnimate(
    el,
    { scale: [0.92, peak, 1] },
    {
      type: 'spring',
      bounce: 0.25,
      duration: Math.max(0.22, duration / 1000),
    },
  );
  if (animType) markAnimated(el, animType);
  return ctrl;
}

export function spawnSpecularGlint(el, event = null) {
  if (!el || prefersReducedMotion()) return null;
  const rect = el.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;

  const computedPos = window.getComputedStyle(el).position;
  if (computedPos === 'static') {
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
    'background:linear-gradient(105deg,rgba(255,255,255,0) 15%,rgba(255,255,255,0.55) 50%,rgba(255,255,255,0) 85%);' +
    'transform:translateX(-120%);pointer-events:none;';

  host.appendChild(sheen);
  el.appendChild(host);

  const ctrl = safeMotionAnimate(
    sheen,
    {
      x: [`${startOffset}%`, '220%'],
      opacity: [0, 0.85, 0],
    },
    { duration: 0.42, ease: EASE_CURVES.out },
  );

  const cleanup = () => {
    if (host.parentNode) host.remove();
  };
  if (ctrl && typeof ctrl.then === 'function') {
    ctrl.then(cleanup, cleanup);
  }
  setTimeout(cleanup, 520);
  return host;
}

export function animatePressDown(el, { scale = 0.96 } = {}) {
  if (!el) return null;
  const prev = activePressControls.get(el);
  if (prev && typeof prev.stop === 'function') {
    try {
      prev.stop();
    } catch {
      // ignore
    }
  }

  const reduced = prefersReducedMotion();
  const target = reduced ? { opacity: 0.86 } : { scale };
  const ctrl = safeMotionAnimate(el, target, SPRING_PRESETS.press);
  if (ctrl) activePressControls.set(el, ctrl);
  markAnimated(el, 'press-down');
  return ctrl;
}

export function animatePressUp(
  el,
  { bounce = 0.25, glint = true, cancelled = false, event = null } = {},
) {
  if (!el) return null;
  const prev = activePressControls.get(el);
  if (prev && typeof prev.stop === 'function') {
    try {
      prev.stop();
    } catch {
      // ignore
    }
  }

  const reduced = prefersReducedMotion();
  const target = reduced ? { opacity: 1 } : { scale: 1 };
  const opts = reduced
    ? { duration: 0.12, ease: EASE_CURVES.out }
    : {
        type: 'spring',
        bounce: cancelled ? 0 : bounce,
        duration: cancelled ? 0.22 : 0.34,
      };

  const ctrl = safeMotionAnimate(el, target, opts);
  if (ctrl) activePressControls.set(el, ctrl);
  if (glint && !cancelled && !reduced) {
    spawnSpecularGlint(el, event);
  }
  markAnimated(el, cancelled ? 'press-cancel' : 'press-release');
  return ctrl;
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
  const reduced = prefersReducedMotion();
  const ctrl = safeMotionAnimate(
    el,
    reduced
      ? { opacity: [0, 1] }
      : { opacity: [0, 1], scale: [0.95, 1], y: [12, 0] },
    reduced ? { duration: 0.14, ease: EASE_CURVES.out } : SPRING_PRESETS.modal,
  );
  markAnimated(el, 'modal-enter');
  return ctrl;
}

export function animateViewEnter(el) {
  if (!el) return null;
  const reduced = prefersReducedMotion();
  const ctrl = safeMotionAnimate(
    el,
    reduced
      ? { opacity: [0, 1] }
      : { opacity: [0, 1], scale: [0.985, 1], y: [8, 0] },
    reduced ? { duration: 0.12, ease: EASE_CURVES.out } : SPRING_PRESETS.ui,
  );
  markAnimated(el, 'view-enter');
  return ctrl;
}

export function animateTimerStart(cardEl, fillEl = null) {
  if (!cardEl) return null;
  const reduced = prefersReducedMotion();
  const fill = fillEl || cardEl.querySelector?.('.habit-liquid-fill');

  if (fill) {
    safeMotionAnimate(
      fill,
      { opacity: [0.72, 1] },
      { duration: reduced ? 0.1 : 0.22, ease: EASE_CURVES.out },
    );
  }

  const ctrl = safeMotionAnimate(
    cardEl,
    reduced ? { opacity: [0.92, 1] } : { scale: [0.985, 1] },
    reduced ? { duration: 0.12, ease: EASE_CURVES.out } : SPRING_PRESETS.release,
  );
  if (!reduced) spawnSpecularGlint(cardEl);
  markAnimated(cardEl, 'timer-start');
  return ctrl;
}

export function animateTimerPause(cardEl, fillEl = null) {
  if (!cardEl) return null;
  const reduced = prefersReducedMotion();
  const fill = fillEl || cardEl.querySelector?.('.habit-liquid-fill');

  if (fill) {
    safeMotionAnimate(
      fill,
      { opacity: 0.84 },
      { duration: reduced ? 0.1 : 0.18, ease: EASE_CURVES.out },
    );
  }

  const ctrl = safeMotionAnimate(
    cardEl,
    reduced ? { opacity: [0.94, 1] } : { scale: [0.992, 1] },
    reduced ? { duration: 0.1, ease: EASE_CURVES.out } : SPRING_PRESETS.ui,
  );
  markAnimated(cardEl, 'timer-pause');
  return ctrl;
}

export function animateTimerComplete(
  cardEl,
  { fillEl = null, ringEl = null, color = null, confettiCount = 22 } = {},
) {
  const reduced = prefersReducedMotion();
  const fill = fillEl || cardEl?.querySelector?.('.habit-liquid-fill');
  const ring =
    ringEl ||
    (typeof document !== 'undefined'
      ? document.querySelector('.rail-ring-card svg, .progress-ring, [data-testid="progress-ring"]')
      : null);

  let resolvedColor = color;
  if (!resolvedColor && cardEl && typeof window !== 'undefined') {
    resolvedColor =
      window.getComputedStyle(cardEl).getPropertyValue('--habit-color').trim() || '#F68D77';
  }
  resolvedColor = resolvedColor || '#F68D77';

  // 1. Liquid flash on the fill bar
  if (fill) {
    safeMotionAnimate(
      fill,
      { opacity: [1, 0.62, 1] },
      { duration: reduced ? 0.16 : 0.38, ease: EASE_CURVES.out },
    );
  }

  // 2. Card tactile completion pop + specular glint
  let ctrl = null;
  if (cardEl) {
    ctrl = safeMotionAnimate(
      cardEl,
      reduced ? { opacity: [0.88, 1] } : { scale: [0.97, 1.025, 1] },
      reduced ? { duration: 0.16, ease: EASE_CURVES.out } : SPRING_PRESETS.delight,
    );
    if (!reduced) spawnSpecularGlint(cardEl);
    spawnShockwave(cardEl, resolvedColor);
    burstParticles(cardEl, {
      count: confettiCount,
      spread: 120,
      colors: CONFETTI_COLORS,
    });
    markAnimated(cardEl, 'timer-complete');
  }

  // 3. Multi-segment progress ring pop
  if (ring && !reduced) {
    safeMotionAnimate(ring, { scale: [0.94, 1.06, 1] }, SPRING_PRESETS.delight);
    markAnimated(ring, 'ring-pop');
  }

  return ctrl;
}

export function spawnRipple(el, event, color = 'rgba(255, 255, 255, 0.45)') {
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

  const computedPos = window.getComputedStyle(el).position;
  if (computedPos === 'static') {
    el.style.position = 'relative';
  }
  el.appendChild(wave);
  markAnimated(el, 'ripple');

  const durationSec = prefersReducedMotion() ? 0.16 : 0.46;
  const ctrl = safeMotionAnimate(
    wave,
    { scale: [0.2, 1], opacity: [0.72, 0] },
    { duration: durationSec, ease: EASE_CURVES.out },
  );

  const cleanup = () => {
    if (wave.parentNode) wave.remove();
  };
  if (ctrl && typeof ctrl.then === 'function') {
    ctrl.then(cleanup, cleanup);
  }
  setTimeout(cleanup, Math.round(durationSec * 1000) + 120);
  return wave;
}

function getFxLayer() {
  return document.getElementById('fx-layer') || document.body;
}

function getOriginCoords(originElOrPoint) {
  if (!originElOrPoint) {
    return { x: window.innerWidth / 2, y: window.innerHeight / 3 };
  }
  if (typeof originElOrPoint.x === 'number' && typeof originElOrPoint.y === 'number') {
    return originElOrPoint;
  }
  if (typeof originElOrPoint.getBoundingClientRect === 'function') {
    const r = originElOrPoint.getBoundingClientRect();
    if (r.width || r.height) {
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }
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
    const color = colors[i % colors.length];
    const size = isStar ? 8 + (i % 3) * 2 : 6 + (i % 4) * 2;
    const h = isStar ? size : Math.max(4, size * 0.65);
    shard.style.left = `${x - size / 2}px`;
    shard.style.top = `${y - h / 2}px`;
    shard.style.width = `${size}px`;
    shard.style.height = `${h}px`;
    shard.style.background = color;

    const angle = (Math.PI * 2 * i) / count + ((i % 3) - 1) * 0.18;
    const dist = spread * (0.45 + ((i * 37) % 100) / 150);
    const dx = Math.cos(angle) * dist;
    const dy = Math.sin(angle) * dist - (opts.lift ?? 26);
    const rot = (i % 2 === 0 ? 1 : -1) * (140 + ((i * 53) % 220));

    layer.appendChild(shard);
    created.push(shard);

    const shardDurationSec = (durationMs + (i % 4) * 45) / 1000;
    const ctrl = safeMotionAnimate(
      shard,
      {
        x: [0, dx * 0.72, dx],
        y: [0, dy * 0.85, dy + 34],
        scale: [0.45, 1.08, 0.35],
        rotate: [0, rot * 0.6, rot],
        opacity: [1, 1, 0],
      },
      {
        duration: shardDurationSec,
        ease: EASE_CURVES.out,
      },
    );

    const cleanup = () => {
      if (shard.parentNode) shard.remove();
    };
    if (ctrl && typeof ctrl.then === 'function') {
      ctrl.then(cleanup, cleanup);
    }
    setTimeout(cleanup, durationMs + 320);
  }

  return created;
}

export function spawnShockwave(originEl, color = '#F68D77') {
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
  if (ctrl && typeof ctrl.then === 'function') {
    ctrl.then(cleanup, cleanup);
  }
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
    if (!ctrl) {
      p.style.strokeDashoffset = '0';
    }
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

export function animateStaggerCards(elements, { stepMs = 42, distanceY = 10 } = {}) {
  const list = Array.from(elements || []);
  if (list.length === 0) return null;
  const reduced = prefersReducedMotion();
  const maxStagger = Math.min(stepMs, 65) / 1000;

  const ctrl = safeMotionAnimate(
    list,
    reduced
      ? { opacity: [0, 1] }
      : { opacity: [0, 1], y: [distanceY, 0], scale: [0.96, 1] },
    reduced
      ? { duration: 0.14, ease: EASE_CURVES.out }
      : {
          type: 'spring',
          bounce: 0,
          duration: 0.3,
          delay: stagger(maxStagger, { startDelay: 0 }),
        },
  );
  list.forEach((el) => markAnimated(el, 'stagger'));
  return ctrl;
}
