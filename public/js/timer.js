import { renderMascot } from './mascots.js';

const STORAGE_KEY = 'habitdaily_timers_v2';
const CLAIM_PREFIX = 'habitdaily_timer_claim_';
const CLAIM_TTL_MS = 15000;

export function formatCountdown(totalSeconds) {
  const sec = Math.max(0, Math.ceil(Number(totalSeconds) || 0));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) {
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function readStorageMap() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeStorageMap(map) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore quota errors
  }
}

function makeKey(habitId, dateStr) {
  return `${habitId}:${dateStr}`;
}

function makeClaimKey(habitId, dateStr) {
  return `${CLAIM_PREFIX}${habitId}_${dateStr}`;
}

export function createTimerManager({
  getHabits,
  getTodayStr,
  onAutoComplete,
  onStateChange,
  tabId = `tab_${Math.random().toString(36).slice(2, 10)}`,
}) {
  let sessions = {};
  let tickInterval = null;
  let rafId = null;
  const completingKeys = new Set();

  function loadFromStorage() {
    const todayStr = getTodayStr();
    const raw = readStorageMap();
    const cleaned = {};
    let changed = false;

    for (const [key, entry] of Object.entries(raw)) {
      if (!entry || typeof entry !== 'object') {
        changed = true;
        continue;
      }
      if (entry.dateStr !== todayStr) {
        changed = true;
        continue;
      }
      cleaned[key] = entry;
    }

    sessions = cleaned;
    if (changed) {
      writeStorageMap(sessions);
    }
  }

  function persist() {
    writeStorageMap(sessions);
  }

  function hasRunningSessions() {
    return Object.values(sessions).some((s) => s && s.status === 'running');
  }

  function rafLoop() {
    rafId = null;
    if (!hasRunningSessions()) return;
    tick();
    if (hasRunningSessions() && typeof requestAnimationFrame === 'function') {
      rafId = requestAnimationFrame(rafLoop);
    }
  }

  function ensureTicker() {
    if (hasRunningSessions()) {
      if (!tickInterval) {
        // Background-tab fallback so timers still auto-complete when rAF is throttled
        tickInterval = setInterval(tick, 200);
      }
      if (!rafId && typeof requestAnimationFrame === 'function') {
        rafId = requestAnimationFrame(rafLoop);
      }
    } else {
      if (tickInterval) {
        clearInterval(tickInterval);
        tickInterval = null;
      }
      if (rafId && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    }
  }

  function acquireClaim(habitId, dateStr) {
    const claimKey = makeClaimKey(habitId, dateStr);
    const now = Date.now();
    try {
      const existingRaw = localStorage.getItem(claimKey);
      if (existingRaw) {
        const parsed = JSON.parse(existingRaw);
        if (parsed && parsed.owner !== tabId && now - Number(parsed.ts || 0) < CLAIM_TTL_MS) {
          return false;
        }
      }
      localStorage.setItem(claimKey, JSON.stringify({ owner: tabId, ts: now }));
      const verifyRaw = localStorage.getItem(claimKey);
      const verify = verifyRaw ? JSON.parse(verifyRaw) : null;
      return Boolean(verify && verify.owner === tabId);
    } catch {
      return true;
    }
  }

  function releaseClaim(habitId, dateStr) {
    try {
      localStorage.removeItem(makeClaimKey(habitId, dateStr));
    } catch {
      // ignore
    }
  }

  function getSession(habitId, dateStr = getTodayStr()) {
    return sessions[makeKey(habitId, dateStr)] || null;
  }

  function getRemainingMs(habit) {
    if (!habit || !habit.timerSeconds) return 0;
    const todayStr = getTodayStr();
    const session = getSession(habit.id, todayStr);
    if (!session) return habit.timerSeconds * 1000;
    if (session.status === 'running') {
      return Math.max(0, Number(session.endsAtMs) - Date.now());
    }
    return Math.max(0, Number(session.remainingMs ?? habit.timerSeconds * 1000));
  }

  function getDisplayState(habit, dateStr = getTodayStr()) {
    const totalSec = Math.max(0, Number(habit?.timerSeconds || 0));
    if (!totalSec) {
      return { status: 'none', remainingMs: 0, remainingSeconds: 0, totalSeconds: 0, progress: 0, text: '' };
    }
    const todayStr = getTodayStr();
    if (dateStr !== todayStr) {
      return {
        status: 'idle',
        remainingMs: totalSec * 1000,
        remainingSeconds: totalSec,
        totalSeconds: totalSec,
        progress: 0,
        text: formatCountdown(totalSec),
      };
    }

    const session = getSession(habit.id, todayStr);
    let status = 'idle';
    let remainingMs = totalSec * 1000;
    if (session) {
      status = session.status === 'running' ? 'running' : session.status === 'paused' ? 'paused' : 'idle';
      remainingMs =
        status === 'running'
          ? Math.max(0, Number(session.endsAtMs) - Date.now())
          : Math.max(0, Number(session.remainingMs ?? totalSec * 1000));
    }
    const remainingSeconds = Math.ceil(remainingMs / 1000);
    const totalMs = totalSec * 1000;
    const progress = totalMs > 0 ? Math.max(0, Math.min(1, 1 - remainingMs / totalMs)) : 0;

    return {
      status,
      remainingMs,
      remainingSeconds,
      totalSeconds: totalSec,
      progress,
      text: formatCountdown(remainingSeconds),
    };
  }

  async function completeSession(session) {
    const key = makeKey(session.habitId, session.dateStr);
    if (completingKeys.has(key)) return;
    completingKeys.add(key);

    try {
      const claimed = acquireClaim(session.habitId, session.dateStr);
      delete sessions[key];
      persist();
      ensureTicker();

      if (!claimed) {
        if (onStateChange) onStateChange(session.habitId, 'claimed-elsewhere');
        return;
      }

      const habits = getHabits() || [];
      const habit = habits.find((h) => h.id === session.habitId);
      if (typeof document !== 'undefined') {
        const fillEl = document.querySelector(`[data-testid="habit-liquid-fill-${session.habitId}"]`);
        if (fillEl) {
          fillEl.style.transform = 'scaleX(1)';
          fillEl.dataset.progress = '1.0000';
        }
      }
      if (habit && onAutoComplete) {
        await onAutoComplete(habit, session.dateStr);
      }
    } finally {
      completingKeys.delete(key);
      setTimeout(() => releaseClaim(session.habitId, session.dateStr), 2500);
    }
  }

  function tick() {
    const todayStr = getTodayStr();
    const now = Date.now();
    const expired = [];

    for (const [key, session] of Object.entries(sessions)) {
      if (!session || session.dateStr !== todayStr) {
        delete sessions[key];
        continue;
      }
      if (session.status === 'running' && Number(session.endsAtMs) <= now) {
        expired.push({ ...session });
      }
    }

    syncDom(document);

    for (const session of expired) {
      completeSession(session).catch(() => {});
    }
  }

  function start(habitId) {
    const habits = getHabits() || [];
    const habit = habits.find((h) => h.id === habitId);
    if (!habit || !habit.timerSeconds) return false;
    const todayStr = getTodayStr();
    const key = makeKey(habitId, todayStr);
    const remainingMs = habit.timerSeconds * 1000;
    sessions[key] = {
      habitId,
      dateStr: todayStr,
      totalSeconds: habit.timerSeconds,
      status: 'running',
      remainingMs,
      endsAtMs: Date.now() + remainingMs,
    };
    persist();
    ensureTicker();
    if (onStateChange) onStateChange(habitId, 'start');
    syncDom(document);
    return true;
  }

  function pause(habitId) {
    const todayStr = getTodayStr();
    const key = makeKey(habitId, todayStr);
    const session = sessions[key];
    if (!session || session.status !== 'running') return false;
    const remainingMs = Math.max(0, Number(session.endsAtMs) - Date.now());
    sessions[key] = {
      ...session,
      status: 'paused',
      remainingMs,
      endsAtMs: null,
    };
    persist();
    ensureTicker();
    if (onStateChange) onStateChange(habitId, 'pause');
    syncDom(document);
    return true;
  }

  function resume(habitId) {
    const todayStr = getTodayStr();
    const key = makeKey(habitId, todayStr);
    const session = sessions[key];
    if (!session || session.status !== 'paused') return false;
    const remainingMs = Math.max(200, Number(session.remainingMs) || session.totalSeconds * 1000);
    sessions[key] = {
      ...session,
      status: 'running',
      remainingMs,
      endsAtMs: Date.now() + remainingMs,
    };
    persist();
    ensureTicker();
    if (onStateChange) onStateChange(habitId, 'resume');
    syncDom(document);
    return true;
  }

  function reset(habitId) {
    const todayStr = getTodayStr();
    const key = makeKey(habitId, todayStr);
    if (sessions[key]) {
      delete sessions[key];
      persist();
      ensureTicker();
    }
    if (onStateChange) onStateChange(habitId, 'reset');
    syncDom(document);
    return true;
  }

  function cleanupHabit(habitId, dateStr = null) {
    let removed = false;
    for (const [key, entry] of Object.entries(sessions)) {
      if (entry && entry.habitId === habitId && (!dateStr || entry.dateStr === dateStr)) {
        delete sessions[key];
        removed = true;
      }
    }
    if (removed) {
      persist();
      ensureTicker();
      syncDom(document);
    }
  }

  function reconcileHabits(habits = []) {
    const todayStr = getTodayStr();
    const byId = new Map(habits.map((h) => [h.id, h]));
    let changed = false;

    for (const [key, session] of Object.entries(sessions)) {
      const h = byId.get(session.habitId);
      if (!h || h.archived || !h.timerSeconds || Number(h.timerSeconds) !== Number(session.totalSeconds)) {
        delete sessions[key];
        changed = true;
      } else if (session.dateStr !== todayStr) {
        delete sessions[key];
        changed = true;
      }
    }

    if (changed) {
      persist();
      ensureTicker();
    }
  }

  function getActiveSessions(dateStr = getTodayStr()) {
    return Object.values(sessions).filter(
      (s) => s && s.dateStr === dateStr && (s.status === 'running' || s.status === 'paused'),
    );
  }

  function syncDom(root = document) {
    if (!root || typeof root.querySelectorAll !== 'function') return;
    const habits = getHabits() || [];
    const byId = new Map(habits.map((h) => [h.id, h]));

    const cards = root.querySelectorAll('[data-timer-habit-id]');
    cards.forEach((card) => {
      const habitId = card.getAttribute('data-timer-habit-id');
      const cardDate = card.getAttribute('data-timer-date') || getTodayStr();
      const habit = byId.get(habitId);
      if (!habit || !habit.timerSeconds) return;

      const ds = getDisplayState(habit, cardDate);
      const isRunning = ds.status === 'running';
      const isPaused = ds.status === 'paused';
      const isCompleted =
        card.classList.contains('completed') || card.classList.contains('is-completed');

      card.classList.toggle('timer-running', isRunning);
      card.classList.toggle('is-running', isRunning);
      card.classList.toggle('timer-paused', isPaused);
      card.classList.toggle('is-paused', isPaused);

      const fillEl = card.querySelector('.habit-liquid-fill');
      if (fillEl) {
        const visualProgress = isRunning || isPaused ? ds.progress : isCompleted ? 1 : 0;
        const clamped = Math.max(0, Math.min(1, visualProgress));
        fillEl.style.transform = `scaleX(${clamped.toFixed(4)})`;
        fillEl.dataset.progress = clamped.toFixed(4);
      }

      const displayEl = card.querySelector(`[data-testid="habit-timer-display-${habitId}"]`);
      if (displayEl && displayEl.textContent !== ds.text) {
        displayEl.textContent = ds.text;
      }

      const ringFill = card.querySelector('.timer-ring-fill');
      if (ringFill) {
        const radius = Number(ringFill.getAttribute('r') || 11);
        const circ = 2 * Math.PI * radius;
        const offset = circ * (1 - ds.progress);
        ringFill.style.strokeDasharray = circ.toFixed(2);
        ringFill.style.strokeDashoffset = offset.toFixed(2);
      }

      const mascotHost = card.querySelector('[data-timer-mascot-host]');
      if (mascotHost) {
        const hasMascot = Boolean(mascotHost.querySelector(`[data-testid="mascot-timer-${habitId}"]`));
        if (isRunning && !hasMascot) {
          mascotHost.innerHTML = renderMascot('timer', { habitId });
        } else if (!isRunning && hasMascot) {
          mascotHost.innerHTML = '';
        }
      }
    });

    const railDisplays = root.querySelectorAll('[data-rail-timer-display]');
    railDisplays.forEach((el) => {
      const habitId = el.getAttribute('data-rail-timer-display');
      const habit = byId.get(habitId);
      if (!habit || !habit.timerSeconds) return;
      const ds = getDisplayState(habit, getTodayStr());
      if (el.textContent !== ds.text) {
        el.textContent = ds.text;
      }
    });
  }

  async function hydrateAndRecoverOverdue() {
    loadFromStorage();
    reconcileHabits(getHabits() || []);
    ensureTicker();

    const todayStr = getTodayStr();
    const now = Date.now();
    const overdue = Object.values(sessions).filter(
      (s) => s && s.dateStr === todayStr && s.status === 'running' && Number(s.endsAtMs) <= now,
    );

    for (const session of overdue) {
      await completeSession({ ...session });
    }
    syncDom(document);
  }

  function handleStorageEvent(e) {
    if (e.key === STORAGE_KEY) {
      loadFromStorage();
      ensureTicker();
      if (onStateChange) onStateChange(null, 'storage-sync');
      syncDom(document);
    }
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('storage', handleStorageEvent);
  }

  function destroy() {
    if (tickInterval) {
      clearInterval(tickInterval);
      tickInterval = null;
    }
    if (rafId && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', handleStorageEvent);
    }
  }

  return {
    hydrateAndRecoverOverdue,
    reconcileHabits,
    getSession,
    getActiveSessions,
    getRemainingMs,
    getDisplayState,
    start,
    pause,
    resume,
    reset,
    cleanupHabit,
    syncDom,
    destroy,
  };
}
