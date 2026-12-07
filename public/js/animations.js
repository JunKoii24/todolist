import {
  animateElastic,
  animateNumberPop,
  animateSpring,
  animateStaggerCards,
  animateSvgCheck,
  burstParticles,
  markAnimated,
  spawnRipple,
  spawnShockwave,
} from '../vendor/motion-engine.js';
import { renderMascot } from './mascots.js';

export function createAnimationController() {
  let celebrationTimeout = null;
  let activeCelebrationNode = null;

  const pending = {
    checkPopId: null,
    counterPopId: null,
    modalOpenedTestId: null,
    staggerList: false,
    staggerInsights: false,
    confettiTargetSelector: null,
    celebrateBanner: null,
  };

  function queue(updates = {}) {
    if (updates.checkPopId) pending.checkPopId = updates.checkPopId;
    if (updates.counterPopId) pending.counterPopId = updates.counterPopId;
    if (updates.modalOpenedTestId) pending.modalOpenedTestId = updates.modalOpenedTestId;
    if (updates.staggerList) pending.staggerList = true;
    if (updates.staggerInsights) pending.staggerInsights = true;
    if (updates.confettiTargetSelector) pending.confettiTargetSelector = updates.confettiTargetSelector;
    if (updates.celebrateBanner) pending.celebrateBanner = updates.celebrateBanner;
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

    animateSpring(
      banner,
      [
        { opacity: 0, transform: 'translateY(-10px) scale(0.95)' },
        { opacity: 1, transform: 'translateY(1px) scale(1.01)', offset: 0.7 },
        { opacity: 1, transform: 'translateY(0) scale(1)' },
      ],
      { duration: 360, animType: 'celebration-enter' },
    );

    celebrationTimeout = setTimeout(() => {
      if (activeCelebrationNode !== banner) return;
      if (typeof banner.animate === 'function') {
        const anim = banner.animate(
          [
            { opacity: 1, transform: 'translateY(0) scale(1)' },
            { opacity: 0, transform: 'translateY(-8px) scale(0.96)' },
          ],
          { duration: 220, easing: 'ease-out', fill: 'forwards' },
        );
        anim.onfinish = () => {
          if (activeCelebrationNode === banner) clearActiveCelebration();
        };
        setTimeout(() => {
          if (activeCelebrationNode === banner) clearActiveCelebration();
        }, 280);
      } else {
        clearActiveCelebration();
      }
    }, 3500);
  }

  function handlePointerFeedback(e) {
    const btn = e.target.closest(
      '.btn, .sidebar-action-btn, .icon-btn, .habit-check-btn, .counter-btn, .nav-item, .filter-pill, .timer-btn, .color-swatch, .icon-option, .weekday-pill, .preset-pill, .calendar-day',
    );
    if (!btn || btn.disabled) return;

    const isPrimary = btn.classList.contains('btn-primary') || btn.classList.contains('filter-pill') && btn.classList.contains('active');
    const rippleColor = isPrimary
      ? 'rgba(255, 255, 255, 0.42)'
      : 'rgba(99, 102, 241, 0.22)';

    spawnRipple(btn, e, rippleColor);

    if (btn.classList.contains('btn-primary')) {
      animateSpring(
        btn,
        [
          { transform: 'translateY(-1px) scale(0.95)' },
          { transform: 'translateY(-2px) scale(1.04)', offset: 0.55 },
          { transform: 'translateY(0) scale(1)' },
        ],
        { duration: 300, animType: 'cta-press' },
      );
    } else if (
      btn.classList.contains('btn-secondary') ||
      btn.classList.contains('btn-danger') ||
      btn.classList.contains('sidebar-action-btn') ||
      btn.classList.contains('timer-btn')
    ) {
      animateSpring(
        btn,
        [
          { transform: 'scale(0.95)' },
          { transform: 'scale(1.03)', offset: 0.55 },
          { transform: 'scale(1)' },
        ],
        { duration: 260, animType: 'btn-spring' },
      );
    } else if (btn.classList.contains('icon-btn') || btn.classList.contains('counter-btn')) {
      animateSpring(
        btn,
        [
          { transform: 'scale(0.88)' },
          { transform: 'scale(1.12)', offset: 0.55 },
          { transform: 'scale(1)' },
        ],
        { duration: 240, animType: 'icon-bounce' },
      );
    } else if (btn.classList.contains('nav-item') || btn.classList.contains('filter-pill')) {
      animateSpring(
        btn,
        [
          { transform: 'scale(0.96)' },
          { transform: 'scale(1.03)', offset: 0.55 },
          { transform: 'scale(1)' },
        ],
        { duration: 230, animType: 'pill-glide' },
      );
    } else if (
      btn.classList.contains('color-swatch') ||
      btn.classList.contains('icon-option') ||
      btn.classList.contains('weekday-pill') ||
      btn.classList.contains('preset-pill')
    ) {
      animateElastic(btn, 1.16, 280, 'picker-pop');
    } else {
      markAnimated(btn, 'tap');
    }
  }

  function attach(root) {
    if (!root || root._animAttached) return;
    root._animAttached = true;
    root.addEventListener('click', handlePointerFeedback, { passive: true });
  }

  function flush(root = document) {
    if (!root) return;

    if (pending.staggerList) {
      pending.staggerList = false;
      const cards = root.querySelectorAll('.habit-card, .widget-item');
      animateStaggerCards(cards, { stepMs: 42, distanceY: 12 });
    }

    if (pending.staggerInsights) {
      pending.staggerInsights = false;
      const items = root.querySelectorAll('.kpi-card, .chart-card');
      animateStaggerCards(items, { stepMs: 55, distanceY: 14 });
      const trendPath = root.querySelector('.trend-line-path');
      if (trendPath) {
        animateSvgCheck(trendPath.closest('svg'));
      }
      const bars = root.querySelectorAll('.weekday-bar-rect');
      bars.forEach((bar, i) => {
        animateSpring(
          bar,
          [
            { transform: 'scaleY(0.15)', opacity: 0.5 },
            { transform: 'scaleY(1)', opacity: 1 },
          ],
          { duration: 360, delay: i * 35, fill: 'backwards', animType: 'bar-grow' },
        );
      });
    }

    if (pending.modalOpenedTestId) {
      const testId = pending.modalOpenedTestId;
      pending.modalOpenedTestId = null;
      const modalCard = root.querySelector(`[data-testid="${testId}"]`);
      if (modalCard) {
        animateSpring(
          modalCard,
          [
            { opacity: 0, transform: 'translateY(18px) scale(0.92)' },
            { opacity: 1, transform: 'translateY(-2px) scale(1.01)', offset: 0.72 },
            { opacity: 1, transform: 'translateY(0) scale(1)' },
          ],
          { duration: 310, animType: 'modal-enter' },
        );
      }
    }

    if (pending.checkPopId) {
      const id = pending.checkPopId;
      pending.checkPopId = null;
      const btn = root.querySelector(`[data-testid="habit-toggle-${id}"]`);
      if (btn) {
        animateElastic(btn, 1.22, 420, 'check-pop');
        const card = btn.closest('.habit-card, .widget-item');
        const color = card ? getComputedStyle(card).getPropertyValue('--habit-color').trim() : '#10C997';
        if (btn.classList.contains('checked')) {
          const svg = btn.querySelector('svg');
          if (svg) animateSvgCheck(svg);
          spawnShockwave(btn, color || '#10C997');
          burstParticles(btn, { count: 18, spread: 95 });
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
        if (card && card.classList.contains('completed')) {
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
  };
}
