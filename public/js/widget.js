import { createAnimationController } from './animations.js';
import { api } from './api.js';
import { createTranslator } from './i18n.js';
import { renderIcon } from './icons.js';
import { renderMascot } from './mascots.js';
import { createTimerManager } from './timer.js';

function getLocalTodayStr() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function applyTheme(theme) {
  const root = document.documentElement;
  const normalized = theme === 'dark' || theme === 'system' ? theme : 'light';
  root.setAttribute('data-theme', normalized);
  try {
    localStorage.setItem('habitdaily_theme', normalized);
  } catch {
    // ignore
  }
}

const widgetState = {
  habits: [],
  summary: { dueCount: 0, completedDueCount: 0, completionRate: 0 },
  settings: { theme: 'light', language: 'en' },
};

let t = createTranslator('en');
let sseConnection = null;
let refreshTimer = null;

const anim = createAnimationController();
const timerManager = createTimerManager({
  getHabits: () => widgetState.habits,
  getTodayStr: () => getLocalTodayStr(),
  onAutoComplete: async (habit, targetDate) => {
    const payload =
      habit.targetType === 'counter'
        ? { date: targetDate, action: 'increment' }
        : { date: targetDate, action: 'set', value: Math.max(1, Number(habit.targetCount) || 1) };
    await api.checkinHabit(habit.id, payload);
    await loadWidgetData();
    anim.queue({
      timerCompleteId: habit.id,
      confettiTargetSelector: `[data-testid="habit-card-${habit.id}"]`,
      celebrateBanner: {
        title: t('celebrationGreatJob'),
        subtitle: t('timerCompletedToast', { title: habit.title }),
      },
    });
    renderWidget();
    showToast(t('timerCompletedToast', { title: habit.title }));
  },
  onStateChange: () => {
    renderWidget();
  },
});

function isDueToday(habit, todayStr) {
  if (habit.archived) return false;
  const hasActivity = habit.todayLog?.completed === true || (habit.todayLog?.value ?? 0) > 0;
  if (todayStr < habit.startDate && !hasActivity) return false;
  if (habit.scheduleType === 'weekly_count' && habit.weeklyProgress) {
    return habit.weeklyProgress.done < habit.weeklyProgress.target || habit.todayLog?.completed === true;
  }
  return habit.isScheduledToday === true;
}

async function loadWidgetData() {
  const todayStr = getLocalTodayStr();
  const [settingsRes, habitsRes] = await Promise.all([
    api.getSettings(),
    api.getHabits(todayStr, false),
  ]);
  if (settingsRes?.settings) {
    widgetState.settings = settingsRes.settings;
    t = createTranslator(widgetState.settings.language || 'en');
    applyTheme(widgetState.settings.theme || 'light');
  }
  widgetState.habits = Array.isArray(habitsRes?.habits) ? habitsRes.habits : [];
  widgetState.summary = habitsRes?.summary || { dueCount: 0, completedDueCount: 0, completionRate: 0 };
  timerManager.reconcileHabits(widgetState.habits);
}

function renderWidgetTimerRow(h, todayStr) {
  if (!h.timerSeconds || h.timerSeconds <= 0) return '';
  const ds = timerManager.getDisplayState(h, todayStr);
  const idAttr = escapeHtml(h.id);
  const r = 9;
  const circ = 2 * Math.PI * r;
  const offset = circ * (1 - ds.progress);

  let btns = '';
  if (ds.status === 'running') {
    btns = `
      <button type="button" class="timer-btn timer-btn-pause" data-testid="habit-timer-pause-${idAttr}" data-action="widget-timer-pause" data-id="${idAttr}">
        ${renderIcon('pause', 11)} <span>${escapeHtml(t('timerPause'))}</span>
      </button>
      <button type="button" class="timer-btn timer-btn-reset" data-testid="habit-timer-reset-${idAttr}" data-action="widget-timer-reset" data-id="${idAttr}">
        ${renderIcon('reset', 11)}
      </button>
    `;
  } else if (ds.status === 'paused') {
    btns = `
      <button type="button" class="timer-btn timer-btn-resume" data-testid="habit-timer-resume-${idAttr}" data-action="widget-timer-resume" data-id="${idAttr}">
        ${renderIcon('play', 11)} <span>${escapeHtml(t('timerResume'))}</span>
      </button>
      <button type="button" class="timer-btn timer-btn-reset" data-testid="habit-timer-reset-${idAttr}" data-action="widget-timer-reset" data-id="${idAttr}">
        ${renderIcon('reset', 11)}
      </button>
    `;
  } else {
    btns = `
      <button type="button" class="timer-btn timer-btn-start" data-testid="habit-timer-start-${idAttr}" data-action="widget-timer-start" data-id="${idAttr}">
        ${renderIcon('play', 11)} <span>${escapeHtml(t('timerStart'))}</span>
      </button>
    `;
  }

  return `
    <div class="widget-timer-row">
      <div class="timer-badge-wrap">
        <svg class="timer-ring" width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="${r}" fill="none" stroke="var(--border)" stroke-width="2.5" />
          <circle
            class="timer-ring-fill"
            cx="12"
            cy="12"
            r="${r}"
            fill="none"
            stroke="var(--hue-sky)"
            stroke-width="2.5"
            stroke-linecap="round"
            stroke-dasharray="${circ.toFixed(2)}"
            stroke-dashoffset="${offset.toFixed(2)}"
            transform="rotate(-90 12 12)"
          />
        </svg>
        <span class="timer-display tabular" data-testid="habit-timer-display-${idAttr}">${escapeHtml(ds.text)}</span>
      </div>
      <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
        ${btns}
        <span class="timer-mascot-host" data-timer-mascot-host>${ds.status === 'running' ? renderMascot('timer', { habitId: h.id }) : ''}</span>
      </div>
    </div>
  `;
}

