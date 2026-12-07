export const ICON_KEYS = [
  'check',
  'water',
  'book',
  'dumbbell',
  'meditation',
  'sleep',
  'run',
  'code',
  'journal',
  'pill',
  'apple',
  'sun',
  'moon',
  'music',
  'walk',
  'study',
  'savings',
  'clean',
  'smile',
  'heart',
  'flame',
  'leaf',
  'clock',
  'target',
];

export const COLOR_PALETTE = [
  '#FF5A5F',
  '#FF8A00',
  '#F5B700',
  '#10B981',
  '#14B8A6',
  '#0EA5E9',
  '#6366F1',
  '#8B5CF6',
  '#EC4899',
  '#F43F5E',
  '#64748B',
  '#22C55E',
];

export const DEFAULT_COLOR = '#6366F1';
export const DEFAULT_ICON = 'check';
export const SCHEDULE_TYPES = ['daily', 'weekdays', 'weekly_count'];
export const TARGET_TYPES = ['check', 'counter'];
export const SNOOZE_MINUTES = [5, 60, 240];
export const THEMES = ['light', 'dark', 'system'];
export const LANGUAGES = ['en', 'vi'];
export const WEEK_STARTS = [1, 7];
export const MAX_TIMER_SECONDS = 86400;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;

export class AppError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
  }
}

