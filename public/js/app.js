import { createAnimationController } from './animations.js';
import { api } from './api.js';
import * as charts from './charts.js';
import {
  createTranslator,
  formatMonthLabel,
  formatReadableDate,
  getWeekdayLabels,
} from './i18n.js';
import { HABIT_ICON_KEYS, renderIcon } from './icons.js';
import { getHabitToneClass, renderMascot } from './mascots.js';
import { createTimerManager, formatCountdown } from './timer.js';

const HABIT_SWATCH_COLORS = [
  '#26C26A',
  '#F59E0B',
  '#EA6A4F',
  '#14B8A6',
  '#65A30D',
  '#D97706',
  '#0D9488',
  '#475569',
  '#B45309',
  '#16A34A',
  '#E17055',
  '#64748B',
];

function getLocalTodayStr() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function addDays(dateStr, delta) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta, 12, 0, 0));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function addMonths(monthStr, delta) {
  const [y, m] = monthStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + delta, 1, 12, 0, 0));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  return `${yy}-${mm}`;
}

function getIsoWeekday(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const dow = dt.getUTCDay();
  return dow === 0 ? 7 : dow;
}

function getMonthDays(monthStr) {
  const [y, m] = monthStr.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0, 12, 0, 0)).getUTCDate();
  const list = [];
  for (let day = 1; day <= daysInMonth; day++) {
    list.push(`${monthStr}-${String(day).padStart(2, '0')}`);
  }
  return list;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

const state = {
  tab: 'today',
  selectedDate: getLocalTodayStr(),
  filter: 'due',
  searchQuery: '',
  habits: [],
  summary: { dueCount: 0, completedDueCount: 0, totalCompletedCount: 0, completionRate: 0 },
  settings: {
    theme: 'light',
    language: 'en',
    weekStart: 1,
    compactMode: false,
    remindersEnabled: true,
    remindersPausedDate: null,
    minimizeToTray: true,
    defaultSnoozeMinutes: 5,
  },
  insights: {
    habitId: 'all',
    range: '30d',
    data: null,
    loading: false,
  },
  habitModal: {
    open: false,
    mode: 'create',
    editingId: null,
    error: '',
    form: null,
  },
  noteModal: {
    open: false,
    habitId: null,
    habitTitle: '',
    note: '',
  },
  detailModal: {
    open: false,
    habitId: null,
    month: getLocalTodayStr().slice(0, 7),
    data: null,
    selectedDay: null,
    editor: {
      value: 0,
      completed: false,
      note: '',
    },
  },
  importStatus: { text: '', isError: false },
};

let t = createTranslator('en');
let sseConnection = null;
let sseRefreshTimer = null;

const anim = createAnimationController();
const timerManager = createTimerManager({
  getHabits: () => state.habits,
  getTodayStr: () => getLocalTodayStr(),
  onAutoComplete: async (habit, targetDate) => {
    const payload =
      habit.targetType === 'counter'
        ? { date: targetDate, action: 'increment' }
        : { date: targetDate, action: 'set', value: Math.max(1, Number(habit.targetCount) || 1) };
    await api.checkinHabit(habit.id, payload);
    await loadHabits();
    const is100 = state.summary?.dueCount > 0 && state.summary?.completionRate >= 100;
    anim.queue({
      timerCompleteId: habit.id,
      confettiTargetSelector: `[data-testid="habit-card-${habit.id}"]`,
      celebrateBanner: {
        title: is100 ? t('celebrationAllDone') : t('celebrationGreatJob'),
        subtitle: t('timerCompletedToast', { title: habit.title }),
      },
    });
    render();
    showToast(t('timerCompletedToast', { title: habit.title }));
  },
  onStateChange: () => {
    render();
  },
});

function applyTheme(theme) {
  const root = document.documentElement;
  const normalized = theme === 'dark' || theme === 'system' ? theme : 'light';
  root.setAttribute('data-theme', normalized);
  try {
    localStorage.setItem('habitdaily_theme', normalized);
  } catch {
    // ignore storage errors
  }
}