const PASTEL_TONES = ['tone-lavender', 'tone-mint', 'tone-coral', 'tone-sky', 'tone-peach'];

function getHabitToneClass(habit, idx = 0) {
  const color = String(habit?.color || '').toLowerCase();
  if (color.includes('ff5a5f') || color.includes('f43f5e') || color.includes('f68d77') || color.includes('ec4899')) {
    return 'tone-coral';
  }
  if (color.includes('10b981') || color.includes('14b8a6') || color.includes('22c55e') || color.includes('7ee0b8')) {
    return 'tone-mint';
  }
  if (color.includes('0ea5e9')) {
    return 'tone-sky';
  }
  if (color.includes('ff8a00') || color.includes('f5b700') || color.includes('ffc48c')) {
    return 'tone-peach';
  }
  if (color.includes('6366f1') || color.includes('8b5cf6') || color.includes('b8a2ff')) {
    return 'tone-lavender';
  }
  return PASTEL_TONES[idx % PASTEL_TONES.length];
}

function renderWidget() {
  document.title = 'Habit Daily \u2014 Mini Widget';
  const root = document.getElementById('app-root');
  if (!root) return;

  const todayStr = getLocalTodayStr();
  const dueHabits = widgetState.habits.filter((h) => isDueToday(h, todayStr));
  const summary = widgetState.summary;
  const pct = Math.max(0, Math.min(100, Math.round(summary.completionRate || 0)));

  root.innerHTML = `
    <div class="widget-shell" data-testid="widget-view">
      <div id="celebration-slot" class="celebration-slot" aria-live="polite"></div>
      <header class="widget-header">
        <div class="widget-brand">
          <img src="/assets/icon.svg" alt="" width="24" height="24" />
          <span>${escapeHtml(t('appName'))}</span>
        </div>
        <a href="/" class="widget-open-link" data-testid="widget-open-full">
          ${escapeHtml(t('widgetOpenFull'))}
          ${renderIcon('external', 13)}
        </a>
      </header>

      <div class="widget-progress-card">
        ${renderMascot('widget')}
        <div class="widget-progress-main">
          <div class="widget-progress-top">
            <span>${escapeHtml(t('today'))}</span>
            <span class="tabular" data-testid="widget-progress-text">${summary.completedDueCount} / ${summary.dueCount} (${pct}%)</span>
          </div>
          <div class="progress-bar-track">
            <div class="progress-bar-fill" style="width: ${pct}%"></div>
          </div>
        </div>
      </div>

      <div class="widget-list" data-testid="widget-habit-list">
        ${
          dueHabits.length > 0
            ? dueHabits
                .map((h, idx) => {
                  const log = h.todayLog || { value: 0, completed: false };
                  const completed = Boolean(log.completed);
                  const streak = h.streaks?.current ?? 0;
                  const hasTimer = Number(h.timerSeconds) > 0;
                  const ds = hasTimer ? timerManager.getDisplayState(h, todayStr) : null;
                  const timerClass =
                    ds?.status === 'running'
                      ? ' timer-running is-running'
                      : ds?.status === 'paused'
                        ? ' timer-paused is-paused'
                        : '';
                  const toneClass = getHabitToneClass(h, idx);
                  const initialFill = hasTimer
                    ? ds.status === 'running' || ds.status === 'paused'
                      ? ds.progress
                      : completed
                        ? 1
                        : 0
                    : 0;
                  const idAttr = escapeHtml(h.id);

                  const control =
                    h.targetType === 'counter'
                      ? `
                        <span class="counter-value tabular" style="min-width:auto;font-size:12px;font-weight:700" data-testid="habit-count-${idAttr}">${log.value}/${h.targetCount}</span>
                        <button
                          type="button"
                          class="counter-btn"
                          data-testid="habit-inc-${idAttr}"
                          data-action="widget-inc"
                          data-id="${idAttr}"
                          aria-label="Increment"
                        >${renderIcon('plus', 13)}</button>
                      `
                      : `
                        <button
                          type="button"
                          class="habit-check-btn ${completed ? 'checked' : ''}"
                          style="width:30px;height:30px;border-radius:9px"
                          data-testid="habit-toggle-${idAttr}"
                          data-action="widget-toggle"
                          data-id="${idAttr}"
                          aria-pressed="${completed ? 'true' : 'false'}"
                        >${completed ? renderIcon('check', 16) : ''}</button>
                      `;

                  return `
                    <div
                      class="widget-item ${toneClass}${completed ? ' completed is-completed' : ''}${timerClass}"
                      style="--habit-color: ${escapeHtml(h.color || '#6366F1')}"
                      data-testid="habit-card-${idAttr}"
                      ${hasTimer ? `data-timer-habit-id="${idAttr}" data-timer-date="${escapeHtml(todayStr)}"` : ''}
                    >
                      ${
                        hasTimer
                          ? `<div class="habit-liquid-fill" data-testid="habit-liquid-fill-${idAttr}" data-progress="${initialFill.toFixed(4)}" style="transform: scaleX(${initialFill.toFixed(4)})" aria-hidden="true"><span class="habit-liquid-edge"></span></div>`
                          : ''
                      }
                      <div class="widget-item-top">
                        <div class="widget-item-left">
                          <span class="habit-icon-badge" style="width:30px;height:30px;border-radius:8px">${renderIcon(h.icon || 'check', 15)}</span>
                          <span class="widget-item-title">${escapeHtml(h.title)}</span>
                        </div>
                        <div class="widget-item-right">
                          <span class="chip chip-streak tabular" data-testid="habit-streak-${idAttr}">🔥 ${streak}</span>
                          ${control}
                        </div>
                      </div>
                      ${hasTimer ? renderWidgetTimerRow(h, todayStr) : ''}
                    </div>
                  `;
                })
                .join('')
            : `<div class="empty-state" style="padding:28px 16px">${renderMascot('empty')}<p style="margin:0">${escapeHtml(t('noDueHabits'))}</p></div>`
        }
      </div>

      <footer class="widget-footer">
        <span class="tabular">${escapeHtml(todayStr)}</span>
        <span>${escapeHtml(t('widgetLiveSynced'))}</span>
      </footer>
    </div>
  `;

  timerManager.syncDom(root);
  anim.syncCelebrationSlot(root);
  anim.flush(root);
}