export function isValidDateStr(value) {
  if (typeof value !== 'string' || !DATE_RE.test(value)) {
    return false;
  }
  const [yStr, mStr, dStr] = value.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const day = Number(dStr);
  const dt = new Date(Date.UTC(year, month - 1, day, 12, 0, 0, 0));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

export function isValidMonthStr(value) {
  return typeof value === 'string' && MONTH_RE.test(value);
}

export function isValidTimeStr(value) {
  return typeof value === 'string' && TIME_RE.test(value);
}

export function parseDateToUtcNoonMs(dateStr) {
  if (!isValidDateStr(dateStr)) {
    throw new AppError(400, 'INVALID_DATE', `Invalid date: ${dateStr}`);
  }
  const [y, m, d] = dateStr.split('-').map(Number);
  return Date.UTC(y, m - 1, d, 12, 0, 0, 0);
}

export function formatUtcNoonMs(ms) {
  const dt = new Date(ms);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDays(dateStr, deltaDays) {
  const ms = parseDateToUtcNoonMs(dateStr);
  return formatUtcNoonMs(ms + deltaDays * 86400000);
}

export function diffDays(fromDateStr, toDateStr) {
  const fromMs = parseDateToUtcNoonMs(fromDateStr);
  const toMs = parseDateToUtcNoonMs(toDateStr);
  return Math.round((toMs - fromMs) / 86400000);
}

export function getIsoWeekday(dateStr) {
  const ms = parseDateToUtcNoonMs(dateStr);
  const day = new Date(ms).getUTCDay();
  return day === 0 ? 7 : day;
}

export function getMonthBounds(monthStr) {
  if (!isValidMonthStr(monthStr)) {
    throw new AppError(400, 'INVALID_MONTH', `Invalid month: ${monthStr}`);
  }
  const [y, m] = monthStr.split('-').map(Number);
  const startDate = `${monthStr}-01`;
  const lastDay = new Date(Date.UTC(y, m, 0, 12, 0, 0, 0)).getUTCDate();
  const endDate = `${monthStr}-${String(lastDay).padStart(2, '0')}`;
  return { startDate, endDate, daysInMonth: lastDay };
}

export function getLocalDateStr(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getLocalTimeStr(date = new Date()) {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function resolveLocalNow(params = {}) {
  let nowDate = new Date();
  if (params.now !== undefined && params.now !== null && params.now !== '') {
    if (typeof params.now !== 'string') {
      throw new AppError(400, 'INVALID_NOW', 'now must be an ISO-8601 string');
    }
    const parsed = new Date(params.now);
    if (Number.isNaN(parsed.getTime())) {
      throw new AppError(400, 'INVALID_NOW', 'Invalid now timestamp');
    }
    nowDate = parsed;
  }

  let localDate;
  if (params.localDate !== undefined && params.localDate !== null && params.localDate !== '') {
    if (!isValidDateStr(params.localDate)) {
      throw new AppError(400, 'INVALID_DATE', 'Invalid localDate (expected YYYY-MM-DD)');
    }
    localDate = params.localDate;
  } else {
    localDate = getLocalDateStr(nowDate);
  }

  let localTime;
  if (params.localTime !== undefined && params.localTime !== null && params.localTime !== '') {
    if (!isValidTimeStr(params.localTime)) {
      throw new AppError(400, 'INVALID_TIME', 'Invalid localTime (expected HH:MM)');
    }
    localTime = params.localTime;
  } else {
    localTime = getLocalTimeStr(nowDate);
  }

  return {
    nowDate,
    nowMs: nowDate.getTime(),
    nowIso: nowDate.toISOString(),
    localDate,
    localTime,
  };
}

export function assertNotFutureDate(dateStr, todayLocal = getLocalDateStr()) {
  if (!isValidDateStr(dateStr)) {
    throw new AppError(400, 'INVALID_DATE', 'Invalid date (expected YYYY-MM-DD)');
  }
  if (dateStr > todayLocal) {
    throw new AppError(400, 'FUTURE_DATE_NOT_ALLOWED', 'Cannot log future dates');
  }
}

function normalizeScheduleDays(scheduleType, scheduleDays) {
  if (scheduleType !== 'weekdays') {
    if (scheduleDays === undefined || scheduleDays === null) {
      return [];
    }
    if (!Array.isArray(scheduleDays)) {
      throw new AppError(400, 'INVALID_SCHEDULE_DAYS', 'scheduleDays must be an array');
    }
    return [];
  }

  if (!Array.isArray(scheduleDays) || scheduleDays.length === 0) {
    throw new AppError(
      400,
      'INVALID_SCHEDULE_DAYS',
      'scheduleDays must be a non-empty array of weekdays 1..7 for weekdays schedule'
    );
  }

  const unique = new Set();
  for (const d of scheduleDays) {
    if (!Number.isInteger(d) || d < 1 || d > 7) {
      throw new AppError(400, 'INVALID_SCHEDULE_DAYS', 'scheduleDays entries must be integers 1..7');
    }
    unique.add(d);
  }
  return Array.from(unique).sort((a, b) => a - b);
}

export function validateHabitCreate(body, todayLocal = getLocalDateStr()) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new AppError(400, 'INVALID_BODY', 'Request body must be a JSON object');
  }

  if (typeof body.title !== 'string') {
    throw new AppError(400, 'INVALID_TITLE', 'title is required');
  }
  const title = body.title.trim();
  if (title.length < 1 || title.length > 120) {
    throw new AppError(400, 'INVALID_TITLE', 'title must be between 1 and 120 characters');
  }

  const quote = body.quote === undefined || body.quote === null ? '' : String(body.quote);
  if (quote.length > 280) {
    throw new AppError(400, 'INVALID_QUOTE', 'quote must be at most 280 characters');
  }

  const icon = body.icon === undefined || body.icon === null || body.icon === '' ? DEFAULT_ICON : body.icon;
  if (typeof icon !== 'string' || !ICON_KEYS.includes(icon)) {
    throw new AppError(400, 'INVALID_ICON', 'Unsupported habit icon');
  }

  const color = body.color === undefined || body.color === null || body.color === '' ? DEFAULT_COLOR : body.color;
  if (typeof color !== 'string' || !HEX_COLOR_RE.test(color)) {
    throw new AppError(400, 'INVALID_COLOR', 'color must match #RRGGBB');
  }

  const scheduleType = body.scheduleType === undefined ? 'daily' : body.scheduleType;
  if (typeof scheduleType !== 'string' || !SCHEDULE_TYPES.includes(scheduleType)) {
    throw new AppError(400, 'INVALID_SCHEDULE_TYPE', 'Invalid scheduleType');
  }

  const scheduleDays = normalizeScheduleDays(scheduleType, body.scheduleDays);

  const weeklyTarget = body.weeklyTarget === undefined ? 3 : body.weeklyTarget;
  if (!Number.isInteger(weeklyTarget) || weeklyTarget < 1 || weeklyTarget > 7) {
    throw new AppError(400, 'INVALID_WEEKLY_TARGET', 'weeklyTarget must be an integer between 1 and 7');
  }

  const targetType = body.targetType === undefined ? 'check' : body.targetType;
  if (typeof targetType !== 'string' || !TARGET_TYPES.includes(targetType)) {
    throw new AppError(400, 'INVALID_TARGET_TYPE', 'Invalid targetType');
  }

  let targetCount;
  if (targetType === 'check') {
    if (body.targetCount !== undefined && body.targetCount !== 1) {
      throw new AppError(400, 'INVALID_TARGET_COUNT', 'targetCount must be 1 when targetType is check');
    }
    targetCount = 1;
  } else {
    targetCount = body.targetCount === undefined ? 1 : body.targetCount;
    if (!Number.isInteger(targetCount) || targetCount < 1 || targetCount > 9999) {
      throw new AppError(400, 'INVALID_TARGET_COUNT', 'targetCount must be an integer between 1 and 9999');
    }
  }

  const unit = body.unit === undefined || body.unit === null ? '' : String(body.unit).trim();
  if (unit.length > 24) {
    throw new AppError(400, 'INVALID_UNIT', 'unit must be at most 24 characters');
  }

  const timerSeconds = body.timerSeconds === undefined || body.timerSeconds === null ? 0 : body.timerSeconds;
  if (!Number.isInteger(timerSeconds) || timerSeconds < 0 || timerSeconds > MAX_TIMER_SECONDS) {
    throw new AppError(
      400,
      'INVALID_TIMER_SECONDS',
      `timerSeconds must be an integer between 0 and ${MAX_TIMER_SECONDS}`
    );
  }

  const reminderEnabled = body.reminderEnabled === undefined ? false : Boolean(body.reminderEnabled);
  if (body.reminderEnabled !== undefined && typeof body.reminderEnabled !== 'boolean') {
    throw new AppError(400, 'INVALID_REMINDER', 'reminderEnabled must be a boolean');
  }

  let reminderTime = body.reminderTime === undefined || body.reminderTime === '' ? null : body.reminderTime;
  if (reminderTime !== null && !isValidTimeStr(reminderTime)) {
    throw new AppError(400, 'INVALID_REMINDER_TIME', 'reminderTime must be HH:MM');
  }
  if (reminderEnabled && !reminderTime) {
    throw new AppError(400, 'INVALID_REMINDER_TIME', 'reminderTime is required when reminderEnabled is true');
  }

  const startDate = body.startDate === undefined || body.startDate === '' ? todayLocal : body.startDate;
  if (!isValidDateStr(startDate)) {
    throw new AppError(400, 'INVALID_START_DATE', 'startDate must be YYYY-MM-DD');
  }

  const sortOrder = body.sortOrder === undefined ? 0 : body.sortOrder;
  if (!Number.isInteger(sortOrder)) {
    throw new AppError(400, 'INVALID_SORT_ORDER', 'sortOrder must be an integer');
  }

  return {
    title,
    quote,
    icon,
    color,
    scheduleType,
    scheduleDays,
    weeklyTarget,
    targetType,
    targetCount,
    unit,
    timerSeconds,
    reminderEnabled,
    reminderTime,
    startDate,
    sortOrder,
  };
}

export function validateHabitUpdate(body, existing) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new AppError(400, 'INVALID_BODY', 'Request body must be a JSON object');
  }

  const nextTargetType = body.targetType !== undefined ? body.targetType : existing.targetType;
  let nextTargetCount = body.targetCount !== undefined ? body.targetCount : existing.targetCount;
  if (nextTargetType === 'check' && body.targetType === 'check' && body.targetCount === undefined) {
    nextTargetCount = 1;
  }

  const merged = {
    title: body.title !== undefined ? body.title : existing.title,
    quote: body.quote !== undefined ? body.quote : existing.quote,
    icon: body.icon !== undefined ? body.icon : existing.icon,
    color: body.color !== undefined ? body.color : existing.color,
    scheduleType: body.scheduleType !== undefined ? body.scheduleType : existing.scheduleType,
    scheduleDays: body.scheduleDays !== undefined ? body.scheduleDays : existing.scheduleDays,
    weeklyTarget: body.weeklyTarget !== undefined ? body.weeklyTarget : existing.weeklyTarget,
    targetType: nextTargetType,
    targetCount: nextTargetCount,
    unit: body.unit !== undefined ? body.unit : existing.unit,
    timerSeconds: body.timerSeconds !== undefined ? body.timerSeconds : (existing.timerSeconds ?? 0),
    reminderEnabled: body.reminderEnabled !== undefined ? body.reminderEnabled : existing.reminderEnabled,
    reminderTime: body.reminderTime !== undefined ? body.reminderTime : existing.reminderTime,
    startDate: body.startDate !== undefined ? body.startDate : existing.startDate,
    sortOrder: body.sortOrder !== undefined ? body.sortOrder : existing.sortOrder,
  };

  return validateHabitCreate(merged, existing.startDate);
}