function getEffectiveTheme(theme) {
  if (theme === 'light' || theme === 'dark') return theme;
  return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';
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

function makeDefaultHabitForm() {
  return {
    title: '',
    quote: '',
    icon: 'check',
    color: HABIT_SWATCH_COLORS[0],
    scheduleType: 'daily',
    scheduleDays: [1, 2, 3, 4, 5],
    weeklyTarget: 3,
    targetType: 'check',
    targetCount: 1,
    unit: '',
    timerMinutes: 0,
    timerSeconds: 0,
    reminderEnabled: false,
    reminderTime: '09:00',
  };
}

function isHabitDueForFilter(habit, dateStr) {
  if (habit.archived) return false;
  const hasActivityOnDate =
    habit.todayLog?.completed === true || (habit.todayLog?.value ?? 0) > 0;
  if (dateStr < habit.startDate && !hasActivityOnDate) return false;
  if (habit.scheduleType === 'weekly_count') {
    if (habit.weeklyProgress) {
      return (
        habit.weeklyProgress.done < habit.weeklyProgress.target ||
        habit.todayLog?.completed === true
      );
    }
    return true;
  }
  return habit.isScheduledToday === true;
}

function getFilteredHabits() {
  let list;
  if (state.filter === 'archived') {
    list = state.habits.filter((h) => h.archived);
  } else {
    const active = state.habits.filter((h) => !h.archived);
    if (state.filter === 'completed') {
      list = active.filter((h) => h.todayLog?.completed === true);
    } else if (state.filter === 'due') {
      list = active.filter((h) => isHabitDueForFilter(h, state.selectedDate));
    } else {
      list = active;
    }
  }
  const q = String(state.searchQuery || '').trim().toLowerCase();
  if (!q) return list;
  return list.filter(
    (h) =>
      String(h.title || '').toLowerCase().includes(q) ||
      String(h.quote || '').toLowerCase().includes(q),
  );
}

function normalizeMonthLogs(monthLogs) {
  const map = new Map();
  if (Array.isArray(monthLogs)) {
    for (const item of monthLogs) {
      const date = item.date || item.logDate || item.log_date;
      if (date) map.set(date, item);
    }
  } else if (monthLogs && typeof monthLogs === 'object') {
    for (const [date, item] of Object.entries(monthLogs)) {
      map.set(date, { date, ...item });
    }
  }
  return map;
}

async function loadSettings() {
  const res = await api.getSettings();
  if (res?.settings) {
    state.settings = { ...state.settings, ...res.settings };
    t = createTranslator(state.settings.language || 'en');
    applyTheme(state.settings.theme || 'light');
  }
}

async function loadHabits() {
  const res = await api.getHabits(state.selectedDate, true);
  state.habits = Array.isArray(res?.habits) ? res.habits : [];
  state.summary = res?.summary || {
    dueCount: 0,
    completedDueCount: 0,
    totalCompletedCount: 0,
    completionRate: 0,
  };
  timerManager.reconcileHabits(state.habits);
}

async function loadInsights() {
  state.insights.loading = true;
  render();
  try {
    const res = await api.getInsights({
      range: state.insights.range,
      habitId: state.insights.habitId,
      refDate: getLocalTodayStr(),
    });
    state.insights.data = res;
    anim.queue({ staggerInsights: true });
  } catch (err) {
    showToast(err.message || t('toastError'), true);
  } finally {
    state.insights.loading = false;
    render();
  }
}

async function loadHabitDetail() {
  const dm = state.detailModal;
  if (!dm.open || !dm.habitId) return;
  try {
    const res = await api.getHabitDetail(dm.habitId, dm.month, getLocalTodayStr());
    dm.data = res;
    if (dm.selectedDay) {
      const logsMap = normalizeMonthLogs(res?.monthLogs);
      const existing = logsMap.get(dm.selectedDay);
      dm.editor = {
        value: existing?.value ?? 0,
        completed: Boolean(existing?.completed),
        note: existing?.note ?? '',
      };
    }
    render();
  } catch (err) {
    showToast(err.message || t('toastError'), true);
  }
}

async function refreshActiveData() {
  await loadSettings();
  await loadHabits();
  if (state.tab === 'insights') {
    const res = await api.getInsights({
      range: state.insights.range,
      habitId: state.insights.habitId,
      refDate: getLocalTodayStr(),
    });
    state.insights.data = res;
  }
  if (state.detailModal.open && state.detailModal.habitId) {
    await loadHabitDetail();
  }
  render();
}

function setupSse() {
  if (sseConnection) {
    sseConnection.close();
  }
  sseConnection = api.subscribeEvents(() => {
    clearTimeout(sseRefreshTimer);
    sseRefreshTimer = setTimeout(() => {
      refreshActiveData().catch(() => {});
    }, 120);
  });
}

function renderSidebar() {
  const effectiveTheme = getEffectiveTheme(state.settings.theme);
  const themeBtnLabel =
    effectiveTheme === 'dark' ? t('themeLightSide') : t('themeDarkSide');
  const themeIcon = effectiveTheme === 'dark' ? 'sun' : 'moon';

  return `
    <aside class="sidebar">
      <div class="brand-header">
        <img src="/assets/icon.svg" alt="" class="brand-logo" />
        <div>
          <div class="brand-title">${escapeHtml(t('appName'))}</div>
          <div class="brand-subtitle">${escapeHtml(t('appTagline'))}</div>
        </div>
      </div>

      <nav class="nav-list" aria-label="Primary">
        <button type="button" class="nav-item ${state.tab === 'today' ? 'active' : ''}" data-testid="nav-today" data-action="nav" data-tab="today">
          ${renderIcon('today', 18)}
          <span>${escapeHtml(t('navToday'))}</span>
          <span class="nav-arrow" aria-hidden="true">→</span>
        </button>
        <button type="button" class="nav-item ${state.tab === 'insights' ? 'active' : ''}" data-testid="nav-insights" data-action="nav" data-tab="insights">
          ${renderIcon('insights', 18)}
          <span>${escapeHtml(t('navInsights'))}</span>
          <span class="nav-arrow" aria-hidden="true">→</span>
        </button>
        <button type="button" class="nav-item ${state.tab === 'settings' ? 'active' : ''}" data-testid="nav-settings" data-action="nav" data-tab="settings">
          ${renderIcon('settings', 18)}
          <span>${escapeHtml(t('navSettings'))}</span>
          <span class="nav-arrow" aria-hidden="true">→</span>
        </button>
      </nav>

      <div class="sidebar-cta">
        <button type="button" class="btn btn-primary btn-full" data-testid="btn-new-habit" data-action="open-create">
          ${renderIcon('plus', 17)}
          <span>${escapeHtml(t('newHabit'))}</span>
        </button>
      </div>

      ${renderMascot('sidebar', { label: t('mascotGreeting') })}

      <div class="sidebar-quick-actions" aria-label="Quick actions">
        <button type="button" class="quick-circle-btn is-amber" data-action="open-create" title="${escapeHtml(t('newHabit'))}" aria-label="${escapeHtml(t('newHabit'))}">
          ${renderIcon('plus', 16)}
        </button>
        <button type="button" class="quick-circle-btn is-emerald" data-action="nav" data-tab="insights" title="${escapeHtml(t('navInsights'))}" aria-label="${escapeHtml(t('navInsights'))}">
          ${renderIcon('insights', 16)}
        </button>
        <button type="button" class="quick-circle-btn is-glass" data-action="open-widget" title="${escapeHtml(t('openWidget'))}" aria-label="${escapeHtml(t('openWidget'))}">
          ${renderIcon('widget', 16)}
        </button>
      </div>

      <div class="sidebar-footer">
        <button type="button" class="sidebar-action-btn" data-testid="btn-theme-toggle" data-action="toggle-theme">
          ${renderIcon(themeIcon, 16)}
          <span>${escapeHtml(themeBtnLabel)}</span>
        </button>
        <button type="button" class="sidebar-action-btn" data-testid="btn-open-widget" data-action="open-widget">
          ${renderIcon('widget', 16)}
          <span>${escapeHtml(t('openWidget'))}</span>
        </button>
      </div>
    </aside>
  `;
}

function renderScheduleChip(habit) {
  if (habit.scheduleType === 'daily') {
    return `<span class="chip">${escapeHtml(t('scheduleDaily'))}</span>`;
  }
  if (habit.scheduleType === 'weekdays') {
    const names = getWeekdayLabels(state.settings.language, 1);
    const label = (habit.scheduleDays || [])
      .map((d) => names[d - 1] || d)
      .join(', ');
    return `<span class="chip">${escapeHtml(label || t('scheduleWeekdays'))}</span>`;
  }
  return `<span class="chip">${escapeHtml(t('scheduleWeeklyCount', { n: habit.weeklyTarget }))}</span>`;
}

function renderTimerStrip(habit, isFutureDate) {
  if (!habit.timerSeconds || habit.timerSeconds <= 0) return '';
  const ds = timerManager.getDisplayState(habit, state.selectedDate);
  const r = 11;
  const circ = 2 * Math.PI * r;
  const offset = circ * (1 - ds.progress);
  const idAttr = escapeHtml(habit.id);

  let buttonsHtml = '';
  if (ds.status === 'running') {
    buttonsHtml = `
      <button type="button" class="timer-btn timer-btn-pause" data-testid="habit-timer-pause-${idAttr}" data-action="timer-pause" data-id="${idAttr}">
        ${renderIcon('pause', 12)} <span>${escapeHtml(t('timerPause'))}</span>
      </button>
      <button type="button" class="timer-btn timer-btn-reset" data-testid="habit-timer-reset-${idAttr}" data-action="timer-reset" data-id="${idAttr}">
        ${renderIcon('reset', 12)} <span>${escapeHtml(t('timerReset'))}</span>
      </button>
    `;
  } else if (ds.status === 'paused') {
    buttonsHtml = `
      <button type="button" class="timer-btn timer-btn-resume" data-testid="habit-timer-resume-${idAttr}" data-action="timer-resume" data-id="${idAttr}" ${isFutureDate ? 'disabled' : ''}>
        ${renderIcon('play', 12)} <span>${escapeHtml(t('timerResume'))}</span>
      </button>
      <button type="button" class="timer-btn timer-btn-reset" data-testid="habit-timer-reset-${idAttr}" data-action="timer-reset" data-id="${idAttr}">
        ${renderIcon('reset', 12)} <span>${escapeHtml(t('timerReset'))}</span>
      </button>
    `;
  } else {
    buttonsHtml = `
      <button type="button" class="timer-btn timer-btn-start" data-testid="habit-timer-start-${idAttr}" data-action="timer-start" data-id="${idAttr}" ${isFutureDate ? 'disabled' : ''}>
        ${renderIcon('play', 12)} <span>${escapeHtml(t('timerStart'))}</span>
      </button>
    `;
  }

  return `
    <div class="habit-timer-strip">
      <div class="timer-badge-wrap">
        <svg class="timer-ring" width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
          <circle cx="14" cy="14" r="${r}" fill="none" stroke="var(--border)" stroke-width="3" />
          <circle
            class="timer-ring-fill"
            cx="14"
            cy="14"
            r="${r}"
            fill="none"
            stroke="var(--accent-amber, #F59E0B)"
            stroke-width="3"
            stroke-linecap="round"
            stroke-dasharray="${circ.toFixed(2)}"
            stroke-dashoffset="${offset.toFixed(2)}"
            transform="rotate(-90 14 14)"
          />
        </svg>
        <span class="timer-display tabular" data-testid="habit-timer-display-${idAttr}">${escapeHtml(ds.text)}</span>
      </div>
      ${buttonsHtml}
      <span class="timer-mascot-host" data-timer-mascot-host>${ds.status === 'running' ? renderMascot('timer', { habitId: habit.id }) : ''}</span>
    </div>
  `;
}

function renderHabitCard(habit, index, totalVisible, isFutureDate) {
  const log = habit.todayLog || { value: 0, completed: false, note: '' };
  const completed = Boolean(log.completed);
  const streakNum = habit.streaks?.current ?? 0;
  const streakText =
    habit.streaks?.unit === 'weeks'
      ? t('streakWeeks', { n: streakNum })
      : t('streakDays', { n: streakNum });

  const compactClass = state.settings.compactMode ? ' is-compact' : '';
  const completedClass = completed ? ' completed is-completed' : '';
  const hasNote = Boolean(log.note && log.note.trim());
  const hasTimer = Number(habit.timerSeconds) > 0;
  const ds = hasTimer ? timerManager.getDisplayState(habit, state.selectedDate) : null;
  const timerStateClass =
    ds?.status === 'running'
      ? ' timer-running is-running'
      : ds?.status === 'paused'
        ? ' timer-paused is-paused'
        : '';
  const toneClass = getHabitToneClass(habit.color);
  const initialFill = hasTimer
    ? ds.status === 'running' || ds.status === 'paused'
      ? ds.progress
      : completed
        ? 1
        : 0
    : 0;
  const idAttr = escapeHtml(habit.id);

  const checkControl =
    habit.targetType === 'counter'
      ? `
        <div class="counter-stepper">
          <button
            type="button"
            class="counter-btn"
            data-testid="habit-dec-${escapeHtml(habit.id)}"
            data-action="habit-dec"
            data-id="${escapeHtml(habit.id)}"
            ${isFutureDate || log.value <= 0 ? 'disabled' : ''}
            aria-label="Decrement"
          >${renderIcon('minus', 14)}</button>
          <span class="counter-value" data-testid="habit-count-${escapeHtml(habit.id)}">${log.value} / ${habit.targetCount}${habit.unit ? ` ${escapeHtml(habit.unit)}` : ''}</span>
          <button
            type="button"
            class="counter-btn"
            data-testid="habit-inc-${escapeHtml(habit.id)}"
            data-action="habit-inc"
            data-id="${escapeHtml(habit.id)}"
            ${isFutureDate ? 'disabled' : ''}
            aria-label="Increment"
          >${renderIcon('plus', 14)}</button>
        </div>
      `
      : `
        <button
          type="button"
          class="habit-check-btn ${completed ? 'checked' : ''}"
          data-testid="habit-toggle-${escapeHtml(habit.id)}"
          data-action="habit-toggle"
          data-id="${escapeHtml(habit.id)}"
          ${isFutureDate ? 'disabled' : ''}
          aria-pressed="${completed ? 'true' : 'false'}"
          aria-label="${escapeHtml(habit.title)}"
        >
          ${completed ? renderIcon('check', 19) : ''}
        </button>
      `;

  return `
    <article
      class="habit-card ${toneClass}${completedClass}${compactClass}${timerStateClass}"
      style="--habit-color: ${escapeHtml(habit.color || '#26C26A')}"
      data-testid="habit-card-${idAttr}"
      ${hasTimer ? `data-timer-habit-id="${idAttr}" data-timer-date="${escapeHtml(state.selectedDate)}"` : ''}
    >
      ${
        hasTimer
          ? `<div class="habit-liquid-fill" data-testid="habit-liquid-fill-${idAttr}" data-progress="${initialFill.toFixed(4)}" style="transform: scaleX(${initialFill.toFixed(4)})" aria-hidden="true"><span class="habit-liquid-edge"></span></div>`
          : ''
      }
      <div class="habit-main">
        ${habit.targetType === 'check' ? checkControl : ''}
        <div class="habit-icon-badge" aria-hidden="true">
          ${renderIcon(habit.icon || 'check', 19)}
        </div>
        <div class="habit-text">
          <div class="habit-title-row">
            <span class="habit-title">${escapeHtml(habit.title)}</span>
            ${completed ? `<span class="chip chip-done">${escapeHtml(t('completedBadge'))}</span>` : ''}
            ${habit.archived ? `<span class="chip">${escapeHtml(t('archivedBadge'))}</span>` : ''}
          </div>
          ${habit.quote ? `<div class="habit-quote">${escapeHtml(habit.quote)}</div>` : ''}
          <div class="habit-meta">
            ${renderScheduleChip(habit)}
            ${
              habit.weeklyProgress
                ? `<span class="chip tabular">${escapeHtml(t('weeklyProgressChip', { done: habit.weeklyProgress.done, target: habit.weeklyProgress.target }))}</span>`
                : ''
            }
            <span class="chip chip-streak tabular" data-testid="habit-streak-${escapeHtml(habit.id)}">🔥 ${escapeHtml(streakText)}</span>
            ${
              hasTimer
                ? `<span class="chip chip-timer tabular">${renderIcon('timer', 12)} ${escapeHtml(formatCountdown(habit.timerSeconds))}</span>`
                : ''
            }
            ${
              habit.reminderEnabled && habit.reminderTime
                ? `<span class="chip tabular">${renderIcon('bell', 12)} ${escapeHtml(habit.reminderTime)}</span>`
                : ''
            }
          </div>
          ${hasTimer ? renderTimerStrip(habit, isFutureDate) : ''}
        </div>
      </div>

      <div class="habit-right">
        ${habit.targetType === 'counter' ? checkControl : ''}
        <div class="habit-actions">
          <button
            type="button"
            class="icon-btn ${hasNote ? 'active-note' : ''}"
            data-testid="habit-note-btn-${escapeHtml(habit.id)}"
            data-action="open-note"
            data-id="${escapeHtml(habit.id)}"
            title="${escapeHtml(t('noteBtn'))}"
            ${isFutureDate ? 'disabled' : ''}
          >${renderIcon('note', 15)}</button>
          <button
            type="button"
            class="icon-btn"
            data-testid="habit-detail-btn-${escapeHtml(habit.id)}"
            data-action="open-detail"
            data-id="${escapeHtml(habit.id)}"
            title="${escapeHtml(t('detailBtn'))}"
          >${renderIcon('calendar', 15)}</button>
          <button
            type="button"
            class="icon-btn"
            data-testid="habit-edit-btn-${escapeHtml(habit.id)}"
            data-action="open-edit"
            data-id="${escapeHtml(habit.id)}"
            title="${escapeHtml(t('editBtn'))}"
          >${renderIcon('edit', 15)}</button>
          <button
            type="button"
            class="icon-btn"
            data-testid="habit-move-up-${escapeHtml(habit.id)}"
            data-action="move-up"
            data-id="${escapeHtml(habit.id)}"
            title="${escapeHtml(t('moveUp'))}"
            ${index === 0 || habit.archived ? 'disabled' : ''}
          >${renderIcon('arrowUp', 15)}</button>
          <button
            type="button"
            class="icon-btn"
            data-testid="habit-move-down-${escapeHtml(habit.id)}"
            data-action="move-down"
            data-id="${escapeHtml(habit.id)}"
            title="${escapeHtml(t('moveDown'))}"
            ${index === totalVisible - 1 || habit.archived ? 'disabled' : ''}
          >${renderIcon('arrowDown', 15)}</button>
          <button
            type="button"
            class="icon-btn"
            data-testid="habit-archive-btn-${escapeHtml(habit.id)}"
            data-action="toggle-archive"
            data-id="${escapeHtml(habit.id)}"
            title="${escapeHtml(habit.archived ? t('unarchiveBtn') : t('archiveBtn'))}"
          >${renderIcon('archive', 15)}</button>
          <button
            type="button"
            class="icon-btn danger"
            data-testid="habit-delete-btn-${escapeHtml(habit.id)}"
            data-action="delete-habit"
            data-id="${escapeHtml(habit.id)}"
            title="${escapeHtml(t('deleteBtn'))}"
          >${renderIcon('trash', 15)}</button>
        </div>
      </div>
    </article>
  `;
}

function renderRightRail(summary, readable, relativeTag, isFutureDate) {
  const todayStr = getLocalTodayStr();
  const isToday = state.selectedDate === todayStr;
  const progressText =
    summary.dueCount > 0
      ? `${summary.completedDueCount} / ${summary.dueCount} (${summary.completionRate}%)`
      : `0 / 0 (0%)`;

  const ringHtml =
    typeof charts.renderMultiSegmentRing === 'function'
      ? charts.renderMultiSegmentRing({
          completed: summary.completedDueCount,
          total: summary.dueCount,
          label: t('railProgressLabel'),
        })
      : charts.renderProgressRing(summary.completionRate);

  const activeSessions = timerManager.getActiveSessions(todayStr);
  const byId = new Map(state.habits.map((h) => [h.id, h]));
  const activeTimerItems = activeSessions
    .map((s) => {
      const h = byId.get(s.habitId);
      if (!h) return null;
      const ds = timerManager.getDisplayState(h, todayStr);
      return { habit: h, ds, isTimer: true };
    })
    .filter(Boolean);

  const activeTimerIds = new Set(activeTimerItems.map((item) => item.habit.id));
  const upNextHabits = state.habits
    .filter(
      (h) =>
        !h.archived &&
        !activeTimerIds.has(h.id) &&
        isHabitDueForFilter(h, state.selectedDate) &&
        !h.todayLog?.completed,
    )
    .slice(0, Math.max(0, 4 - activeTimerItems.length))
    .map((h) => ({ habit: h, ds: h.timerSeconds > 0 ? timerManager.getDisplayState(h, state.selectedDate) : null, isTimer: false }));

  const railItems = [...activeTimerItems, ...upNextHabits];

  return `
    <aside class="workspace-rail" aria-label="Daily overview">
      <div class="rail-date-strip">
        <div class="date-nav">
          <button type="button" class="icon-btn date-step-btn" data-testid="btn-date-prev" data-action="date-prev" aria-label="Previous day">
            ${renderIcon('chevronLeft', 15)}
          </button>
          <span class="date-label tabular" data-testid="today-date-label">${escapeHtml(readable + relativeTag)}</span>
          <button type="button" class="icon-btn date-step-btn" data-testid="btn-date-next" data-action="date-next" aria-label="Next day">
            ${renderIcon('chevronRight', 15)}
          </button>
        </div>
        <button type="button" class="btn btn-secondary btn-sm date-step-btn ${isToday ? 'is-active' : ''}" data-testid="btn-date-today" data-action="date-today">
          ${escapeHtml(t('today'))}
        </button>
      </div>

      <div class="rail-ring-card progress-card">
        <div class="progress-ring-wrap" data-testid="daily-progress-ring">
          ${ringHtml}
        </div>
        <div class="progress-info">
          <div class="progress-title">${escapeHtml(t('dailyProgress'))}</div>
          <div class="progress-subtitle tabular" data-testid="daily-progress-text">
            ${escapeHtml(progressText)} — ${
              summary.dueCount > 0
                ? escapeHtml(t('dueCompleted', { done: summary.completedDueCount, total: summary.dueCount }))
                : escapeHtml(t('noDueHabits'))
            }
          </div>
          <div class="progress-bar-track">
            <div class="progress-bar-fill" style="width: ${Math.min(100, Math.max(0, summary.completionRate))}%"></div>
          </div>
        </div>
      </div>

      <div class="rail-next-card" data-testid="rail-up-next">
        <div class="rail-card-header">
          <span class="rail-status-dot ${activeTimerItems.length > 0 ? 'is-live' : ''}" aria-hidden="true"></span>
          <span>${escapeHtml(t('upNextTitle'))}</span>
        </div>
        <div class="rail-next-list">
          ${
            railItems.length > 0
              ? railItems
                  .map(({ habit, ds, isTimer }) => {
                    const idAttr = escapeHtml(habit.id);
                    const hasTimer = Number(habit.timerSeconds) > 0;
                    const rightAction = isTimer
                      ? ds.status === 'running'
                        ? `<button type="button" class="timer-btn timer-btn-pause" data-action="timer-pause" data-id="${idAttr}" aria-label="${escapeHtml(t('timerPause'))}">${renderIcon('pause', 11)}</button>`
                        : `<button type="button" class="timer-btn timer-btn-resume" data-action="timer-resume" data-id="${idAttr}" aria-label="${escapeHtml(t('timerResume'))}">${renderIcon('play', 11)}</button>`
                      : hasTimer
                        ? `<button type="button" class="timer-btn timer-btn-start" data-action="timer-start" data-id="${idAttr}" ${isFutureDate ? 'disabled' : ''} aria-label="${escapeHtml(t('timerStart'))}">${renderIcon('play', 11)}</button>`
                        : `<button type="button" class="icon-btn" data-action="habit-toggle" data-id="${idAttr}" ${isFutureDate ? 'disabled' : ''} aria-label="${escapeHtml(habit.title)}">${renderIcon('check', 13)}</button>`;

                    return `
                      <div class="rail-next-item ${isTimer ? 'is-active-timer' : ''}" style="--habit-color: ${escapeHtml(habit.color || '#26C26A')}">
                        <span class="rail-next-icon">${renderIcon(habit.icon || 'check', 14)}</span>
                        <div class="rail-next-copy">
                          <div class="rail-next-title">${escapeHtml(habit.title)}</div>
                          ${
                            hasTimer && ds
                              ? `<div class="rail-next-meta tabular" data-rail-timer-display="${idAttr}">${escapeHtml(ds.text)}</div>`
                              : `<div class="rail-next-meta">${escapeHtml(habit.targetType === 'counter' ? `${habit.todayLog?.value ?? 0}/${habit.targetCount}` : t('scheduleDaily'))}</div>`
                          }
                        </div>
                        ${rightAction}
                      </div>
                    `;
                  })
                  .join('')
              : `<div class="rail-next-empty">${escapeHtml(t('upNextEmpty'))}</div>`
          }
        </div>
      </div>
    </aside>
  `;
}

function renderTodayView() {
  const todayStr = getLocalTodayStr();
  const isFutureDate = state.selectedDate > todayStr;
  const readable = formatReadableDate(state.selectedDate, state.settings.language);
  let relativeTag = '';
  if (state.selectedDate === todayStr) relativeTag = ` · ${t('today')}`;
  else if (state.selectedDate === addDays(todayStr, -1)) relativeTag = ` · ${t('yesterday')}`;
  else if (state.selectedDate === addDays(todayStr, 1)) relativeTag = ` · ${t('tomorrow')}`;

  const summary = state.summary || { dueCount: 0, completedDueCount: 0, completionRate: 0 };
  const filtered = getFilteredHabits();
  const hasAnyHabits = state.habits.length > 0;
  const effectiveTheme = getEffectiveTheme(state.settings.theme);
  const themeIcon = effectiveTheme === 'dark' ? 'sun' : 'moon';
  const langCode = (state.settings.language || 'en').toUpperCase();
  const activeTimersCount = timerManager.getActiveSessions(todayStr).length;

  return `
    <section class="today-workspace">
      <div class="top-metrics-bar" aria-label="Daily metrics">
        <span class="metric-pill tabular">${renderIcon('today', 13)} ${escapeHtml(t('metricDone'))}: <strong>${summary.completedDueCount}/${summary.dueCount}</strong></span>
        <span class="metric-pill tabular">${renderIcon('flame', 13)} <strong>${Math.round(summary.completionRate || 0)}%</strong></span>
        <span class="metric-pill tabular">${renderIcon('timer', 13)} ${escapeHtml(t('metricActiveTimers'))}: <strong>${activeTimersCount}</strong></span>
      </div>

      <header class="glass-topbar view-header">
        <div class="view-title-group">
          <h1 class="view-title">${escapeHtml(t('greetingTitle'))}</h1>
          <span class="title-accent-bar" aria-hidden="true"></span>
        </div>
        <div class="topbar-actions">
          <div class="glass-search-wrap">
            <input
              type="search"
              class="input glass-search-input"
              placeholder="${escapeHtml(t('searchPlaceholder'))}"
              value="${escapeHtml(state.searchQuery)}"
              data-testid="habit-search-input"
              data-field="searchQuery"
              aria-label="${escapeHtml(t('searchPlaceholder'))}"
            />
          </div>
          <button
            type="button"
            class="crystal-theme-toggle ${effectiveTheme === 'dark' ? 'is-dark' : ''}"
            data-testid="btn-crystal-theme-toggle"
            data-action="toggle-theme"
            aria-pressed="${effectiveTheme === 'dark' ? 'true' : 'false'}"
            title="${escapeHtml(effectiveTheme === 'dark' ? t('themeLightSide') : t('themeDarkSide'))}"
          >
            <span class="crystal-lens-knob" aria-hidden="true">${renderIcon(themeIcon, 14)}</span>
            <span class="crystal-toggle-label">${escapeHtml(effectiveTheme === 'dark' ? t('themeLabelDark') : t('themeLabelLight'))}</span>
          </button>
          <button type="button" class="glass-icon-circle tabular" data-testid="btn-lang-toggle" data-action="toggle-language" title="${escapeHtml(t('fieldLanguage'))}" aria-label="${escapeHtml(t('fieldLanguage'))}">
            ${escapeHtml(langCode)}
          </button>
        </div>
      </header>

      <div class="workspace-grid">
        <div class="workspace-main">
          ${
            isFutureDate
              ? `<div class="future-banner">${renderIcon('info', 16)} <span>${escapeHtml(t('futurePreviewNotice'))}</span></div>`
              : ''
          }

          <div class="toolbar-row">
            <button type="button" class="btn-neu-plus" data-action="open-create" title="${escapeHtml(t('newHabit'))}" aria-label="${escapeHtml(t('newHabit'))}">
              ${renderIcon('plus', 17)}
            </button>
            <div class="filter-pills segmented-tabs" role="tablist">
              ${['due', 'all', 'completed', 'archived']
                .map((key) => {
                  const labelKey =
                    key === 'due'
                      ? 'filterDue'
                      : key === 'all'
                        ? 'filterAll'
                        : key === 'completed'
                          ? 'filterCompleted'
                          : 'filterArchived';
                  return `
                    <button
                      type="button"
                      role="tab"
                      aria-selected="${state.filter === key ? 'true' : 'false'}"
                      class="filter-pill segmented-tab ${state.filter === key ? 'active' : ''}"
                      data-testid="filter-${key}"
                      data-action="set-filter"
                      data-filter="${key}"
                    >${escapeHtml(t(labelKey))}</button>
                  `;
                })
                .join('')}
            </div>
          </div>

          <div class="habit-list" data-testid="habit-list">
            ${
              filtered.length > 0
                ? filtered.map((h, idx) => renderHabitCard(h, idx, filtered.length, isFutureDate)).join('')
                : `
                  <div class="empty-state">
                    ${renderMascot('empty')}
                    <h3>${escapeHtml(hasAnyHabits ? t('emptyFiltered') : t('emptyTitle'))}</h3>
                    <p>${escapeHtml(hasAnyHabits ? '' : t('emptySubtitle'))}</p>
                    ${
                      !hasAnyHabits
                        ? `<button type="button" class="btn btn-primary" data-action="open-create">${renderIcon('plus', 16)} ${escapeHtml(t('newHabit'))}</button>`
                        : ''
                    }
                  </div>
                `
            }
          </div>

          <div class="glass-bottom-bar">
            <div class="dock-pill" aria-label="Workspace dock">
              <button type="button" class="glass-icon-circle ${state.tab === 'today' ? 'is-active' : ''}" data-action="nav" data-tab="today" title="${escapeHtml(t('navToday'))}" aria-label="${escapeHtml(t('navToday'))}">
                ${renderIcon('today', 16)}
              </button>
              <button type="button" class="glass-icon-circle ${state.tab === 'insights' ? 'is-active' : ''}" data-action="nav" data-tab="insights" title="${escapeHtml(t('navInsights'))}" aria-label="${escapeHtml(t('navInsights'))}">
                ${renderIcon('insights', 16)}
              </button>
              <button type="button" class="glass-icon-circle ${state.tab === 'settings' ? 'is-active' : ''}" data-action="nav" data-tab="settings" title="${escapeHtml(t('navSettings'))}" aria-label="${escapeHtml(t('navSettings'))}">
                ${renderIcon('settings', 16)}
              </button>
              <button type="button" class="glass-icon-circle" data-action="open-widget" title="${escapeHtml(t('openWidget'))}" aria-label="${escapeHtml(t('openWidget'))}">
                ${renderIcon('widget', 16)}
              </button>
              <span class="dock-indicator" aria-hidden="true"></span>
            </div>
            <button type="button" class="btn btn-primary btn-coral-cta" data-testid="btn-add-habit-cta" data-action="open-create">
              ${renderIcon('plus', 16)}
              <span>${escapeHtml(t('addHabitCta'))}</span>
            </button>
          </div>
        </div>

        ${renderRightRail(summary, readable, relativeTag, isFutureDate)}
      </div>

      <div class="mascot-fab" aria-label="${escapeHtml(t('mascotGreeting'))}">
        ${renderMascot('hero', { completionRate: summary.completionRate })}
      </div>
    </section>
  `;
}

function extractKpis(kpis) {
  if (!kpis) return { r7: 0, r30: 0, rAll: 0 };
  const r7 = Math.round(Number(kpis.rate7d ?? kpis.completionRate7d ?? kpis.last7d?.rate ?? 0));
  const r30 = Math.round(Number(kpis.rate30d ?? kpis.completionRate30d ?? kpis.last30d?.rate ?? 0));
  const rAll = Math.round(Number(kpis.rateAllTime ?? kpis.rateAll ?? kpis.completionRateAll ?? kpis.allTime?.rate ?? 0));
  return { r7, r30, rAll };
}

function renderInsightsView() {
  const data = state.insights.data || {};
  const { r7, r30, rAll } = extractKpis(data.kpis);
  const selectedHabit =
    state.insights.habitId !== 'all'
      ? state.habits.find((h) => h.id === state.insights.habitId)
      : null;
  const accentColor = selectedHabit?.color || 'var(--accent)';
  const leaderboard = Array.isArray(data.leaderboard) ? data.leaderboard : [];

  return `
    <section data-testid="insights-view">
      <div class="view-header">
        <div class="view-title-group">
          ${renderMascot('insights')}
          <h1 class="view-title">${escapeHtml(t('insightsTitle'))}</h1>
        </div>
        <div class="insights-controls">
          <select class="select" data-testid="insights-habit-filter" data-action="insights-habit">
            <option value="all" ${state.insights.habitId === 'all' ? 'selected' : ''}>${escapeHtml(t('insightsAllHabits'))}</option>
            ${state.habits
              .filter((h) => !h.archived)
              .map(
                (h) =>
                  `<option value="${escapeHtml(h.id)}" ${state.insights.habitId === h.id ? 'selected' : ''}>${escapeHtml(h.title)}</option>`,
              )
              .join('')}
          </select>
          <select class="select" data-testid="insights-range-select" data-action="insights-range">
            <option value="7d" ${state.insights.range === '7d' ? 'selected' : ''}>${escapeHtml(t('range7d'))}</option>
            <option value="30d" ${state.insights.range === '30d' ? 'selected' : ''}>${escapeHtml(t('range30d'))}</option>
            <option value="90d" ${state.insights.range === '90d' ? 'selected' : ''}>${escapeHtml(t('range90d'))}</option>
            <option value="365d" ${state.insights.range === '365d' ? 'selected' : ''}>${escapeHtml(t('range365d'))}</option>
            <option value="all" ${state.insights.range === 'all' ? 'selected' : ''}>${escapeHtml(t('rangeAll'))}</option>
          </select>
        </div>
      </div>

      <div class="kpi-grid">
        <div class="kpi-card">
          <div class="kpi-label">${escapeHtml(t('kpi7d'))}</div>
          <div class="kpi-value tabular" data-testid="insights-kpi-7d">${r7}%</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">${escapeHtml(t('kpi30d'))}</div>
          <div class="kpi-value tabular" data-testid="insights-kpi-30d">${r30}%</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">${escapeHtml(t('kpiAll'))}</div>
          <div class="kpi-value tabular" data-testid="insights-kpi-all">${rAll}%</div>
        </div>
      </div>

      <div class="chart-card">
        <h2 class="chart-card-title">${escapeHtml(t('heatmapTitle'))}</h2>
        <div class="heatmap-scroll" data-testid="insights-heatmap">
          ${charts.renderHeatmapSvg(data.heatmap || [], {
            weekStart: state.settings.weekStart,
            lang: state.settings.language,
            accentColor: selectedHabit?.color || null,
          })}
        </div>
      </div>

      <div class="charts-split">
        <div class="chart-card">
          <h2 class="chart-card-title">${escapeHtml(t('trendTitle'))}</h2>
          <div data-testid="insights-trend-chart">
            ${charts.renderTrendChartSvg(data.trend || [], { accentColor })}
          </div>
        </div>
        <div class="chart-card">
          <h2 class="chart-card-title">${escapeHtml(t('weekdayTitle'))}</h2>
          <div data-testid="insights-weekday-chart">
            ${charts.renderWeekdayChartSvg(data.weekdayBreakdown || [], {
              weekStart: state.settings.weekStart,
              lang: state.settings.language,
              accentColor,
            })}
          </div>
        </div>
      </div>

      <div class="chart-card">
        <h2 class="chart-card-title">${escapeHtml(t('leaderboardTitle'))}</h2>
        <div class="leaderboard-list" data-testid="insights-leaderboard">
          ${
            leaderboard.length > 0
              ? leaderboard
                  .map((item, idx) => {
                    const rate = Math.round(Number(item.rateInRange ?? item.rate ?? item.completionRate ?? 0));
                    const streak = item.currentStreak ?? item.streak ?? 0;
                    const color = item.color || '#26C26A';
                    return `
                      <div class="leaderboard-row">
                        <div class="leaderboard-left">
                          <span class="leaderboard-rank">#${idx + 1}</span>
                          <span class="habit-icon-badge" style="--habit-color: ${escapeHtml(color)}">${renderIcon(item.icon || 'check', 16)}</span>
                          <span class="habit-title">${escapeHtml(item.title || '')}</span>
                        </div>
                        <div class="leaderboard-stats">
                          <span class="chip chip-streak">🔥 ${streak}</span>
                          <span>${rate}%</span>
                        </div>
                      </div>
                    `;
                  })
                  .join('')
              : `<div class="chart-empty">${escapeHtml(t('noInsightsData'))}</div>`
          }
        </div>
      </div>
    </section>
  `;
}

function renderSettingsView() {
  const s = state.settings;
  return `
    <section data-testid="settings-view">
      <div class="view-header">
        <div class="view-title-group">
          ${renderMascot('settings')}
          <h1 class="view-title">${escapeHtml(t('settingsTitle'))}</h1>
        </div>
      </div>

      <div class="settings-stack">
        <div class="settings-card">
          <h2 class="settings-card-title">${escapeHtml(t('settingsAppearance'))}</h2>
          <div class="setting-row">
            <label for="select-theme">${escapeHtml(t('fieldTheme'))}</label>
            <select id="select-theme" class="select" data-testid="select-theme" data-action="setting-theme">
              <option value="system" ${s.theme === 'system' ? 'selected' : ''}>${escapeHtml(t('themeSystem'))}</option>
              <option value="light" ${s.theme === 'light' ? 'selected' : ''}>${escapeHtml(t('themeLight'))}</option>
              <option value="dark" ${s.theme === 'dark' ? 'selected' : ''}>${escapeHtml(t('themeDark'))}</option>
            </select>
          </div>
          <div class="setting-row">
            <label for="select-language">${escapeHtml(t('fieldLanguage'))}</label>
            <select id="select-language" class="select" data-testid="select-language" data-action="setting-language">
              <option value="en" ${s.language === 'en' ? 'selected' : ''}>${escapeHtml(t('langEn'))}</option>
              <option value="vi" ${s.language === 'vi' ? 'selected' : ''}>${escapeHtml(t('langVi'))}</option>
            </select>
          </div>
          <div class="setting-row">
            <label for="select-week-start">${escapeHtml(t('fieldWeekStart'))}</label>
            <select id="select-week-start" class="select" data-testid="select-week-start" data-action="setting-week-start">
              <option value="1" ${Number(s.weekStart) === 1 ? 'selected' : ''}>${escapeHtml(t('weekMon'))}</option>
              <option value="7" ${Number(s.weekStart) === 7 ? 'selected' : ''}>${escapeHtml(t('weekSun'))}</option>
            </select>
          </div>
          <div class="setting-row">
            <label for="toggle-compact-mode">${escapeHtml(t('fieldCompactMode'))}</label>
            <input id="toggle-compact-mode" class="toggle-switch" type="checkbox" data-testid="toggle-compact-mode" data-action="setting-compact" ${s.compactMode ? 'checked' : ''} />
          </div>
        </div>

        <div class="settings-card">
          <h2 class="settings-card-title">${escapeHtml(t('settingsBehavior'))}</h2>
          <div class="setting-row">
            <label for="toggle-reminders-global">${escapeHtml(t('fieldRemindersGlobal'))}</label>
            <input id="toggle-reminders-global" class="toggle-switch" type="checkbox" data-testid="toggle-reminders-global" data-action="setting-reminders" ${s.remindersEnabled ? 'checked' : ''} />
          </div>
          <div class="setting-row">
            <label for="toggle-minimize-to-tray">${escapeHtml(t('fieldMinimizeToTray'))}</label>
            <input id="toggle-minimize-to-tray" class="toggle-switch" type="checkbox" data-testid="toggle-minimize-to-tray" data-action="setting-tray" ${s.minimizeToTray ? 'checked' : ''} />
          </div>
        </div>

        <div class="settings-card">
          <h2 class="settings-card-title">${escapeHtml(t('settingsBackup'))}</h2>
          <div class="backup-actions">
            <a class="btn btn-secondary" href="${api.exportJsonUrl()}" download="habitdaily-backup.json" data-testid="btn-export-json">
              ${renderIcon('download', 16)}
              <span>${escapeHtml(t('exportJson'))}</span>
            </a>
            <a class="btn btn-secondary" href="${api.exportCsvUrl()}" download="habitdaily-history.csv" data-testid="btn-export-csv">
              ${renderIcon('download', 16)}
              <span>${escapeHtml(t('exportCsv'))}</span>
            </a>
          </div>
          <div class="import-box">
            <label class="field-label" for="select-import-mode">${escapeHtml(t('importJson'))}</label>
            <select id="select-import-mode" class="select" data-testid="select-import-mode">
              <option value="merge">${escapeHtml(t('importModeMerge'))}</option>
              <option value="replace">${escapeHtml(t('importModeReplace'))}</option>
            </select>
            <input type="file" accept=".json,application/json" data-testid="input-import-json" data-action="import-json" />
          </div>
          ${
            state.importStatus.text
              ? `<div class="${state.importStatus.isError ? 'form-error' : 'chip chip-done'}" style="margin-top:10px">${escapeHtml(state.importStatus.text)}</div>`
              : ''
          }
        </div>
      </div>
    </section>
  `;
}

function renderHabitModal() {
  if (!state.habitModal.open || !state.habitModal.form) return '';
  const f = state.habitModal.form;
  const weekdayNames = getWeekdayLabels(state.settings.language, 1);
  const currentTotalSec =
    (Number(f.timerMinutes) || 0) * 60 + (Number(f.timerSeconds) || 0);
  const presets = [
    { sec: 0, labelKey: 'timerPresetOff' },
    { sec: 60, labelKey: 'timerPreset1m' },
    { sec: 300, labelKey: 'timerPreset5m' },
    { sec: 900, labelKey: 'timerPreset15m' },
    { sec: 1500, labelKey: 'timerPreset25m' },
  ];

  return `
    <div class="modal-backdrop" data-action="close-backdrop">
      <div class="modal-card" role="dialog" aria-modal="true" data-testid="habit-modal">
        <div class="modal-header">
          <h2 class="modal-title">${escapeHtml(state.habitModal.mode === 'edit' ? t('editHabitTitle') : t('createHabitTitle'))}</h2>
          <button type="button" class="icon-btn" data-action="close-habit-modal" aria-label="Close">
            ${renderIcon('close', 16)}
          </button>
        </div>

        <form class="form-grid" data-action="save-habit-form" novalidate>
          ${state.habitModal.error ? `<div class="form-error">${escapeHtml(state.habitModal.error)}</div>` : ''}

          <div class="field-group">
            <label class="field-label" for="input-habit-title">${escapeHtml(t('fieldTitle'))}</label>
            <input
              id="input-habit-title"
              class="input"
              type="text"
              maxlength="120"
              required
              placeholder="${escapeHtml(t('placeholderTitle'))}"
              value="${escapeHtml(f.title)}"
              data-testid="input-habit-title"
              data-field="title"
            />
          </div>

          <div class="field-group">
            <label class="field-label" for="input-habit-quote">${escapeHtml(t('fieldQuote'))}</label>
            <input
              id="input-habit-quote"
              class="input"
              type="text"
              maxlength="280"
              placeholder="${escapeHtml(t('placeholderQuote'))}"
              value="${escapeHtml(f.quote)}"
              data-testid="input-habit-quote"
              data-field="quote"
            />
          </div>

          <div class="field-group">
            <span class="field-label">${escapeHtml(t('fieldIcon'))}</span>
            <div class="icon-grid">
              ${HABIT_ICON_KEYS.map(
                (key) => `
                  <button
                    type="button"
                    class="icon-option ${f.icon === key ? 'selected' : ''}"
                    data-testid="icon-option-${key}"
                    data-action="pick-icon"
                    data-icon="${key}"
                    title="${key}"
                  >${renderIcon(key, 17)}</button>
                `,
              ).join('')}
            </div>
          </div>

          <div class="field-group">
            <span class="field-label">${escapeHtml(t('fieldColor'))}</span>
            <div class="color-picker-row">
              ${HABIT_SWATCH_COLORS.map(
                (hex, idx) => `
                  <button
                    type="button"
                    class="color-swatch ${f.color.toUpperCase() === hex.toUpperCase() ? 'selected' : ''}"
                    style="background: ${hex}"
                    data-testid="color-swatch-${idx}"
                    data-action="pick-color"
                    data-color="${hex}"
                    aria-label="${hex}"
                  ></button>
                `,
              ).join('')}
              <input
                type="text"
                class="input hex-input"
                maxlength="7"
                placeholder="#F59E0B"
                value="${escapeHtml(f.color)}"
                data-testid="input-habit-color"
                data-field="color"
                aria-label="${escapeHtml(t('customHex'))}"
              />
            </div>
          </div>

          <div class="form-row-2">
            <div class="field-group">
              <label class="field-label" for="select-schedule-type">${escapeHtml(t('fieldSchedule'))}</label>
              <select
                id="select-schedule-type"
                class="select"
                data-testid="select-schedule-type"
                data-field="scheduleType"
              >
                <option value="daily" ${f.scheduleType === 'daily' ? 'selected' : ''}>${escapeHtml(t('optDaily'))}</option>
                <option value="weekdays" ${f.scheduleType === 'weekdays' ? 'selected' : ''}>${escapeHtml(t('optWeekdays'))}</option>
                <option value="weekly_count" ${f.scheduleType === 'weekly_count' ? 'selected' : ''}>${escapeHtml(t('optWeeklyCount'))}</option>
              </select>
            </div>

            <div class="field-group">
              <label class="field-label" for="select-target-type">${escapeHtml(t('fieldTargetType'))}</label>
              <select
                id="select-target-type"
                class="select"
                data-testid="select-target-type"
                data-field="targetType"
              >
                <option value="check" ${f.targetType === 'check' ? 'selected' : ''}>${escapeHtml(t('optCheck'))}</option>
                <option value="counter" ${f.targetType === 'counter' ? 'selected' : ''}>${escapeHtml(t('optCounter'))}</option>
              </select>
            </div>
          </div>

          ${
            f.scheduleType === 'weekdays'
              ? `
                <div class="field-group">
                  <div class="weekday-pills">
                    ${[1, 2, 3, 4, 5, 6, 7]
                      .map(
                        (d) => `
                          <button
                            type="button"
                            class="weekday-pill ${f.scheduleDays.includes(d) ? 'selected' : ''}"
                            data-testid="weekday-pill-${d}"
                            data-action="toggle-weekday"
                            data-day="${d}"
                          >${escapeHtml(weekdayNames[d - 1])}</button>
                        `,
                      )
                      .join('')}
                  </div>
                </div>
              `
              : ''
          }

          ${
            f.scheduleType === 'weekly_count'
              ? `
                <div class="field-group">
                  <label class="field-label" for="input-weekly-target">${escapeHtml(t('fieldWeeklyTarget'))}</label>
                  <input
                    id="input-weekly-target"
                    class="input tabular"
                    type="number"
                    min="1"
                    max="7"
                    value="${f.weeklyTarget}"
                    data-testid="input-weekly-target"
                    data-field="weeklyTarget"
                  />
                </div>
              `
              : ''
          }

          ${
            f.targetType === 'counter'
              ? `
                <div class="form-row-2">
                  <div class="field-group">
                    <label class="field-label" for="input-target-count">${escapeHtml(t('fieldTargetCount'))}</label>
                    <input
                      id="input-target-count"
                      class="input tabular"
                      type="number"
                      min="1"
                      max="9999"
                      value="${f.targetCount}"
                      data-testid="input-target-count"
                      data-field="targetCount"
                    />
                  </div>
                  <div class="field-group">
                    <label class="field-label" for="input-target-unit">${escapeHtml(t('fieldUnit'))}</label>
                    <input
                      id="input-target-unit"
                      class="input"
                      type="text"
                      maxlength="24"
                      placeholder="${escapeHtml(t('placeholderUnit'))}"
                      value="${escapeHtml(f.unit)}"
                      data-testid="input-target-unit"
                      data-field="unit"
                    />
                  </div>
                </div>
              `
              : ''
          }

          <div class="timer-form-card">
            <span class="field-label">${renderIcon('timer', 14)} ${escapeHtml(t('fieldTimerDuration'))}</span>
            <div class="preset-pills">
              ${presets
                .map(
                  (p) => `
                    <button
                      type="button"
                      class="preset-pill ${currentTotalSec === p.sec ? 'selected' : ''}"
                      data-testid="timer-preset-${p.sec}"
                      data-action="timer-preset"
                      data-seconds="${p.sec}"
                    >${escapeHtml(t(p.labelKey))}</button>
                  `,
                )
                .join('')}
            </div>
            <div class="form-row-2">
              <div class="field-group">
                <label class="field-label" for="input-timer-minutes">${escapeHtml(t('fieldTimerMinutes'))}</label>
                <input
                  id="input-timer-minutes"
                  class="input tabular"
                  type="number"
                  value="${escapeHtml(String(f.timerMinutes ?? 0))}"
                  data-testid="input-timer-minutes"
                  data-field="timerMinutes"
                />
              </div>
              <div class="field-group">
                <label class="field-label" for="input-timer-seconds">${escapeHtml(t('fieldTimerSeconds'))}</label>
                <input
                  id="input-timer-seconds"
                  class="input tabular"
                  type="number"
                  value="${escapeHtml(String(f.timerSeconds ?? 0))}"
                  data-testid="input-timer-seconds"
                  data-field="timerSeconds"
                />
              </div>
            </div>
            <div class="field-hint">${escapeHtml(t('timerHint'))}</div>
          </div>

          <div class="form-row-2">
            <label class="checkbox-row">
              <input
                type="checkbox"
                class="toggle-switch"
                data-testid="toggle-reminder"
                data-field="reminderEnabled"
                ${f.reminderEnabled ? 'checked' : ''}
              />
              <span>${escapeHtml(t('fieldReminder'))}</span>
            </label>

            <div class="field-group">
              <label class="field-label" for="input-reminder-time">${escapeHtml(t('fieldReminderTime'))}</label>
              <input
                id="input-reminder-time"
                class="input tabular"
                type="time"
                value="${escapeHtml(f.reminderTime || '09:00')}"
                data-testid="input-reminder-time"
                data-field="reminderTime"
                ${f.reminderEnabled ? '' : 'disabled'}
              />
            </div>
          </div>

          <div class="modal-footer">
            <button type="button" class="btn btn-secondary" data-testid="btn-cancel-habit" data-action="close-habit-modal">
              ${escapeHtml(t('cancel'))}
            </button>
            <button type="submit" class="btn btn-primary" data-testid="btn-save-habit">
              ${escapeHtml(t('saveHabit'))}
            </button>
          </div>
        </form>
      </div>
    </div>
  `;
}

function renderNoteModal() {
  if (!state.noteModal.open) return '';
  return `
    <div class="modal-backdrop" data-action="close-backdrop">
      <div class="modal-card" role="dialog" aria-modal="true" data-testid="note-modal">
        <div class="modal-header">
          <h2 class="modal-title">${escapeHtml(t('noteModalTitle'))} — ${escapeHtml(state.noteModal.habitTitle)}</h2>
          <button type="button" class="icon-btn" data-action="close-note-modal" aria-label="Close">
            ${renderIcon('close', 16)}
          </button>
        </div>
        <div class="field-group">
          <div class="field-label tabular">${escapeHtml(formatReadableDate(state.selectedDate, state.settings.language))}</div>
          <textarea
            class="textarea"
            maxlength="1000"
            placeholder="${escapeHtml(t('notePlaceholder'))}"
            data-testid="input-daily-note"
            data-field="dailyNote"
          >${escapeHtml(state.noteModal.note)}</textarea>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-secondary" data-action="close-note-modal">${escapeHtml(t('cancel'))}</button>
          <button type="button" class="btn btn-primary" data-testid="btn-save-note" data-action="save-note">${escapeHtml(t('saveNote'))}</button>
        </div>
      </div>
    </div>
  `;
}

function renderDetailModal() {
  const dm = state.detailModal;
  if (!dm.open) return '';
  const data = dm.data;
  const habit = data?.habit || state.habits.find((h) => h.id === dm.habitId);
  const stats = data?.stats || {};
  const todayStr = getLocalTodayStr();
  const weekStart = Number(state.settings.weekStart) || 1;
  const dowLabels = getWeekdayLabels(state.settings.language, weekStart);

  const days = getMonthDays(dm.month);
  const firstIso = getIsoWeekday(days[0]);
  const leadingBlanks = weekStart === 7 ? (firstIso === 7 ? 0 : firstIso) : firstIso - 1;
  const logsMap = normalizeMonthLogs(data?.monthLogs);
  const recentNotes = Array.isArray(data?.recentNotes) ? data.recentNotes : [];
  const habitColor = habit?.color || '#26C26A';

  return `
    <div class="modal-backdrop" data-action="close-backdrop">
      <div class="modal-card modal-wide" role="dialog" aria-modal="true" data-testid="detail-modal" style="--habit-color: ${escapeHtml(habitColor)}">
        <div class="modal-header">
          <div style="display:flex;align-items:center;gap:10px">
            <span class="habit-icon-badge">${renderIcon(habit?.icon || 'check', 18)}</span>
            <div>
              <h2 class="modal-title">${escapeHtml(habit?.title || '')}</h2>
              ${habit?.quote ? `<div class="habit-quote">${escapeHtml(habit.quote)}</div>` : ''}
            </div>
          </div>
          <button type="button" class="icon-btn" data-testid="detail-close-btn" data-action="close-detail-modal" aria-label="Close">
            ${renderIcon('close', 16)}
          </button>
        </div>

        <div class="detail-stats-grid">
          <div class="stat-box">
            <div class="stat-label">${escapeHtml(t('detailCurrentStreak'))}</div>
            <div class="stat-value" data-testid="detail-current-streak">🔥 ${stats.currentStreak ?? habit?.streaks?.current ?? 0}</div>
          </div>
          <div class="stat-box">
            <div class="stat-label">${escapeHtml(t('detailBestStreak'))}</div>
            <div class="stat-value" data-testid="detail-best-streak">${stats.bestStreak ?? habit?.streaks?.best ?? 0}</div>
          </div>
          <div class="stat-box">
            <div class="stat-label">${escapeHtml(t('detailTotalCompletions'))}</div>
            <div class="stat-value">${stats.totalCompletions ?? 0}</div>
          </div>
          <div class="stat-box">
            <div class="stat-label">${escapeHtml(t('detailRate30d'))}</div>
            <div class="stat-value">${Math.round(Number(stats.rate30d ?? 0))}%</div>
          </div>
        </div>

        <div class="calendar-section">
          <div class="calendar-header">
            <button type="button" class="icon-btn" data-testid="detail-cal-prev" data-action="detail-cal-prev">${renderIcon('chevronLeft', 15)}</button>
            <span class="calendar-month-label">${escapeHtml(formatMonthLabel(dm.month, state.settings.language))}</span>
            <button type="button" class="icon-btn" data-testid="detail-cal-next" data-action="detail-cal-next">${renderIcon('chevronRight', 15)}</button>
          </div>
          <div class="calendar-grid">
            ${dowLabels.map((lbl) => `<div class="calendar-dow">${escapeHtml(lbl)}</div>`).join('')}
            ${Array.from({ length: leadingBlanks }).map(() => '<div class="calendar-day-empty"></div>').join('')}
            ${days
              .map((dayStr) => {
                const log = logsMap.get(dayStr);
                const isDone = Boolean(log?.completed);
                const isPartial = !isDone && (log?.value ?? 0) > 0;
                const isFuture = dayStr > todayStr;
                const isSelected = dm.selectedDay === dayStr;
                const dayNum = Number(dayStr.slice(8, 10));
                return `
                  <button
                    type="button"
                    class="calendar-day ${isDone ? 'done' : ''} ${isPartial ? 'partial' : ''} ${isSelected ? 'selected' : ''}"
                    data-testid="detail-cal-day-${dayStr}"
                    data-action="select-cal-day"
                    data-day="${dayStr}"
                    ${isFuture ? 'disabled' : ''}
                  >${dayNum}</button>
                `;
              })
              .join('')}
          </div>
          <div style="margin-top:8px;font-size:12px;color:var(--text-muted)">${escapeHtml(t('detailSelectDayHint'))}</div>
        </div>

        ${
          dm.selectedDay
            ? `
              <div class="detail-log-editor" data-testid="detail-log-editor">
                <div style="font-weight:650;margin-bottom:10px">${escapeHtml(t('detailLogTitle', { date: dm.selectedDay }))}</div>
                <div class="form-row-2" style="margin-bottom:10px">
                  <div class="field-group">
                    <label class="field-label" for="detail-log-value">${escapeHtml(t('detailLogValue'))}</label>
                    <input
                      id="detail-log-value"
                      type="number"
                      min="0"
                      max="9999"
                      class="input tabular"
                      value="${dm.editor.value}"
                      data-testid="detail-log-value"
                      data-field="detailLogValue"
                    />
                  </div>
                  <label class="checkbox-row" style="align-self:end;padding-bottom:8px">
                    <input
                      type="checkbox"
                      class="toggle-switch"
                      data-testid="detail-log-completed"
                      data-field="detailLogCompleted"
                      ${dm.editor.completed ? 'checked' : ''}
                    />
                    <span>${escapeHtml(t('detailLogCompleted'))}</span>
                  </label>
                </div>
                <div class="field-group" style="margin-bottom:10px">
                  <label class="field-label" for="detail-log-note">${escapeHtml(t('detailLogNote'))}</label>
                  <input
                    id="detail-log-note"
                    type="text"
                    maxlength="1000"
                    class="input"
                    value="${escapeHtml(dm.editor.note)}"
                    data-testid="detail-log-note"
                    data-field="detailLogNote"
                  />
                </div>
                <button type="button" class="btn btn-primary btn-sm" data-testid="detail-log-save" data-action="save-detail-log">
                  ${escapeHtml(t('detailLogSave'))}
                </button>
              </div>
            `
            : ''
        }

        <div>
          <div class="field-label" style="margin-bottom:8px">${escapeHtml(t('detailRecentNotes'))}</div>
          <div class="recent-notes-list">
            ${
              recentNotes.length > 0
                ? recentNotes
                    .map(
                      (n) => `
                        <div class="recent-note-item">
                          <div class="recent-note-date tabular">${escapeHtml(n.date || n.logDate || n.log_date || '')}</div>
                          <div>${escapeHtml(n.note || '')}</div>
                        </div>
                      `,
                    )
                    .join('')
                : `<div class="chart-empty" style="padding:12px">${escapeHtml(t('detailNoNotes'))}</div>`
            }
          </div>
        </div>
      </div>
    </div>
  `;
}

function render() {
  const root = document.getElementById('app-root');
  if (!root) return;

  const activeEl = document.activeElement;
  const preserveSearchFocus =
    activeEl && activeEl.getAttribute && activeEl.getAttribute('data-testid') === 'habit-search-input';
  const selStart = preserveSearchFocus ? activeEl.selectionStart : null;
  const selEnd = preserveSearchFocus ? activeEl.selectionEnd : null;

  let viewHtml = '';
  if (state.tab === 'today') viewHtml = renderTodayView();
  else if (state.tab === 'insights') viewHtml = renderInsightsView();
  else viewHtml = renderSettingsView();

  root.innerHTML = `
    <div class="app-shell">
      ${renderSidebar()}
      <main class="main-content">
        <div id="celebration-slot" class="celebration-slot" aria-live="polite"></div>
        ${viewHtml}
      </main>
    </div>
    ${renderHabitModal()}
    ${renderNoteModal()}
    ${renderDetailModal()}
  `;

  if (preserveSearchFocus) {
    const searchEl = root.querySelector('[data-testid="habit-search-input"]');
    if (searchEl) {
      searchEl.focus();
      if (typeof selStart === 'number' && typeof selEnd === 'number') {
        try {
          searchEl.setSelectionRange(selStart, selEnd);
        } catch {
          // ignore
        }
      }
    }
  }

  timerManager.syncDom(root);
  anim.syncCelebrationSlot(root);
  anim.flush(root);
}

async function handleClick(e) {
  const target = e.target.closest('[data-action]');
  if (!target) return;
  const action = target.dataset.action;

  if (action === 'close-backdrop') {
    if (e.target !== target) return;
    state.habitModal.open = false;
    state.noteModal.open = false;
    state.detailModal.open = false;
    render();
    return;
  }

  try {
    if (action === 'nav') {
      state.tab = target.dataset.tab;
      if (state.tab === 'insights') {
        anim.queue({ viewEnterSelector: '.main-content > section' });
        await loadInsights();
        return;
      }
      if (state.tab === 'today') {
        anim.queue({ staggerList: true, viewEnterSelector: '.main-content > section' });
      } else {
        anim.queue({ viewEnterSelector: '.main-content > section' });
      }
      render();
    } else if (action === 'toggle-theme') {
      const currentEffective = getEffectiveTheme(state.settings.theme);
      const nextTheme = currentEffective === 'dark' ? 'light' : 'dark';
      state.settings.theme = nextTheme;
      applyTheme(nextTheme);
      render();
      const crystalEl = document.querySelector('[data-testid="btn-crystal-theme-toggle"]');
      if (crystalEl) anim.animateCrystalToggle?.(crystalEl);
      await api.updateSettings({ theme: nextTheme });
    } else if (action === 'toggle-language') {
      const nextLang = state.settings.language === 'vi' ? 'en' : 'vi';
      state.settings.language = nextLang;
      t = createTranslator(nextLang);
      render();
      await api.updateSettings({ language: nextLang });
    } else if (action === 'open-widget') {
      window.open('/?mode=widget', 'habit_daily_widget', 'width=360,height=540');
    } else if (action === 'date-prev') {
      state.selectedDate = addDays(state.selectedDate, -1);
      await loadHabits();
      anim.queue({ staggerList: true });
      render();
    } else if (action === 'date-next') {
      state.selectedDate = addDays(state.selectedDate, 1);
      await loadHabits();
      anim.queue({ staggerList: true });
      render();
    } else if (action === 'date-today') {
      state.selectedDate = getLocalTodayStr();
      await loadHabits();
      anim.queue({ staggerList: true });
      render();
    } else if (action === 'set-filter') {
      state.filter = target.dataset.filter;
      anim.queue({ staggerList: true });
      render();
    } else if (action === 'timer-start') {
      const id = target.dataset.id;
      if (timerManager.start(id)) {
        const card = document.querySelector(`[data-testid="habit-card-${id}"]`);
        anim.animateTimerStart?.(card, card?.querySelector('.habit-liquid-fill'));
      }
    } else if (action === 'timer-pause') {
      const id = target.dataset.id;
      if (timerManager.pause(id)) {
        const card = document.querySelector(`[data-testid="habit-card-${id}"]`);
        anim.animateTimerPause?.(card, card?.querySelector('.habit-liquid-fill'));
      }
    } else if (action === 'timer-resume') {
      const id = target.dataset.id;
      if (timerManager.resume(id)) {
        const card = document.querySelector(`[data-testid="habit-card-${id}"]`);
        anim.animateTimerStart?.(card, card?.querySelector('.habit-liquid-fill'));
      }
    } else if (action === 'timer-reset') {
      timerManager.reset(target.dataset.id);
    } else if (action === 'habit-toggle') {
      const id = target.dataset.id;
      const prevRate = state.summary?.completionRate ?? 0;
      const res = await api.checkinHabit(id, {
        date: state.selectedDate,
        action: 'toggle',
      });
      if (res?.log?.completed) {
        timerManager.cleanupHabit(id, state.selectedDate);
      }
      await loadHabits();
      const nextRate = state.summary?.completionRate ?? 0;
      const updates = { checkPopId: id };
      if (prevRate < 100 && nextRate >= 100 && state.summary?.dueCount > 0) {
        updates.celebrateBanner = {
          title: t('celebrationAllDone'),
          subtitle: t('dueCompleted', {
            done: state.summary.completedDueCount,
            total: state.summary.dueCount,
          }),
        };
      }
      anim.queue(updates);
      render();
    } else if (action === 'habit-inc') {
      const id = target.dataset.id;
      const prevRate = state.summary?.completionRate ?? 0;
      const res = await api.checkinHabit(id, {
        date: state.selectedDate,
        action: 'increment',
      });
      if (res?.log?.completed) {
        timerManager.cleanupHabit(id, state.selectedDate);
      }
      await loadHabits();
      const nextRate = state.summary?.completionRate ?? 0;
      const updates = { counterPopId: id };
      if (prevRate < 100 && nextRate >= 100 && state.summary?.dueCount > 0) {
        updates.celebrateBanner = {
          title: t('celebrationAllDone'),
          subtitle: t('dueCompleted', {
            done: state.summary.completedDueCount,
            total: state.summary.dueCount,
          }),
        };
      }
      anim.queue(updates);
      render();
    } else if (action === 'habit-dec') {
      const id = target.dataset.id;
      await api.checkinHabit(id, {
        date: state.selectedDate,
        action: 'decrement',
      });
      await loadHabits();
      anim.queue({ counterPopId: id });
      render();
    } else if (action === 'open-create') {
      state.habitModal = {
        open: true,
        mode: 'create',
        editingId: null,
        error: '',
        form: makeDefaultHabitForm(),
      };
      anim.queue({ modalOpenedTestId: 'habit-modal' });
      render();
    } else if (action === 'open-edit') {
      const h = state.habits.find((item) => item.id === target.dataset.id);
      if (!h) return;
      const totalSec = Math.max(0, Number(h.timerSeconds || 0));
      state.habitModal = {
        open: true,
        mode: 'edit',
        editingId: h.id,
        error: '',
        form: {
          title: h.title || '',
          quote: h.quote || '',
          icon: h.icon || 'check',
          color: h.color || HABIT_SWATCH_COLORS[0],
          scheduleType: h.scheduleType || 'daily',
          scheduleDays: Array.isArray(h.scheduleDays) && h.scheduleDays.length ? [...h.scheduleDays] : [1, 2, 3, 4, 5],
          weeklyTarget: h.weeklyTarget || 3,
          targetType: h.targetType || 'check',
          targetCount: h.targetCount || 1,
          unit: h.unit || '',
          timerMinutes: Math.floor(totalSec / 60),
          timerSeconds: totalSec % 60,
          reminderEnabled: Boolean(h.reminderEnabled),
          reminderTime: h.reminderTime || '09:00',
        },
      };
      anim.queue({ modalOpenedTestId: 'habit-modal' });
      render();
    } else if (action === 'close-habit-modal') {
      state.habitModal.open = false;
      render();
    } else if (action === 'pick-icon') {
      state.habitModal.form.icon = target.dataset.icon;
      render();
    } else if (action === 'pick-color') {
      state.habitModal.form.color = target.dataset.color;
      render();
    } else if (action === 'toggle-weekday') {
      const day = Number(target.dataset.day);
      const list = state.habitModal.form.scheduleDays;
      const idx = list.indexOf(day);
      if (idx >= 0) list.splice(idx, 1);
      else list.push(day);
      list.sort((a, b) => a - b);
      render();
    } else if (action === 'timer-preset') {
      const sec = Math.max(0, Number(target.dataset.seconds) || 0);
      state.habitModal.form.timerMinutes = Math.floor(sec / 60);
      state.habitModal.form.timerSeconds = sec % 60;
      state.habitModal.error = '';
      render();
    } else if (action === 'open-note') {
      const h = state.habits.find((item) => item.id === target.dataset.id);
      if (!h) return;
      state.noteModal = {
        open: true,
        habitId: h.id,
        habitTitle: h.title,
        note: h.todayLog?.note || '',
      };
      anim.queue({ modalOpenedTestId: 'note-modal' });
      render();
    } else if (action === 'close-note-modal') {
      state.noteModal.open = false;
      render();
    } else if (action === 'save-note') {
      await api.updateHabitLog(state.noteModal.habitId, state.selectedDate, {
        note: state.noteModal.note,
      });
      state.noteModal.open = false;
      await loadHabits();
      render();
      showToast(t('toastSaved'));
    } else if (action === 'open-detail') {
      state.detailModal = {
        open: true,
        habitId: target.dataset.id,
        month: state.selectedDate.slice(0, 7),
        data: null,
        selectedDay: state.selectedDate <= getLocalTodayStr() ? state.selectedDate : getLocalTodayStr(),
        editor: { value: 0, completed: false, note: '' },
      };
      anim.queue({ modalOpenedTestId: 'detail-modal' });
      render();
      await loadHabitDetail();
    } else if (action === 'close-detail-modal') {
      state.detailModal.open = false;
      render();
    } else if (action === 'detail-cal-prev') {
      state.detailModal.month = addMonths(state.detailModal.month, -1);
      await loadHabitDetail();
    } else if (action === 'detail-cal-next') {
      state.detailModal.month = addMonths(state.detailModal.month, 1);
      await loadHabitDetail();
    } else if (action === 'select-cal-day') {
      const day = target.dataset.day;
      state.detailModal.selectedDay = day;
      const logsMap = normalizeMonthLogs(state.detailModal.data?.monthLogs);
      const existing = logsMap.get(day);
      state.detailModal.editor = {
        value: existing?.value ?? 0,
        completed: Boolean(existing?.completed),
        note: existing?.note ?? '',
      };
      render();
    } else if (action === 'save-detail-log') {
      const dm = state.detailModal;
      await api.updateHabitLog(dm.habitId, dm.selectedDay, {
        value: Number(dm.editor.value) || 0,
        completed: Boolean(dm.editor.completed),
        note: dm.editor.note,
      });
      await Promise.all([loadHabitDetail(), loadHabits()]);
      render();
      showToast(t('toastSaved'));
    } else if (action === 'toggle-archive') {
      const h = state.habits.find((item) => item.id === target.dataset.id);
      if (!h) return;
      await api.archiveHabit(h.id, !h.archived);
      timerManager.cleanupHabit(h.id);
      await loadHabits();
      render();
    } else if (action === 'delete-habit') {
      const id = target.dataset.id;
      await api.deleteHabit(id);
      timerManager.cleanupHabit(id);
      await loadHabits();
      render();
      showToast(t('toastDeleted'));
    } else if (action === 'move-up' || action === 'move-down') {
      const filtered = getFilteredHabits().filter((h) => !h.archived);
      const idx = filtered.findIndex((h) => h.id === target.dataset.id);
      const swapIdx = action === 'move-up' ? idx - 1 : idx + 1;
      if (idx < 0 || swapIdx < 0 || swapIdx >= filtered.length) return;
      const activeAll = state.habits.filter((h) => !h.archived);
      const idA = filtered[idx].id;
      const idB = filtered[swapIdx].id;
      const posA = activeAll.findIndex((h) => h.id === idA);
      const posB = activeAll.findIndex((h) => h.id === idB);
      if (posA >= 0 && posB >= 0) {
        [activeAll[posA], activeAll[posB]] = [activeAll[posB], activeAll[posA]];
        await api.reorderHabits(activeAll.map((h) => h.id));
        await loadHabits();
        render();
      }
    }
  } catch (err) {
    showToast(err.message || t('toastError'), true);
  }
}

function handleInput(e) {
  const field = e.target.dataset.field;
  if (!field) return;

  if (field === 'searchQuery') {
    state.searchQuery = e.target.value;
    render();
    return;
  }

  if (state.habitModal.open && state.habitModal.form) {
    const f = state.habitModal.form;
    if (field === 'title') f.title = e.target.value;
    else if (field === 'quote') f.quote = e.target.value;
    else if (field === 'color') f.color = e.target.value;
    else if (field === 'weeklyTarget') f.weeklyTarget = Number(e.target.value) || 1;
    else if (field === 'targetCount') f.targetCount = Number(e.target.value) || 1;
    else if (field === 'unit') f.unit = e.target.value;
    else if (field === 'timerMinutes') f.timerMinutes = e.target.value;
    else if (field === 'timerSeconds') f.timerSeconds = e.target.value;
    else if (field === 'reminderTime') f.reminderTime = e.target.value;
  } else if (field === 'dailyNote' && state.noteModal.open) {
    state.noteModal.note = e.target.value;
  } else if (field === 'detailLogValue' && state.detailModal.open) {
    state.detailModal.editor.value = Number(e.target.value) || 0;
  } else if (field === 'detailLogNote' && state.detailModal.open) {
    state.detailModal.editor.note = e.target.value;
  }
}

async function handleChange(e) {
  const el = e.target;
  const field = el.dataset.field;
  const action = el.dataset.action;

  if (field && state.habitModal.open && state.habitModal.form) {
    const f = state.habitModal.form;
    if (field === 'scheduleType') {
      f.scheduleType = el.value;
      render();
    } else if (field === 'targetType') {
      f.targetType = el.value;
      if (f.targetType === 'check') f.targetCount = 1;
      else if (f.targetCount < 2) f.targetCount = 8;
      render();
    } else if (field === 'reminderEnabled') {
      f.reminderEnabled = el.checked;
      render();
    }
    return;
  }

  if (field === 'detailLogCompleted' && state.detailModal.open) {
    state.detailModal.editor.completed = el.checked;
    return;
  }

  try {
    if (action === 'insights-habit') {
      state.insights.habitId = el.value;
      await loadInsights();
    } else if (action === 'insights-range') {
      state.insights.range = el.value;
      await loadInsights();
    } else if (action === 'setting-theme') {
      state.settings.theme = el.value;
      applyTheme(el.value);
      await api.updateSettings({ theme: el.value });
      render();
    } else if (action === 'setting-language') {
      state.settings.language = el.value;
      t = createTranslator(el.value);
      await api.updateSettings({ language: el.value });
      render();
    } else if (action === 'setting-week-start') {
      state.settings.weekStart = Number(el.value);
      await api.updateSettings({ weekStart: Number(el.value) });
      render();
    } else if (action === 'setting-compact') {
      state.settings.compactMode = el.checked;
      await api.updateSettings({ compactMode: el.checked });
      render();
    } else if (action === 'setting-reminders') {
      state.settings.remindersEnabled = el.checked;
      await api.updateSettings({ remindersEnabled: el.checked });
      render();
    } else if (action === 'setting-tray') {
      state.settings.minimizeToTray = el.checked;
      await api.updateSettings({ minimizeToTray: el.checked });
      render();
    } else if (action === 'import-json') {
      const file = el.files?.[0];
      if (!file) return;
      const modeEl = document.querySelector('[data-testid="select-import-mode"]');
      const mode = modeEl ? modeEl.value : 'merge';
      const raw = await file.text();
      let parsed;
      try {
        parsed = JSON.parse(raw);
      } catch {
        state.importStatus = { text: t('importError'), isError: true };
        render();
        return;
      }
      const res = await api.importJson(mode, parsed);
      state.importStatus = {
        text: t('importSuccess', {
          habits: res.importedHabits ?? 0,
          logs: res.importedLogs ?? 0,
        }),
        isError: false,
      };
      await refreshActiveData();
    }
  } catch (err) {
    showToast(err.message || t('toastError'), true);
  }
}

async function handleSubmit(e) {
  const form = e.target.closest('[data-action="save-habit-form"]');
  if (!form) return;
  e.preventDefault();

  const f = state.habitModal.form;
  const trimmedTitle = f.title.trim();
  if (!trimmedTitle) {
    state.habitModal.error = t('fieldTitle') + ' is required.';
    render();
    return;
  }

  const minRaw = String(f.timerMinutes ?? '').trim();
  const secRaw = String(f.timerSeconds ?? '').trim();
  const minVal = minRaw === '' ? 0 : Number(minRaw);
  const secVal = secRaw === '' ? 0 : Number(secRaw);

  if (
    !Number.isInteger(minVal) ||
    !Number.isInteger(secVal) ||
    minVal < 0 ||
    minVal > 1440 ||
    secVal < 0 ||
    secVal > 59 ||
    minVal * 60 + secVal > 86400
  ) {
    state.habitModal.error = t('timerInvalidError');
    render();
    return;
  }

  const timerSeconds = minVal * 60 + secVal;

  const payload = {
    title: trimmedTitle,
    quote: f.quote.trim(),
    icon: f.icon,
    color: /^#[0-9A-Fa-f]{6}$/.test(f.color.trim()) ? f.color.trim() : '#26C26A',
    scheduleType: f.scheduleType,
    scheduleDays: f.scheduleType === 'weekdays' ? f.scheduleDays : [],
    weeklyTarget: f.scheduleType === 'weekly_count' ? Number(f.weeklyTarget) || 3 : 3,
    targetType: f.targetType,
    targetCount: f.targetType === 'counter' ? Math.max(1, Number(f.targetCount) || 1) : 1,
    unit: f.targetType === 'counter' ? f.unit.trim() : '',
    timerSeconds,
    reminderEnabled: Boolean(f.reminderEnabled),
    reminderTime: f.reminderEnabled ? f.reminderTime || '09:00' : null,
  };

  try {
    if (state.habitModal.mode === 'edit' && state.habitModal.editingId) {
      const prevHabit = state.habits.find((h) => h.id === state.habitModal.editingId);
      await api.updateHabit(state.habitModal.editingId, payload);
      if (prevHabit && Number(prevHabit.timerSeconds || 0) !== timerSeconds) {
        timerManager.cleanupHabit(state.habitModal.editingId);
      }
    } else {
      await api.createHabit(payload);
    }
    state.habitModal.open = false;
    state.habitModal.error = '';
    await loadHabits();
    render();
    showToast(t('toastSaved'));
  } catch (err) {
    state.habitModal.error = err.message || t('toastError');
    render();
  }
}

export async function initApp() {
  const root = document.getElementById('app-root');
  if (!root) return;

  anim.attach(root);
  root.addEventListener('click', handleClick);
  root.addEventListener('input', handleInput);
  root.addEventListener('change', handleChange);
  root.addEventListener('submit', handleSubmit);

  await Promise.all([loadSettings(), loadHabits()]);
  await timerManager.hydrateAndRecoverOverdue();
  anim.queue({ dashboardEntrance: true, staggerList: true });
  render();
  setupSse();
}
