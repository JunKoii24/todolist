import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { DatabaseSync } from 'node:sqlite';
import { exportCsv, exportJson, importJson } from '../../src/backup.mjs';
import { getSettings, habitRowToBaseDto, listHabitRows, normalizeRows, openDatabase, updateSettings } from '../../src/db.mjs';
import { AppError } from '../../src/validators.mjs';

function createTempDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hd-bak-'));
  const { db } = openDatabase(dir);
  return {
    dir,
    db,
    cleanup() {
      try { db.close(); } catch {}
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

test('exportJson, importJson (merge & replace), rollback on invalid payload, and exportCsv BOM/escaping', () => {
  const ctx = createTempDb();
  try {
    const now = '2026-12-07T00:00:00.000Z';
    ctx.db.prepare(`
      INSERT INTO habits (
        id, title, quote, icon, color, schedule_type, schedule_days,
        weekly_target, target_type, target_count, unit, timer_seconds,
        reminder_enabled, reminder_time, snoozed_until, sort_order,
        archived, start_date, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'h1', 'Read, "Focus"', 'Stay sharp', 'book', '#6366F1',
      'daily', '[]', 3, 'counter', 20, 'pages', 1500,
      0, null, null, 0, 0, '2026-12-01', now, now
    );

    ctx.db.prepare(`
      INSERT INTO habit_logs (id, habit_id, log_date, value, completed, note, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run('l1', 'h1', '2026-12-07', 20, 1, 'Đọc xong "Chương 1",\nrất hay', now);

    updateSettings(ctx.db, { theme: 'dark', language: 'vi' });

    const exported = exportJson(ctx.db);
    assert.equal(exported.schemaVersion, 1);
    assert.equal(exported.habits.length, 1);
    assert.equal(exported.habits[0].timerSeconds, 1500);
    assert.equal(exported.logs.length, 1);
    assert.equal(exported.settings.theme, 'dark');

    // CSV check: UTF-8 BOM + proper escaping
    const csv = exportCsv(ctx.db);
    assert.equal(csv.startsWith('\uFEFFhabit_id,habit_title,log_date,value,target_count,completed,unit,note'), true);
    assert.equal(csv.includes('"Read, ""Focus"""'), true);
    assert.equal(csv.includes('"Đọc xong ""Chương 1"",\nrất hay"'), true);

    // Invalid import payload rolls back without modifying existing DB
    assert.throws(
      () => importJson(ctx.db, {
        mode: 'replace',
        data: {
          schemaVersion: 1,
          habits: [
            {
              id: 'h2',
              title: 'Valid habit',
              scheduleType: 'daily',
              targetType: 'check',
              targetCount: 1,
              startDate: '2026-12-07',
            },
          ],
          logs: [
            { habitId: 'missing-habit', date: '2026-12-07', value: 1 },
          ],
        },
      }),
      (err) => err instanceof AppError && err.status === 400
    );
    assert.equal(listHabitRows(ctx.db).length, 1);
    assert.equal(listHabitRows(ctx.db)[0].id, 'h1');

    // Merge keeps current settings and existing h1, adds h2
    const mergeRes = importJson(ctx.db, {
      mode: 'merge',
      data: {
        schemaVersion: 1,
        settings: { theme: 'light', language: 'en' },
        habits: [
          {
            id: 'h2',
            title: 'Meditate',
            scheduleType: 'daily',
            targetType: 'check',
            targetCount: 1,
            startDate: '2026-12-07',
          },
        ],
        logs: [],
      },
    });
    assert.deepEqual(mergeRes, { importedHabits: 1, importedLogs: 0 });
    assert.equal(listHabitRows(ctx.db).length, 2);
    assert.equal(getSettings(ctx.db).theme, 'dark');

    // Replace wipes existing habits and applies imported settings
    const replaceRes = importJson(ctx.db, {
      mode: 'replace',
      data: exported,
    });
    assert.deepEqual(replaceRes, { importedHabits: 1, importedLogs: 1 });
    assert.equal(listHabitRows(ctx.db).length, 1);
    assert.equal(listHabitRows(ctx.db)[0].id, 'h1');
    assert.equal(listHabitRows(ctx.db)[0].timer_seconds, 1500);
  } finally {
    ctx.cleanup();
  }
});

test('v1->v2 additive SQLite migration preserves existing rows and legacy v1 backup import defaults timerSeconds to 0', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hd-v1-mig-'));
  const dbPath = path.join(dir, 'habitdaily.db');

  // Create a legacy v1 database WITHOUT timer_seconds column
  const legacyDb = new DatabaseSync(dbPath);
  legacyDb.exec(`
    CREATE TABLE habits (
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
      reminder_enabled INTEGER NOT NULL DEFAULT 0 CHECK(reminder_enabled IN (0, 1)),
      reminder_time TEXT,
      snoozed_until TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0, 1)),
      start_date TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
  const now = '2026-12-07T00:00:00.000Z';
  legacyDb.prepare(`
    INSERT INTO habits (
      id, title, quote, icon, color, schedule_type, schedule_days,
      weekly_target, target_type, target_count, unit,
      reminder_enabled, reminder_time, snoozed_until, sort_order,
      archived, start_date, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'legacy-1', 'Legacy Habit', '', 'check', '#6366F1',
    'daily', '[]', 3, 'check', 1, '',
    0, null, null, 0, 0, '2026-12-01', now, now
  );
  legacyDb.close();

  const { db } = openDatabase(dir);
  try {
    const cols = normalizeRows(db.prepare('PRAGMA table_info(habits)').all());
    assert.equal(cols.some((c) => c.name === 'timer_seconds'), true);

    const rows = listHabitRows(db);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].id, 'legacy-1');
    assert.equal(rows[0].timer_seconds, 0);
    assert.equal(habitRowToBaseDto(rows[0]).timerSeconds, 0);
    assert.equal(getSettings(db).theme, 'light');

    // Import a legacy v1 JSON payload without timerSeconds + a v2 habit with timerSeconds
    const importRes = importJson(db, {
      mode: 'merge',
      data: {
        schemaVersion: 1,
        habits: [
          {
            id: 'v1-json-habit',
            title: 'V1 Backup Habit',
            scheduleType: 'daily',
            targetType: 'check',
            targetCount: 1,
            startDate: '2026-12-07',
          },
          {
            id: 'v2-json-habit',
            title: 'V2 Timed Habit',
            scheduleType: 'daily',
            targetType: 'check',
            targetCount: 1,
            timerSeconds: 180,
            startDate: '2026-12-07',
          },
        ],
        logs: [],
      },
    });
    assert.deepEqual(importRes, { importedHabits: 2, importedLogs: 0 });

    const allDtos = listHabitRows(db).map(habitRowToBaseDto);
    assert.equal(allDtos.find((h) => h.id === 'v1-json-habit').timerSeconds, 0);
    assert.equal(allDtos.find((h) => h.id === 'v2-json-habit').timerSeconds, 180);

    // Invalid timerSeconds in import payload must be rejected
    assert.throws(
      () => importJson(db, {
        mode: 'merge',
        data: {
          schemaVersion: 1,
          habits: [
            {
              id: 'bad-timer',
              title: 'Bad Timer',
              scheduleType: 'daily',
              targetType: 'check',
              targetCount: 1,
              timerSeconds: 99999,
              startDate: '2026-12-07',
            },
          ],
          logs: [],
        },
      }),
      (err) => err instanceof AppError && err.status === 400 && err.code === 'INVALID_TIMER_SECONDS'
    );
  } finally {
    try { db.close(); } catch {}
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
