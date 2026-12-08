export function renderMascot(variant = 'hero', state = {}) {
  const uid = String(state.id || variant).replace(/[^a-zA-Z0-9_-]/g, '');

  if (variant === 'hero') {
    const rate = Math.max(0, Math.min(100, Number(state.completionRate ?? 0)));
    const mood = rate >= 100 ? 'trophy' : rate > 0 ? 'cheering' : 'ready';
    const aura = rate >= 100 ? '#7EE0B8' : rate > 0 ? '#B8A2FF' : '#FFC48C';

    return `
      <div class="mascot-slot mascot-hero-slot" data-testid="mascot-hero" data-mascot="hero" data-mood="${mood}">
        <svg class="mascot-svg mascot-bob" width="60" height="60" viewBox="0 0 80 80" fill="none" aria-hidden="true">
          <defs>
            <linearGradient id="habi-hero-body-${uid}" x1="12" y1="10" x2="68" y2="70" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stop-color="#F68D77" />
              <stop offset="52%" stop-color="#B8A2FF" />
              <stop offset="100%" stop-color="#7CC4FA" />
            </linearGradient>
            <linearGradient id="habi-hero-leaf-${uid}" x1="34" y1="4" x2="48" y2="20" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stop-color="#A8F0D2" />
              <stop offset="100%" stop-color="#7EE0B8" />
            </linearGradient>
          </defs>
          <circle cx="40" cy="44" r="32" fill="${aura}" fill-opacity="0.20" />
          ${
            mood === 'trophy'
              ? '<path d="M27 16l5-6 8 5 8-5 5 6-3 6H30l-3-6z" fill="#FFC48C" stroke="#FFFFFF" stroke-width="1.6" stroke-linejoin="round"/>'
              : '<path d="M40 17c-1-6 4-11 10-10-1 6-5 10-10 10z" fill="url(#habi-hero-leaf-' + uid + ')"/><path d="M40 17c-5-2-9-6-8-11 5 1 8 5 8 11z" fill="#7EE0B8"/>'
          }
          <rect x="16" y="19" width="48" height="46" rx="22" fill="url(#habi-hero-body-${uid})" stroke="rgba(255,255,255,0.65)" stroke-width="1.4" />
          <ellipse cx="30" cy="29" rx="10" ry="4.5" fill="#FFFFFF" fill-opacity="0.34" />
          <g class="mascot-eyes">
            <circle cx="31" cy="40" r="3.6" fill="#182033" />
            <circle cx="49" cy="40" r="3.6" fill="#182033" />
            <circle cx="32.2" cy="38.8" r="1.2" fill="#FFFFFF" />
            <circle cx="50.2" cy="38.8" r="1.2" fill="#FFFFFF" />
          </g>
          <circle cx="24" cy="45.5" r="3.4" fill="#FFD1C7" fill-opacity="0.78" />
          <circle cx="56" cy="45.5" r="3.4" fill="#FFD1C7" fill-opacity="0.78" />
          ${
            mood === 'trophy'
              ? '<path d="M32 47c2.5 4.5 13.5 4.5 16 0" stroke="#FFFFFF" stroke-width="2.6" stroke-linecap="round" fill="none"/>'
              : mood === 'cheering'
                ? '<path d="M33 48c2 3.6 12 3.6 14 0" stroke="#FFFFFF" stroke-width="2.5" stroke-linecap="round" fill="none"/>'
                : '<path d="M35 48.5c2 2.2 8 2.2 10 0" stroke="#FFFFFF" stroke-width="2.4" stroke-linecap="round" fill="none"/>'
          }
          <circle class="mascot-spark" cx="67" cy="21" r="3" fill="#FFC48C" />
          <circle class="mascot-spark" cx="13" cy="25" r="2.2" fill="#7EE0B8" />
        </svg>
      </div>
    `;
  }

  if (variant === 'sidebar') {
    const label = state.label || 'Habi';
    return `
      <div class="mascot-slot mascot-sidebar-pill" data-testid="mascot-sidebar" data-mascot="sidebar">
        <svg class="mascot-svg mascot-bob" width="36" height="36" viewBox="0 0 64 64" fill="none" aria-hidden="true">
          <defs>
            <linearGradient id="habi-side-${uid}" x1="10" y1="10" x2="54" y2="54" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stop-color="#F68D77" />
              <stop offset="55%" stop-color="#FFC48C" />
              <stop offset="100%" stop-color="#B8A2FF" />
            </linearGradient>
          </defs>
          <path d="M32 14c0-5 4-8 8-7-1 4-4 7-8 7z" fill="#7EE0B8" />
          <rect x="12" y="15" width="40" height="38" rx="18" fill="url(#habi-side-${uid})" stroke="rgba(255,255,255,0.68)" stroke-width="1.3" />
          <ellipse cx="25" cy="23" rx="7" ry="3.2" fill="#FFFFFF" fill-opacity="0.34" />
          <g class="mascot-eyes">
            <circle cx="25" cy="33" r="3" fill="#182033" />
            <circle cx="39" cy="33" r="3" fill="#182033" />
            <circle cx="26" cy="32" r="1" fill="#FFFFFF" />
            <circle cx="40" cy="32" r="1" fill="#FFFFFF" />
          </g>
          <circle cx="20" cy="37" r="2.6" fill="#FFFFFF" fill-opacity="0.48" />
          <circle cx="44" cy="37" r="2.6" fill="#FFFFFF" fill-opacity="0.48" />
          <path d="M26 39c2 2.8 10 2.8 12 0" stroke="#FFFFFF" stroke-width="2.3" stroke-linecap="round" />
        </svg>
        <span class="mascot-sidebar-caption">${label}</span>
      </div>
    `;
  }

  if (variant === 'timer') {
    const habitId = state.habitId || 'timer';
    return `
      <div class="mascot-slot mascot-timer-slot" data-testid="mascot-timer-${habitId}" data-mascot="timer">
        <svg class="mascot-svg mascot-pulse-focus" width="32" height="32" viewBox="0 0 64 64" fill="none" aria-hidden="true">
          <defs>
            <linearGradient id="habi-tm-${uid}" x1="8" y1="8" x2="56" y2="56" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stop-color="#7CC4FA" />
              <stop offset="100%" stop-color="#B8A2FF" />
            </linearGradient>
          </defs>
          <path d="M32 12c1-4 5-7 9-6-1 4-5 6-9 6z" fill="#7EE0B8" />
          <rect x="11" y="14" width="42" height="39" rx="18" fill="url(#habi-tm-${uid})" stroke="rgba(255,255,255,0.68)" stroke-width="1.3" />
          <ellipse cx="24" cy="21" rx="7" ry="3" fill="#FFFFFF" fill-opacity="0.32" />
          <rect x="18" y="25" width="12" height="10" rx="4" fill="#FFFFFF" fill-opacity="0.92" stroke="#182033" stroke-width="1.7" />
          <rect x="34" y="25" width="12" height="10" rx="4" fill="#FFFFFF" fill-opacity="0.92" stroke="#182033" stroke-width="1.7" />
          <line x1="30" y1="30" x2="34" y2="30" stroke="#182033" stroke-width="1.7" />
          <circle cx="24" cy="30" r="2.1" fill="#182033" />
          <circle cx="40" cy="30" r="2.1" fill="#182033" />
          <path d="M27 41c2 2.3 8 2.3 10 0" stroke="#FFFFFF" stroke-width="2.2" stroke-linecap="round" />
          <circle class="mascot-spark" cx="55" cy="14" r="3" fill="#FFC48C" />
        </svg>
      </div>
    `;
  }

  if (variant === 'empty') {
    return `
      <div class="mascot-slot mascot-empty-slot" data-testid="mascot-empty" data-mascot="empty">
        <svg class="mascot-svg mascot-bob" width="84" height="84" viewBox="0 0 96 96" fill="none" aria-hidden="true">
          <defs>
            <linearGradient id="habi-emp-${uid}" x1="16" y1="16" x2="80" y2="82" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stop-color="#7EE0B8" />
              <stop offset="55%" stop-color="#7CC4FA" />
              <stop offset="100%" stop-color="#B8A2FF" />
            </linearGradient>
          </defs>
          <circle cx="48" cy="52" r="38" fill="#B8A2FF" fill-opacity="0.16" />
          <path d="M48 20c0-7 6-12 13-11-1 7-6 11-13 11z" fill="#A8F0D2" />
          <path d="M48 20c-6-2-11-7-10-13 6 1 10 6 10 13z" fill="#7EE0B8" />
          <rect x="21" y="23" width="54" height="52" rx="25" fill="url(#habi-emp-${uid})" stroke="rgba(255,255,255,0.72)" stroke-width="1.5" />
          <ellipse cx="37" cy="34" rx="11" ry="4.8" fill="#FFFFFF" fill-opacity="0.34" />
          <path class="mascot-wave-arm" d="M74 44c6-5 11-3 12 2 1 5-4 8-10 6" stroke="#FFC48C" stroke-width="6" stroke-linecap="round" fill="none" />
          <g class="mascot-eyes">
            <circle cx="38" cy="46" r="4" fill="#182033" />
            <circle cx="58" cy="46" r="4" fill="#182033" />
            <circle cx="39.3" cy="44.5" r="1.4" fill="#FFFFFF" />
            <circle cx="59.3" cy="44.5" r="1.4" fill="#FFFFFF" />
          </g>
          <circle cx="30" cy="53" r="3.8" fill="#FFD1C7" fill-opacity="0.78" />
          <circle cx="66" cy="53" r="3.8" fill="#FFD1C7" fill-opacity="0.78" />
          <path d="M40 56c3 4 13 4 16 0" stroke="#FFFFFF" stroke-width="3" stroke-linecap="round" />
          <circle class="mascot-spark" cx="15" cy="28" r="3" fill="#F68D77" />
          <circle class="mascot-spark" cx="81" cy="24" r="3.2" fill="#FFC48C" />
        </svg>
      </div>
    `;
  }

  if (variant === 'celebration') {
    return `
      <div class="mascot-slot mascot-celebration-slot" data-testid="mascot-celebration" data-mascot="celebration">
        <svg class="mascot-svg mascot-cheer" width="52" height="52" viewBox="0 0 72 72" fill="none" aria-hidden="true">
          <defs>
            <linearGradient id="habi-cel-${uid}" x1="12" y1="12" x2="60" y2="62" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stop-color="#F68D77" />
              <stop offset="50%" stop-color="#FFC48C" />
              <stop offset="100%" stop-color="#B8A2FF" />
            </linearGradient>
          </defs>
          <path d="M24 16l5-6 7 4 7-4 5 6-3 5H27l-3-5z" fill="#FFC48C" stroke="#FFFFFF" stroke-width="1.5" />
          <rect x="15" y="20" width="42" height="40" rx="19" fill="url(#habi-cel-${uid})" stroke="rgba(255,255,255,0.72)" stroke-width="1.4" />
          <ellipse cx="28" cy="28" rx="8" ry="3.5" fill="#FFFFFF" fill-opacity="0.34" />
          <path d="M25 36l4-3 4 3" stroke="#182033" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" />
          <path d="M39 36l4-3 4 3" stroke="#182033" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" />
          <path d="M28 44c3 4.5 13 4.5 16 0" stroke="#FFFFFF" stroke-width="2.8" stroke-linecap="round" />
          <circle class="mascot-spark" cx="10" cy="18" r="3" fill="#7EE0B8" />
          <circle class="mascot-spark" cx="62" cy="16" r="3" fill="#7CC4FA" />
          <circle class="mascot-spark" cx="63" cy="52" r="2.5" fill="#FFC48C" />
        </svg>
      </div>
    `;
  }

  if (variant === 'insights') {
    return `
      <div class="mascot-slot mascot-header-slot" data-testid="mascot-insights" data-mascot="insights">
        <svg class="mascot-svg mascot-bob" width="52" height="52" viewBox="0 0 72 72" fill="none" aria-hidden="true">
          <defs>
            <linearGradient id="habi-ins-${uid}" x1="10" y1="12" x2="60" y2="60" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stop-color="#B8A2FF" />
              <stop offset="100%" stop-color="#F68D77" />
            </linearGradient>
          </defs>
          <path d="M36 14c1-5 5-8 9-7-1 5-5 7-9 7z" fill="#7EE0B8" />
          <rect x="13" y="16" width="42" height="40" rx="18" fill="url(#habi-ins-${uid})" stroke="rgba(255,255,255,0.72)" stroke-width="1.3" />
          <ellipse cx="26" cy="24" rx="8" ry="3.4" fill="#FFFFFF" fill-opacity="0.32" />
          <g class="mascot-eyes">
            <circle cx="27" cy="34" r="3" fill="#182033" />
            <circle cx="41" cy="34" r="3" fill="#182033" />
            <circle cx="28" cy="33" r="1" fill="#FFFFFF" />
            <circle cx="42" cy="33" r="1" fill="#FFFFFF" />
          </g>
          <path d="M28 42c2.5 2.6 9.5 2.6 12 0" stroke="#FFFFFF" stroke-width="2.4" stroke-linecap="round" />
          <rect x="46" y="34" width="18" height="18" rx="5" fill="#FFFFFF" fill-opacity="0.92" stroke="rgba(255,255,255,0.85)" stroke-width="1.5" />
          <rect x="49" y="44" width="3" height="5" rx="1" fill="#F68D77" />
          <rect x="53.5" y="40" width="3" height="9" rx="1" fill="#B8A2FF" />
          <rect x="58" y="37" width="3" height="12" rx="1" fill="#7EE0B8" />
        </svg>
      </div>
    `;
  }

  if (variant === 'settings') {
    return `
      <div class="mascot-slot mascot-header-slot" data-testid="mascot-settings" data-mascot="settings">
        <svg class="mascot-svg mascot-bob" width="52" height="52" viewBox="0 0 72 72" fill="none" aria-hidden="true">
          <defs>
            <linearGradient id="habi-set-${uid}" x1="12" y1="12" x2="58" y2="60" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stop-color="#7EE0B8" />
              <stop offset="100%" stop-color="#7CC4FA" />
            </linearGradient>
          </defs>
          <path d="M34 14c1-5 5-8 9-7-1 5-5 7-9 7z" fill="#FFC48C" />
          <rect x="13" y="16" width="42" height="40" rx="18" fill="url(#habi-set-${uid})" stroke="rgba(255,255,255,0.72)" stroke-width="1.3" />
          <ellipse cx="26" cy="24" rx="8" ry="3.4" fill="#FFFFFF" fill-opacity="0.32" />
          <g class="mascot-eyes">
            <circle cx="27" cy="34" r="3" fill="#182033" />
            <circle cx="41" cy="34" r="3" fill="#182033" />
            <circle cx="28" cy="33" r="1" fill="#FFFFFF" />
            <circle cx="42" cy="33" r="1" fill="#FFFFFF" />
          </g>
          <path d="M28 42c2.5 2.5 9.5 2.5 12 0" stroke="#FFFFFF" stroke-width="2.4" stroke-linecap="round" />
          <circle cx="56" cy="46" r="10" fill="#FFFFFF" fill-opacity="0.92" stroke="rgba(255,255,255,0.85)" stroke-width="1.5" />
          <circle cx="53" cy="43" r="2.2" fill="#F68D77" />
          <circle cx="59" cy="43" r="2.2" fill="#FFC48C" />
          <circle cx="54" cy="49" r="2.2" fill="#B8A2FF" />
          <circle cx="60" cy="49" r="2.2" fill="#7EE0B8" />
        </svg>
      </div>
    `;
  }

  // widget
  return `
    <div class="mascot-slot mascot-widget-slot" data-testid="mascot-widget" data-mascot="widget">
      <svg class="mascot-svg mascot-bob" width="34" height="34" viewBox="0 0 64 64" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id="habi-wid-${uid}" x1="10" y1="10" x2="54" y2="54" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#F68D77" />
            <stop offset="52%" stop-color="#B8A2FF" />
            <stop offset="100%" stop-color="#7EE0B8" />
          </linearGradient>
        </defs>
        <path d="M32 13c1-5 5-8 9-7-1 5-5 7-9 7z" fill="#7EE0B8" />
        <rect x="12" y="15" width="40" height="38" rx="18" fill="url(#habi-wid-${uid})" stroke="rgba(255,255,255,0.72)" stroke-width="1.3" />
        <ellipse cx="25" cy="23" rx="7" ry="3.2" fill="#FFFFFF" fill-opacity="0.34" />
        <g class="mascot-eyes">
          <circle cx="25" cy="33" r="3" fill="#182033" />
          <circle cx="39" cy="33" r="3" fill="#182033" />
          <circle cx="26" cy="32" r="1" fill="#FFFFFF" />
          <circle cx="40" cy="32" r="1" fill="#FFFFFF" />
        </g>
        <path d="M26 39c2 2.8 10 2.8 12 0" stroke="#FFFFFF" stroke-width="2.3" stroke-linecap="round" />
      </svg>
    </div>
  `;
}
