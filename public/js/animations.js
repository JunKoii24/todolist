import {
  EASE_CURVES,
  SPRING_PRESETS,
  animateCrystalToggle,
  animateDashboardEntrance,
  animateElastic,
  animateModalEnter,
  animateNumberPop,
  animatePressDown,
  animatePressUp,
  animateSegmentedIndicator,
  animateSpring,
  animateStaggerCards,
  animateSvgCheck,
  animateTimerComplete,
  animateTimerPause,
  animateTimerStart,
  animateViewEnter,
  burstParticles,
  gsap,
  markAnimated,
  motionAnimate,
  prefersReducedMotion,
  spawnRipple,
  spawnShockwave,
  spawnSpecularGlint,
} from '../vendor/motion-engine.js';
import { renderMascot } from './mascots.js';

export {
  EASE_CURVES,
  SPRING_PRESETS,
  animateCrystalToggle,
  animateDashboardEntrance,
  animateElastic,
  animateModalEnter,
  animateNumberPop,
  animatePressDown,
  animatePressUp,
  animateSegmentedIndicator,
  animateSpring,
  animateStaggerCards,
  animateSvgCheck,
  animateTimerComplete,
  animateTimerPause,
  animateTimerStart,
  animateViewEnter,
  burstParticles,
  gsap,
  spawnRipple,
  spawnShockwave,
  spawnSpecularGlint,
};

const INTERACTIVE_SELECTOR = [
  '.btn',
  '.btn-coral-cta',
  '.btn-neu-plus',
  '.crystal-theme-toggle',
  '.mascot-fab',
  '.sidebar-action-btn',
  '.quick-circle-btn',
  '.glass-icon-circle',
  '.icon-btn',
  '.habit-check-btn',
  '.counter-btn',
  '.nav-item',
  '.filter-pill',
  '.segmented-tab',
  '.date-step-btn',
  '.date-nav',
  '.timer-btn',
  '.color-swatch',
  '.icon-option',
  '.weekday-pill',
  '.preset-pill',
  '.calendar-day',
].join(', ');

const SMALL_ICON_SELECTOR =
  '.icon-btn, .counter-btn, .btn-neu-plus, .quick-circle-btn, .glass-icon-circle, .date-nav, .color-swatch, .icon-option';