export function validateCheckinBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new AppError(400, 'INVALID_BODY', 'Request body must be a JSON object');
  }
  if (!isValidDateStr(body.date)) {
    throw new AppError(400, 'INVALID_DATE', 'date must be YYYY-MM-DD');
  }
  const action = body.action;
  if (!['toggle', 'increment', 'decrement', 'set'].includes(action)) {
    throw new AppError(400, 'INVALID_ACTION', 'action must be toggle, increment, decrement, or set');
  }
  let value;
  if (body.value !== undefined) {
    if (!Number.isInteger(body.value) || body.value < 0 || body.value > 999999) {
      throw new AppError(400, 'INVALID_VALUE', 'value must be a non-negative integer');
    }
    value = body.value;
  } else if (action === 'set') {
    throw new AppError(400, 'INVALID_VALUE', 'value is required for action=set');
  }

  let note;
  if (body.note !== undefined) {
    if (typeof body.note !== 'string' || body.note.length > 1000) {
      throw new AppError(400, 'INVALID_NOTE', 'note must be a string up to 1000 characters');
    }
    note = body.note;
  }

  return { date: body.date, action, value, note };
}

export function validateLogUpdateBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new AppError(400, 'INVALID_BODY', 'Request body must be a JSON object');
  }

  const out = {};
  if (body.value !== undefined) {
    if (!Number.isInteger(body.value) || body.value < 0 || body.value > 999999) {
      throw new AppError(400, 'INVALID_VALUE', 'value must be a non-negative integer');
    }
    out.value = body.value;
  }
  if (body.completed !== undefined) {
    if (typeof body.completed !== 'boolean') {
      throw new AppError(400, 'INVALID_COMPLETED', 'completed must be a boolean');
    }
    out.completed = body.completed;
  }
  if (body.note !== undefined) {
    if (typeof body.note !== 'string' || body.note.length > 1000) {
      throw new AppError(400, 'INVALID_NOTE', 'note must be a string up to 1000 characters');
    }
    out.note = body.note;
  }
  return out;
}