function showToast(message, isError = false) {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const el = document.createElement('div');
  el.className = `toast${isError ? ' error' : ''}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.remove();
  }, 2800);
}

export async function initWidget() {
  document.title = 'Habit Daily \u2014 Mini Widget';
  const root = document.getElementById('app-root');
  if (!root) return;

  anim.attach(root);
  root.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;
    const id = btn.dataset.id;
    const todayStr = getLocalTodayStr();

    try {
      if (action === 'widget-toggle') {
        const res = await api.checkinHabit(id, { date: todayStr, action: 'toggle' });
        if (res?.log?.completed) timerManager.cleanupHabit(id, todayStr);
        await loadWidgetData();
        anim.queue({ checkPopId: id });
        renderWidget();
      } else if (action === 'widget-inc') {
        const res = await api.checkinHabit(id, { date: todayStr, action: 'increment' });
        if (res?.log?.completed) timerManager.cleanupHabit(id, todayStr);
        await loadWidgetData();
        anim.queue({ counterPopId: id });
        renderWidget();
      } else if (action === 'widget-timer-start') {
        if (timerManager.start(id)) {
          const card = document.querySelector(`[data-testid="habit-card-${id}"]`);
          anim.animateTimerStart?.(card, card?.querySelector('.habit-liquid-fill'));
        }
      } else if (action === 'widget-timer-pause') {
        if (timerManager.pause(id)) {
          const card = document.querySelector(`[data-testid="habit-card-${id}"]`);
          anim.animateTimerPause?.(card, card?.querySelector('.habit-liquid-fill'));
        }
      } else if (action === 'widget-timer-resume') {
        if (timerManager.resume(id)) {
          const card = document.querySelector(`[data-testid="habit-card-${id}"]`);
          anim.animateTimerStart?.(card, card?.querySelector('.habit-liquid-fill'));
        }
      } else if (action === 'widget-timer-reset') {
        timerManager.reset(id);
      }
    } catch (err) {
      showToast(err?.message || t('toastError'), true);
    }
  });

  await loadWidgetData();
  await timerManager.hydrateAndRecoverOverdue();
  anim.queue({ staggerList: true });
  renderWidget();

  if (sseConnection) sseConnection.close();
  sseConnection = api.subscribeEvents(() => {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => {
      loadWidgetData().then(renderWidget).catch(() => {});
    }, 120);
  });
}
