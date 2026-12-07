const CONFETTI_COLORS = [
  '#FF5C77', // coral
  '#FF9F1C', // amber
  '#F5B700', // sun
  '#10C997', // mint
  '#0EA5E9', // sky
  '#6366F1', // indigo
  '#8B5CF6', // violet
  '#EC4899', // pink
];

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

export function animateSpring(el, keyframes, options = {}) {
  if (!el || typeof el.animate !== 'function') return null;
  const reduced = prefersReducedMotion();
  const duration = reduced ? Math.min(120, options.duration ?? 320) : (options.duration ?? 320);
  const easing = options.easing || 'cubic-bezier(0.34, 1.56, 0.64, 1)';
  const delay = reduced ? 0 : (options.delay ?? 0);
  const fill = options.fill || 'none';

  const frames = reduced && keyframes.length >= 2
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

export function animateElastic(el, scalePeak = 1.16, duration = 420, animType = 'elastic') {
  return animateSpring(
    el,
    [
      { transform: 'scale(0.84)' },
      { transform: `scale(${scalePeak})`, offset: 0.45 },
      { transform: 'scale(0.95)', offset: 0.75 },
      { transform: 'scale(1)' },
    ],
    {
      duration,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      animType,
    },
  );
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

  const duration = prefersReducedMotion() ? 180 : 520;
  if (typeof wave.animate === 'function') {
    const anim = wave.animate(
      [
        { transform: 'scale(0.15)', opacity: 0.78 },
        { transform: 'scale(1)', opacity: 0 },
      ],
      { duration, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' },
    );
    anim.onfinish = () => wave.remove();
    setTimeout(() => {
      if (wave.parentNode) wave.remove();
    }, duration + 80);
  } else {
    setTimeout(() => wave.remove(), duration);
  }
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
  const duration = reduced ? 320 : (opts.duration ?? 780);
  const colors = Array.isArray(opts.colors) && opts.colors.length ? opts.colors : CONFETTI_COLORS;
  const created = [];

  for (let i = 0; i < count; i++) {
    const shard = document.createElement('span');
    const isStar = i % 4 === 0;
    shard.className = `confetti-particle${isStar ? ' is-star' : ''}`;
    const color = colors[i % colors.length];
    const size = isStar ? 8 + (i % 3) * 2 : 6 + (i % 4) * 2;
    shard.style.left = `${x}px`;
    shard.style.top = `${y}px`;
    shard.style.width = `${size}px`;
    shard.style.height = `${isStar ? size : Math.max(4, size * 0.65)}px`;
    shard.style.background = color;

    const angle = (Math.PI * 2 * i) / count + ((i % 3) - 1) * 0.18;
    const dist = spread * (0.45 + ((i * 37) % 100) / 150);
    const dx = Math.cos(angle) * dist;
    const dy = Math.sin(angle) * dist - (opts.lift ?? 26);
    const rot = (i % 2 === 0 ? 1 : -1) * (140 + ((i * 53) % 220));

    layer.appendChild(shard);
    created.push(shard);

    if (typeof shard.animate === 'function') {
      const anim = shard.animate(
        [
          { transform: 'translate(-50%, -50%) scale(0.4) rotate(0deg)', opacity: 1 },
          {
            transform: `translate(calc(-50% + ${(dx * 0.72).toFixed(1)}px), calc(-50% + ${(dy * 0.85).toFixed(1)}px)) scale(1.1) rotate(${(rot * 0.6).toFixed(0)}deg)`,
            opacity: 1,
            offset: 0.55,
          },
          {
            transform: `translate(calc(-50% + ${dx.toFixed(1)}px), calc(-50% + ${(dy + 34).toFixed(1)}px)) scale(0.35) rotate(${rot.toFixed(0)}deg)`,
            opacity: 0,
          },
        ],
        {
          duration: duration + (i % 4) * 45,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          fill: 'forwards',
        },
      );
      anim.onfinish = () => shard.remove();
      setTimeout(() => {
        if (shard.parentNode) shard.remove();
      }, duration + 300);
    } else {
      setTimeout(() => shard.remove(), duration);
    }
  }

  return created;
}

export function spawnShockwave(originEl, color = '#6366F1') {
  const layer = getFxLayer();
  if (!layer || !originEl) return null;
  const r = originEl.getBoundingClientRect();
  if (!r.width && !r.height) return null;

  const ring = document.createElement('span');
  ring.className = 'fx-shockwave';
  const size = Math.max(r.width, r.height, 32);
  ring.style.width = `${size}px`;
  ring.style.height = `${size}px`;
  ring.style.left = `${r.left + r.width / 2}px`;
  ring.style.top = `${r.top + r.height / 2}px`;
  ring.style.borderColor = color;

  layer.appendChild(ring);
  const duration = prefersReducedMotion() ? 180 : 480;
  if (typeof ring.animate === 'function') {
    const anim = ring.animate(
      [
        { transform: 'translate(-50%, -50%) scale(0.75)', opacity: 0.9 },
        { transform: 'translate(-50%, -50%) scale(2.15)', opacity: 0 },
      ],
      { duration, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' },
    );
    anim.onfinish = () => ring.remove();
    setTimeout(() => {
      if (ring.parentNode) ring.remove();
    }, duration + 80);
  } else {
    setTimeout(() => ring.remove(), duration);
  }
  return ring;
}

export function animateSvgCheck(svgEl) {
  if (!svgEl) return;
  const paths = svgEl.querySelectorAll('path, polyline');
  paths.forEach((p) => {
    const len = typeof p.getTotalLength === 'function' ? p.getTotalLength() : 28;
    p.style.strokeDasharray = String(len);
    p.style.strokeDashoffset = String(len);
    if (typeof p.animate === 'function') {
      p.animate(
        [{ strokeDashoffset: len }, { strokeDashoffset: 0 }],
        {
          duration: prefersReducedMotion() ? 120 : 300,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          fill: 'forwards',
        },
      );
    } else {
      p.style.strokeDashoffset = '0';
    }
  });
}

export function animateNumberPop(el) {
  if (!el) return null;
  return animateSpring(
    el,
    [
      { transform: 'scale(0.86)' },
      { transform: 'scale(1.14)', offset: 0.5 },
      { transform: 'scale(1)' },
    ],
    { duration: 280, animType: 'number-pop' },
  );
}

export function animateStaggerCards(elements, { stepMs = 45, distanceY = 12 } = {}) {
  const list = Array.from(elements || []);
  if (list.length === 0) return;
  const reduced = prefersReducedMotion();

  list.forEach((el, idx) => {
    const delay = reduced ? 0 : Math.min(idx * stepMs, 360);
    animateSpring(
      el,
      [
        { opacity: 0, transform: `translateY(${reduced ? 0 : distanceY}px) scale(0.97)` },
        { opacity: 1, transform: 'translateY(0) scale(1)' },
      ],
      {
        duration: reduced ? 120 : 300,
        delay,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        fill: 'backwards',
        animType: 'stagger',
      },
    );
  });
}