export function createAnimationController() {
  let celebrationTimeout = null;
  let activeCelebrationNode = null;
  let pressedEl = null;

  const pending = {
    checkPopId: null,
    counterPopId: null,
    modalOpenedTestId: null,
    staggerList: false,
    staggerInsights: false,
    dashboardEntrance: false,
    confettiTargetSelector: null,
    celebrateBanner: null,
    viewEnterSelector: null,
    timerCompleteId: null,
    segmentedIndicator: null,
  };

  function queue(updates = {}) {
    if (updates.checkPopId) pending.checkPopId = updates.checkPopId;
    if (updates.counterPopId) pending.counterPopId = updates.counterPopId;
    if (updates.modalOpenedTestId) pending.modalOpenedTestId = updates.modalOpenedTestId;
    if (updates.staggerList) pending.staggerList = true;
    if (updates.staggerInsights) pending.staggerInsights = true;
    if (updates.dashboardEntrance) pending.dashboardEntrance = true;
    if (updates.confettiTargetSelector) pending.confettiTargetSelector = updates.confettiTargetSelector;
    if (updates.celebrateBanner) pending.celebrateBanner = updates.celebrateBanner;
    if (updates.viewEnterSelector) pending.viewEnterSelector = updates.viewEnterSelector;
    if (updates.timerCompleteId) pending.timerCompleteId = updates.timerCompleteId;
    if (updates.segmentedIndicator) pending.segmentedIndicator = updates.segmentedIndicator;
  }

  function getCelebrationHost(root = document) {
    return (
      (root && typeof root.querySelector === 'function' ? root.querySelector('#celebration-slot') : null) ||
      document.getElementById('celebration-slot') ||
      document.getElementById('celebration-layer')
    );
  }

  function syncCelebrationSlot(root = document) {
    if (!activeCelebrationNode) return;
    const host = getCelebrationHost(root);
    if (host && activeCelebrationNode.parentNode !== host) {
      host.appendChild(activeCelebrationNode);
    }
  }

  function clearActiveCelebration() {
    if (activeCelebrationNode && activeCelebrationNode.parentNode) {
      activeCelebrationNode.remove();
    }
    activeCelebrationNode = null;
  }

  function showCelebrationBanner({ title, subtitle = '' }) {
    const host = getCelebrationHost(document);
    if (!host) return;

    clearTimeout(celebrationTimeout);
    clearActiveCelebration();

    const banner = document.createElement('div');
    banner.className = 'celebration-banner';
    banner.setAttribute('role', 'status');
    banner.innerHTML = `
      ${renderMascot('celebration', { id: 'banner' })}
      <div class="celebration-copy">
        <div class="celebration-title"></div>
        ${subtitle ? '<div class="celebration-subtitle"></div>' : ''}
      </div>
    `;
    const titleEl = banner.querySelector('.celebration-title');
    if (titleEl) titleEl.textContent = String(title ?? '');
    const subEl = banner.querySelector('.celebration-subtitle');
    if (subEl) subEl.textContent = String(subtitle ?? '');

    activeCelebrationNode = banner;
    host.appendChild(banner);

    const reduced = prefersReducedMotion();
    try {
      gsap.fromTo(
        banner,
        reduced ? { opacity: 0 } : { opacity: 0, y: -10, scale: 0.95 },
        reduced
          ? { opacity: 1, duration: 0.14, ease: 'power2.out' }
          : { opacity: 1, y: 0, scale: 1, duration: 0.28, ease: 'power3.out', clearProps: 'transform' },
      );
      markAnimated(banner, 'celebration-enter');
    } catch {
      // static fallback
    }

    celebrationTimeout = setTimeout(() => {
      if (activeCelebrationNode !== banner) return;
      try {
        gsap.to(banner, {
          opacity: 0,
          y: reduced ? 0 : -8,
          scale: reduced ? 1 : 0.96,
          duration: reduced ? 0.12 : 0.2,
          ease: 'power2.out',
          onComplete: () => {
            if (activeCelebrationNode === banner) clearActiveCelebration();
          },
        });
        setTimeout(() => {
          if (activeCelebrationNode === banner) clearActiveCelebration();
        }, 280);
      } catch {
        clearActiveCelebration();
      }
    }, 3500);
  }

  function handlePointerDown(e) {
    if (e.button !== undefined && e.button !== 0) return;
    const btn = e.target?.closest?.(INTERACTIVE_SELECTOR);
    if (!btn || btn.disabled) return;

    pressedEl = btn;
    const isSmall = btn.matches(SMALL_ICON_SELECTOR);
    animatePressDown(btn, { scale: isSmall ? 0.92 : 0.96 });
  }

  function releasePressed(e, cancelled = false) {
    if (!pressedEl) return;
    const btn = pressedEl;
    pressedEl = null;
    if (btn.disabled) return;

    if (!cancelled && btn.classList.contains('crystal-theme-toggle')) {
      btn.classList.remove('is-pressed');
      animateCrystalToggle(btn);
      return;
    }

    const isPrimary =
      btn.classList.contains('btn-primary') ||
      btn.classList.contains('btn-coral-cta') ||
      (btn.classList.contains('filter-pill') && btn.classList.contains('active')) ||
      (btn.classList.contains('segmented-tab') && btn.classList.contains('active'));

    const isPicker =
      btn.classList.contains('color-swatch') ||
      btn.classList.contains('icon-option') ||
      btn.classList.contains('weekday-pill') ||
      btn.classList.contains('preset-pill');

    animatePressUp(btn, {
      bounce: cancelled ? 0 : isPicker ? 0.26 : 0.22,
      glint: !cancelled && !btn.classList.contains('calendar-day'),
      cancelled,
      event: e,
    });

    if (!cancelled) {
      const rippleColor = isPrimary
        ? 'rgba(255, 255, 255, 0.42)'
        : 'rgba(245, 158, 11, 0.22)';
      spawnRipple(btn, e, rippleColor);
    }
  }

  function handlePointerUp(e) {
    releasePressed(e, false);
  }

  function handlePointerCancel(e) {
    releasePressed(e, true);
  }

  function handlePointerOut(e) {
    if (!pressedEl) return;
    if (e.target === pressedEl && !pressedEl.contains(e.relatedTarget)) {
      releasePressed(e, true);
    }
  }

  function attach(root) {
    if (!root || root._animAttached) return;
    root._animAttached = true;
    root.addEventListener('pointerdown', handlePointerDown, { passive: true });
    root.addEventListener('pointerup', handlePointerUp, { passive: true });
    root.addEventListener('pointercancel', handlePointerCancel, { passive: true });
    root.addEventListener('pointerout', handlePointerOut, { passive: true });
  }

  function flush(root = document) {
    if (!root) return;

    if (pending.dashboardEntrance) {
      pending.dashboardEntrance = false;
      pending.staggerList = false;
      animateDashboardEntrance(root);
    }

    if (pending.viewEnterSelector) {
      const sel = pending.viewEnterSelector;
      pending.viewEnterSelector = null;
      const viewEl = root.querySelector(sel);
      if (viewEl) animateViewEnter(viewEl);
    }

    if (pending.segmentedIndicator) {
      const { indicatorSelector, activeSelector, containerSelector } = pending.segmentedIndicator;
      pending.segmentedIndicator = null;
      const indicatorEl = indicatorSelector ? root.querySelector(indicatorSelector) : null;
      const activeEl = activeSelector ? root.querySelector(activeSelector) : null;
      const containerEl = containerSelector ? root.querySelector(containerSelector) : null;
      if (indicatorEl && activeEl) {
        animateSegmentedIndicator(indicatorEl, activeEl, containerEl);
      }
    }

    if (pending.staggerList) {
      pending.staggerList = false;
      const cards = root.querySelectorAll('.habit-card, .widget-item');
      animateStaggerCards(cards, { stepMs: 40, distanceY: 10 });
    }

    if (pending.staggerInsights) {
      pending.staggerInsights = false;
      const items = root.querySelectorAll('.kpi-card, .chart-card');
      animateStaggerCards(items, { stepMs: 48, distanceY: 10 });
      const trendPath = root.querySelector('.trend-line-path');
      if (trendPath) animateSvgCheck(trendPath.closest('svg'));
      const bars = Array.from(root.querySelectorAll('.weekday-bar-rect'));
      if (bars.length) {
        const reduced = prefersReducedMotion();
        try {
          gsap.fromTo(
            bars,
            reduced ? { opacity: 0.5 } : { scaleY: 0.15, opacity: 0.5, transformOrigin: 'bottom center' },
            reduced
              ? { opacity: 1, duration: 0.14, ease: 'power2.out' }
              : {
                  scaleY: 1,
                  opacity: 1,
                  duration: 0.34,
                  stagger: 0.035,
                  ease: 'power3.out',
                  clearProps: 'transform',
                },
          );
          bars.forEach((b) => markAnimated(b, 'bar-grow'));
        } catch {
          // ignore
        }
      }
    }

    if (pending.modalOpenedTestId) {
      const testId = pending.modalOpenedTestId;
      pending.modalOpenedTestId = null;
      const modalCard = root.querySelector(`[data-testid="${testId}"]`);
      if (modalCard) animateModalEnter(modalCard);
    }

    if (pending.timerCompleteId) {
      const id = pending.timerCompleteId;
      pending.timerCompleteId = null;
      const card =
        root.querySelector(`[data-habit-id="${id}"]`) ||
        root.querySelector(`[data-testid="habit-card-${id}"]`) ||
        root.querySelector(`[data-testid="habit-liquid-fill-${id}"]`)?.closest('.habit-card, .widget-item');
      if (card) animateTimerComplete(card);
    }

    if (pending.checkPopId) {
      const id = pending.checkPopId;
      pending.checkPopId = null;
      const btn = root.querySelector(`[data-testid="habit-toggle-${id}"]`);
      if (btn) {
        animateElastic(btn, 1.18, 380, 'check-pop');
        const card = btn.closest('.habit-card, .widget-item');
        const color = card ? getComputedStyle(card).getPropertyValue('--habit-color').trim() : '#22C55E';
        if (btn.classList.contains('checked')) {
          const svg = btn.querySelector('svg');
          if (svg) animateSvgCheck(svg);
          spawnShockwave(btn, color || '#22C55E');
          burstParticles(btn, { count: 18, spread: 95 });
          const ring = root.querySelector('.rail-ring-card svg, .progress-ring, [data-testid="progress-ring"]');
          if (ring && !prefersReducedMotion()) {
            try {
              motionAnimate(ring, { scale: [0.95, 1.05, 1] }, SPRING_PRESETS.delight);
            } catch {
              // ignore
            }
          }
        }
      }
    }

    if (pending.counterPopId) {
      const id = pending.counterPopId;
      pending.counterPopId = null;
      const valEl = root.querySelector(`[data-testid="habit-count-${id}"]`);
      if (valEl) {
        animateNumberPop(valEl);
        const card = valEl.closest('.habit-card, .widget-item');
        if (card && (card.classList.contains('completed') || card.classList.contains('is-completed'))) {
          burstParticles(valEl, { count: 18, spread: 95 });
        }
      }
    }

    if (pending.confettiTargetSelector) {
      const sel = pending.confettiTargetSelector;
      pending.confettiTargetSelector = null;
      const target = root.querySelector(sel);
      burstParticles(target || { x: window.innerWidth / 2, y: 180 }, { count: 24, spread: 130 });
    }

    if (pending.celebrateBanner) {
      const banner = pending.celebrateBanner;
      pending.celebrateBanner = null;
      showCelebrationBanner(banner);
    }
  }

  return {
    attach,
    queue,
    flush,
    syncCelebrationSlot,
    showCelebrationBanner,
    burstParticles,
    animateNumberPop,
    animateSpring,
    animateElastic,
    animateSvgCheck,
    animateStaggerCards,
    animateDashboardEntrance,
    animateCrystalToggle,
    animateModalEnter,
    animateViewEnter,
    animateSegmentedIndicator,
    animatePressDown,
    animatePressUp,
    spawnSpecularGlint,
    animateTimerStart,
    animateTimerPause,
    animateTimerComplete,
  };
}
