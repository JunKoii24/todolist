import crypto from 'node:crypto';
import {
  DEFAULT_SETTINGS,
  getAllLogs,
  getSettings,
  habitRowToBaseDto,
  listHabitRows,
  updateSettings,
} from './db.mjs';
import {
  AppError,
  getLocalDateStr,
  isValidDateStr,
  validateHabitCreate,
  validateSettingsUpdate,
} from './validators.mjs';

export function exportJson(db) {
  const settings = getSettings(db);
  const habits = listHabitRows(db, { includeArchived: true }).map(habitRowToBaseDto);
  const logs = getAllLogs(db).map((row) => ({
    id: row.id,
    habitId: row.habit_id,
    date: row.log_date,
    value: row.value,
    completed: Boolean(row.completed),
    note: row.note,
    updatedAt: row.updated_at,
  }));

  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    settings,
    habits,
    logs,
  };
}

function validateImportedHabit(rawHabit, fallbackDate) {
  if (!rawHabit || typeof rawHabit !== 'object' || Array.isArray(rawHabit)) {
    throw new AppError(400, 'INVALID_IMPORT_PAYLOAD', 'Each imported habit must be an object');
  }
  if (typeof rawHabit.id !== 'string' || rawHabit.id.trim() === '') {
    throw new AppError(400, 'INVALID_IMPORT_PAYLOAD', 'Each imported habit must have a non-empty string id');
  }

  const validated = validateHabitCreate(
    {
      title: rawHabit.title,
      quote: rawHabit.quote,
      icon: rawHabit.icon,
      color: rawHabit.color,
      scheduleType: rawHabit.scheduleType,
      scheduleDays: rawHabit.scheduleDays,
      weeklyTarget: rawHabit.weeklyTarget,
      targetType: rawHabit.targetType,
      targetCount: rawHabit.targetCount,
      unit: rawHabit.unit,
      timerSeconds: rawHabit.timerSeconds,
      reminderEnabled: rawHabit.reminderEnabled,
      reminderTime: rawHabit.reminderTime,
      startDate: rawHabit.startDate,
      sortOrder: rawHabit.sortOrder,
    },
    fallbackDate
  );

  let snoozedUntil = null;
  if (rawHabit.snoozedUntil !== undefined && rawHabit.snoozedUntil !== null) {
    if (typeof rawHabit.snoozedUntil !== 'string' || Number.isNaN(new Date(rawHabit.snoozedUntil).getTime())) {
      throw new AppError(400, 'INVALID_IMPORT_PAYLOAD', 'Invalid snoozedUntil in imported habit');
    }
    snoozedUntil = rawHabit.snoozedUntil;
  }

  const archived = rawHabit.archived === undefined ? false : Boolean(rawHabit.archived);
  const nowIso = new Date().toISOString();
  const createdAt = typeof rawHabit.createdAt === 'string' && !Number.isNaN(new Date(rawHabit.createdAt).getTime())
    ? rawHabit.createdAt
    : nowIso;
  const updatedAt = typeof rawHabit.updatedAt === 'string' && !Number.isNaN(new Date(rawHabit.updatedAt).getTime())
    ? rawHabit.updatedAt
    : nowIso;

  return {
    id: rawHabit.id.trim(),
    ...validated,
    snoozedUntil,
    archived,
    createdAt,
    updatedAt,
  };
}

function validateImportedLog(rawLog) {
  if (!rawLog || typeof rawLog !== 'object' || Array.isArray(rawLog)) {
    throw new AppError(400, 'INVALID_IMPORT_PAYLOAD', 'Each imported log must be an object');
  }
  if (typeof rawLog.habitId !== 'string' || rawLog.habitId.trim() === '') {
    throw new AppError(400, 'INVALID_IMPORT_PAYLOAD', 'Each imported log must have habitId');
  }
  const dateStr = rawLog.date ?? rawLog.logDate;
  if (!isValidDateStr(dateStr)) {
    throw new AppError(400, 'INVALID_IMPORT_PAYLOAD', 'Each imported log must have a valid YYYY-MM-DD date');
  }
  const value = rawLog.value === undefined ? 0 : rawLog.value;
  if (!Number.isInteger(value) || value < 0 || value > 999999) {
    throw new AppError(400, 'INVALID_IMPORT_PAYLOAD', 'Imported log value must be a non-negative integer');
  }
  if (rawLog.completed !== undefined && typeof rawLog.completed !== 'boolean') {
    throw new AppError(400, 'INVALID_IMPORT_PAYLOAD', 'Imported log completed must be a boolean');
  }
  const note = rawLog.note === undefined || rawLog.note === null ? '' : String(rawLog.note);
  if (note.length > 1000) {
    throw new AppError(400, 'INVALID_IMPORT_PAYLOAD', 'Imported log note exceeds 1000 characters');
  }

  const id = typeof rawLog.id === 'string' && rawLog.id.trim() !== ''
    ? rawLog.id.trim()
    : crypto.randomUUID();

  const updatedAt = typeof rawLog.updatedAt === 'string' && !Number.isNaN(new Date(rawLog.updatedAt).getTime())
    ? rawLog.updatedAt
    : new Date().toISOString();

  return {
    id,
    habitId: rawLog.habitId.trim(),
    date: dateStr,
    value,
    completed: rawLog.completed,
    note,
    updatedAt,
  };
}

