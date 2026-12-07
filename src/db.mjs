import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const DEFAULT_SETTINGS = {
  theme: 'light',
  language: 'en',
  weekStart: 1,
  compactMode: false,
  remindersEnabled: true,
  remindersPausedDate: null,
  minimizeToTray: true,
  defaultSnoozeMinutes: 5,
};

export function resolveDataDir(cliDataDir) {
  if (typeof cliDataDir === 'string' && cliDataDir.trim() !== '') {
    return path.resolve(cliDataDir.trim());
  }
  if (typeof process.env.HABIT_DAILY_DATA_DIR === 'string' && process.env.HABIT_DAILY_DATA_DIR.trim() !== '') {
    return path.resolve(process.env.HABIT_DAILY_DATA_DIR.trim());
  }
  if (process.platform === 'win32' && process.env.APPDATA) {
    return path.join(process.env.APPDATA, 'HabitDaily');
  }
  return path.join(os.homedir(), '.habitdaily');
}

export function normalizeRow(row) {
  if (!row) return null;
  return { ...row };
}

export function normalizeRows(rows) {
  return rows.map((row) => ({ ...row }));
}

export function habitRowToBaseDto(row) {
  const r = normalizeRow(row);
  if (!r) return null;
  let scheduleDays = [];
  try {
    const parsed = JSON.parse(r.schedule_days || '[]');
    if (Array.isArray(parsed)) scheduleDays = parsed;
  } catch {
    scheduleDays = [];
  }
  return {
    id: r.id,
    title: r.title,
    quote: r.quote,
    icon: r.icon,
    color: r.color,
    scheduleType: r.schedule_type,
    scheduleDays,
    weeklyTarget: r.weekly_target,
    targetType: r.target_type,
    targetCount: r.target_count,
    unit: r.unit,
    timerSeconds: Number(r.timer_seconds ?? 0),
    reminderEnabled: Boolean(r.reminder_enabled),
    reminderTime: r.reminder_time ?? null,
    snoozedUntil: r.snoozed_until ?? null,
    sortOrder: r.sort_order,
    archived: Boolean(r.archived),
    startDate: r.start_date,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export function logRowToDto(row) {
  const r = normalizeRow(row);
  if (!r) return null;
  return {
    date: r.log_date,
    value: r.value,
    completed: Boolean(r.completed),
    note: r.note,
    updatedAt: r.updated_at,
  };
}

export function openDatabase(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  const dbPath = path.join(dataDir, 'habitdaily.db');
  const db = new DatabaseSync(dbPath);

  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS habits (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      quote TEXT NOT NULL DEFAULT '',
      icon TEXT NOT NULL DEFAULT 'check',
      color TEXT NOT NULL DEFAULT '#6366F1',
      schedule_type TEXT NOT NULL CHECK(schedule_type IN ('daily', 'weekdays', 'weekly_count')),
      schedule_days TEXT NOT NULL DEFAULT '[]',
      weekly_target INTEGER NOT NULL DEFAULT 3 CHECK(weekly_target BETWEEN 1 AND 7),
      target_type TEXT NOT NULL CHECK(target_type IN ('check', 'counter')),
      target_count INTEGER NOT NULL DEFAULT 1 CHECK(target_count >= 1 AND target_count <= 9999),
      unit TEXT NOT NULL DEFAULT '',
      timer_seconds INTEGER NOT NULL DEFAULT 0 CHECK(timer_seconds >= 0 AND timer_seconds <= 86400),
      reminder_enabled INTEGER NOT NULL DEFAULT 0 CHECK(reminder_enabled IN (0, 1)),
      reminder_time TEXT,
      snoozed_until TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0, 1)),
      start_date TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS habit_logs (
      id TEXT PRIMARY KEY,
      habit_id TEXT NOT NULL REFERENCES habits(id) ON DELETE CASCADE,
      log_date TEXT NOT NULL,
      value INTEGER NOT NULL DEFAULT 0 CHECK(value >= 0),
      completed INTEGER NOT NULL DEFAULT 0 CHECK(completed IN (0, 1)),
      note TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL,
      UNIQUE(habit_id, log_date)
    );

    CREATE INDEX IF NOT EXISTS idx_habit_logs_date ON habit_logs(log_date);

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS reminder_deliveries (
      habit_id TEXT NOT NULL REFERENCES habits(id) ON DELETE CASCADE,
      delivery_date TEXT NOT NULL,
      delivered_at TEXT NOT NULL,
      action TEXT NOT NULL CHECK(action IN ('done', 'snoozed', 'dismissed')),
      PRIMARY KEY (habit_id, delivery_date)
    );
  `);

  const habitCols = normalizeRows(db.prepare('PRAGMA table_info(habits)').all());
  if (!habitCols.some((col) => col.name === 'timer_seconds')) {
    db.exec(
      'ALTER TABLE habits ADD COLUMN timer_seconds INTEGER NOT NULL DEFAULT 0 CHECK(timer_seconds >= 0 AND timer_seconds <= 86400);'
    );
  }

  const insertSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    insertSetting.run(key, JSON.stringify(value));
  }

  return { db, dbPath };
}

export function getSettings(db) {
  const rows = normalizeRows(db.prepare('SELECT key, value FROM settings').all());
  const settings = { ...DEFAULT_SETTINGS };
  for (const row of rows) {
    if (Object.prototype.hasOwnProperty.call(DEFAULT_SETTINGS, row.key)) {
      try {
        settings[row.key] = JSON.parse(row.value);
      } catch {
        settings[row.key] = DEFAULT_SETTINGS[row.key];
      }
    }
  }
  return settings;
}

export function updateSettings(db, updates) {
  const upsert = db.prepare(`
    INSERT INTO settings (key, value)
    VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `);
  for (const [key, val] of Object.entries(updates)) {
    upsert.run(key, JSON.stringify(val));
  }
  return getSettings(db);
}

export function getHabitRowById(db, id) {
  const row = db.prepare('SELECT * FROM habits WHERE id = ?').get(id);
  return normalizeRow(row);
}

export function listHabitRows(db, { includeArchived = true } = {}) {
  const sql = includeArchived
    ? 'SELECT * FROM habits ORDER BY sort_order ASC, created_at ASC'
    : 'SELECT * FROM habits WHERE archived = 0 ORDER BY sort_order ASC, created_at ASC';
  return normalizeRows(db.prepare(sql).all());
}

export function getLogsForHabit(db, habitId) {
  return normalizeRows(
    db.prepare('SELECT * FROM habit_logs WHERE habit_id = ? ORDER BY log_date ASC').all(habitId)
  );
}

export function getAllLogs(db) {
  return normalizeRows(
    db.prepare('SELECT * FROM habit_logs ORDER BY log_date ASC, habit_id ASC').all()
  );
}

export function buildLogsMap(logRows) {
  const map = new Map();
  for (const row of logRows) {
    const r = normalizeRow(row);
    map.set(r.log_date, {
      id: r.id,
      date: r.log_date,
      value: r.value,
      completed: Boolean(r.completed),
      note: r.note,
      updatedAt: r.updated_at,
    });
  }
  return map;
}