export function validateSettingsUpdate(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new AppError(400, 'INVALID_BODY', 'Request body must be a JSON object');
  }
  const updates = {};

  if (body.theme !== undefined) {
    if (!THEMES.includes(body.theme)) {
      throw new AppError(400, 'INVALID_SETTING', 'theme must be light, dark, or system');
    }
    updates.theme = body.theme;
  }
  if (body.language !== undefined) {
    if (!LANGUAGES.includes(body.language)) {
      throw new AppError(400, 'INVALID_SETTING', 'language must be en or vi');
    }
    updates.language = body.language;
  }
  if (body.weekStart !== undefined) {
    if (!WEEK_STARTS.includes(body.weekStart)) {
      throw new AppError(400, 'INVALID_SETTING', 'weekStart must be 1 or 7');
    }
    updates.weekStart = body.weekStart;
  }
  if (body.compactMode !== undefined) {
    if (typeof body.compactMode !== 'boolean') {
      throw new AppError(400, 'INVALID_SETTING', 'compactMode must be boolean');
    }
    updates.compactMode = body.compactMode;
  }
  if (body.remindersEnabled !== undefined) {
    if (typeof body.remindersEnabled !== 'boolean') {
      throw new AppError(400, 'INVALID_SETTING', 'remindersEnabled must be boolean');
    }
    updates.remindersEnabled = body.remindersEnabled;
  }
  if (body.remindersPausedDate !== undefined) {
    if (body.remindersPausedDate !== null && !isValidDateStr(body.remindersPausedDate)) {
      throw new AppError(400, 'INVALID_SETTING', 'remindersPausedDate must be null or YYYY-MM-DD');
    }
    updates.remindersPausedDate = body.remindersPausedDate;
  }
  if (body.minimizeToTray !== undefined) {
    if (typeof body.minimizeToTray !== 'boolean') {
      throw new AppError(400, 'INVALID_SETTING', 'minimizeToTray must be boolean');
    }
    updates.minimizeToTray = body.minimizeToTray;
  }
  if (body.defaultSnoozeMinutes !== undefined) {
    if (!SNOOZE_MINUTES.includes(body.defaultSnoozeMinutes)) {
      throw new AppError(400, 'INVALID_SETTING', 'defaultSnoozeMinutes must be 5, 60, or 240');
    }
    updates.defaultSnoozeMinutes = body.defaultSnoozeMinutes;
  }

  return updates;
}