export function importJson(db, body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new AppError(400, 'INVALID_BODY', 'Request body must be a JSON object');
  }

  const mode = body.mode;
  if (mode !== 'merge' && mode !== 'replace') {
    throw new AppError(400, 'INVALID_IMPORT_MODE', 'mode must be merge or replace');
  }

  const data = body.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new AppError(400, 'INVALID_IMPORT_PAYLOAD', 'data must be an object');
  }
  if (data.schemaVersion !== undefined && data.schemaVersion !== 1) {
    throw new AppError(400, 'INVALID_IMPORT_PAYLOAD', 'Unsupported schemaVersion');
  }
  if (!Array.isArray(data.habits) || !Array.isArray(data.logs)) {
    throw new AppError(400, 'INVALID_IMPORT_PAYLOAD', 'data.habits and data.logs must be arrays');
  }

  const todayLocal = getLocalDateStr();
  const habitsById = new Map();
  const parsedHabits = [];
  for (const rawH of data.habits) {
    const h = validateImportedHabit(rawH, todayLocal);
    if (habitsById.has(h.id)) {
      throw new AppError(400, 'INVALID_IMPORT_PAYLOAD', `Duplicate habit id in import: ${h.id}`);
    }
    habitsById.set(h.id, h);
    parsedHabits.push(h);
  }

  const parsedLogs = data.logs.map(validateImportedLog);

  let validSettings = null;
  if (mode === 'replace' && data.settings !== undefined) {
    if (!data.settings || typeof data.settings !== 'object' || Array.isArray(data.settings)) {
      throw new AppError(400, 'INVALID_IMPORT_PAYLOAD', 'data.settings must be an object');
    }
    const filtered = {};
    for (const key of Object.keys(DEFAULT_SETTINGS)) {
      if (Object.prototype.hasOwnProperty.call(data.settings, key)) {
        filtered[key] = data.settings[key];
      }
    }
    validSettings = validateSettingsUpdate(filtered);
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    if (mode === 'replace') {
      db.exec('DELETE FROM reminder_deliveries; DELETE FROM habit_logs; DELETE FROM habits;');
    }

    const upsertHabit = db.prepare(`
      INSERT INTO habits (
        id, title, quote, icon, color, schedule_type, schedule_days,
        weekly_target, target_type, target_count, unit, timer_seconds,
        reminder_enabled, reminder_time, snoozed_until, sort_order,
        archived, start_date, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        title = excluded.title,
        quote = excluded.quote,
        icon = excluded.icon,
        color = excluded.color,
        schedule_type = excluded.schedule_type,
        schedule_days = excluded.schedule_days,
        weekly_target = excluded.weekly_target,
        target_type = excluded.target_type,
        target_count = excluded.target_count,
        unit = excluded.unit,
        timer_seconds = excluded.timer_seconds,
        reminder_enabled = excluded.reminder_enabled,
        reminder_time = excluded.reminder_time,
        snoozed_until = excluded.snoozed_until,
        sort_order = excluded.sort_order,
        archived = excluded.archived,
        start_date = excluded.start_date,
        updated_at = excluded.updated_at
    `);

    for (const h of parsedHabits) {
      upsertHabit.run(
        h.id,
        h.title,
        h.quote,
        h.icon,
        h.color,
        h.scheduleType,
        JSON.stringify(h.scheduleDays),
        h.weeklyTarget,
        h.targetType,
        h.targetCount,
        h.unit,
        h.timerSeconds,
        h.reminderEnabled ? 1 : 0,
        h.reminderTime,
        h.snoozedUntil,
        h.sortOrder,
        h.archived ? 1 : 0,
        h.startDate,
        h.createdAt,
        h.updatedAt
      );
    }

    const findHabit = db.prepare('SELECT target_count FROM habits WHERE id = ?');
    const upsertLog = db.prepare(`
      INSERT INTO habit_logs (id, habit_id, log_date, value, completed, note, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(habit_id, log_date) DO UPDATE SET
        value = excluded.value,
        completed = excluded.completed,
        note = excluded.note,
        updated_at = excluded.updated_at
    `);

    for (const log of parsedLogs) {
      const targetRow = findHabit.get(log.habitId);
      if (!targetRow) {
        throw new AppError(400, 'INVALID_IMPORT_PAYLOAD', `Log references unknown habitId: ${log.habitId}`);
      }
      const completed = log.completed !== undefined
        ? log.completed
        : log.value >= targetRow.target_count;
      upsertLog.run(
        log.id,
        log.habitId,
        log.date,
        log.value,
        completed ? 1 : 0,
        log.note,
        log.updatedAt
      );
    }

    if (mode === 'replace' && validSettings) {
      updateSettings(db, validSettings);
    }

    db.exec('COMMIT');
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore rollback error
    }
    throw err;
  }

  return {
    importedHabits: parsedHabits.length,
    importedLogs: parsedLogs.length,
  };
}

function csvCell(value) {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportCsv(db) {
  const rows = db.prepare(`
    SELECT
      h.id AS habit_id,
      h.title AS habit_title,
      l.log_date AS log_date,
      l.value AS value,
      h.target_count AS target_count,
      l.completed AS completed,
      h.unit AS unit,
      l.note AS note
    FROM habit_logs l
    INNER JOIN habits h ON h.id = l.habit_id
    ORDER BY l.log_date ASC, h.sort_order ASC, h.created_at ASC
  `).all();

  const lines = ['habit_id,habit_title,log_date,value,target_count,completed,unit,note'];
  for (const raw of rows) {
    const r = { ...raw };
    lines.push(
      [
        csvCell(r.habit_id),
        csvCell(r.habit_title),
        csvCell(r.log_date),
        csvCell(r.value),
        csvCell(r.target_count),
        csvCell(Boolean(r.completed)),
        csvCell(r.unit),
        csvCell(r.note),
      ].join(',')
    );
  }

  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}
