import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { openDatabase, updateSettings } from '../../src/db.mjs';
import {
  dismissReminder,
  getDeliveryRecord,
  getDueReminders,
  markReminderDone,
  resetReminderOnHabitEdit,
  snoozeReminder,
} from '../../src/reminders.mjs';

function createTempDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hd-rem-'));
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

function insertHabit(db, id, overrides = {}) {
  const now = '2026-12-07T00:00:00.000Z';
  db.prepare(`
    INSERT INTO habits (
      id, title, quote, icon, color, schedule_type, schedule_days,
      weekly_target, target_type, target_count, unit,
      reminder_enabled, reminder_time, snoozed_until, sort_order,
      archived, start_date, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    overrides.title ?? 'Morning Stretch',
    overrides.quote ?? 'Move well',
    'run',
    '#10B981',
    overrides.scheduleType ?? 'daily',
    JSON.stringify(overrides.scheduleDays ?? []),
    3,
    overrides.targetType ?? 'check',
    overrides.targetCount ?? 1,
    overrides.unit ?? '',
    overrides.reminderEnabled ?? 1,
    overrides.reminderTime ?? '09:00',
    overrides.snoozedUntil ?? null,
    0,
    overrides.archived ?? 0,
    '2026-12-01',
    now,
    now
  );
}

test('Node sqlite rows are normalized to plain objects with Object.prototype', () => {
  const ctx = createTempDb();
  try {
    insertHabit(ctx.db, 'h1');
    const row = ctx.db.prepare('SELECT * FROM habits WHERE id = ?').get('h1');
    assert.equal(Object.getPrototypeOf(row), null);
    const normalized = { ...row };
    assert.equal(Object.getPrototypeOf(normalized), Object.prototype);
  } finally {
    ctx.cleanup();
  }
});

test('getDueReminders is strictly read-only and follows full reminder state machine', () => {
  const ctx = createTempDb();
  try {
    insertHabit(ctx.db, 'h1', { reminderTime: '09:00' });
    insertHabit(ctx.db, 'h2', { reminderTime: '14:00' });
    insertHabit(ctx.db, 'h3', { scheduleType: 'weekdays', scheduleDays: [2], reminderTime: '08:00' }); // Tue only

    // 2026-12-07 is Monday (ISO 1). At 08:59 nothing is due.
    assert.equal(
      getDueReminders(ctx.db, { now: '2026-12-07T01:59:00.000Z', localDate: '2026-12-07', localTime: '08:59' }).length,
      0
    );

    // At 09:00 h1 is due, and reminder_deliveries remains empty (read-only!)
    const due1 = getDueReminders(ctx.db, { now: '2026-12-07T02:00:00.000Z', localDate: '2026-12-07', localTime: '09:00' });
    assert.equal(due1.length, 1);
    assert.equal(due1[0].habitId, 'h1');
    assert.equal(getDeliveryRecord(ctx.db, 'h1', '2026-12-07'), null);

    // Snooze 5 minutes -> not due at 09:04, due again at 09:05!
    const snoozeRes = snoozeReminder(ctx.db, 'h1', {
      minutes: 5,
      now: '2026-12-07T02:00:00.000Z',
      localDate: '2026-12-07',
    });
    assert.equal(snoozeRes.snoozedUntil, '2026-12-07T02:05:00.000Z');
    assert.equal(getDeliveryRecord(ctx.db, 'h1', '2026-12-07').action, 'snoozed');

    assert.equal(
      getDueReminders(ctx.db, { now: '2026-12-07T02:04:59.000Z', localDate: '2026-12-07', localTime: '09:04' }).length,
      0
    );
    const dueAfterSnooze = getDueReminders(ctx.db, {
      now: '2026-12-07T02:05:00.000Z',
      localDate: '2026-12-07',
      localTime: '09:05',
    });
    assert.equal(dueAfterSnooze.length, 1);
    assert.equal(dueAfterSnooze[0].habitId, 'h1');

    // Pause reminders for today -> returns empty
    updateSettings(ctx.db, { remindersPausedDate: '2026-12-07' });
    assert.equal(
      getDueReminders(ctx.db, { now: '2026-12-07T02:06:00.000Z', localDate: '2026-12-07', localTime: '09:06' }).length,
      0
    );
    updateSettings(ctx.db, { remindersPausedDate: null });

    // Dismiss -> suppressed for 2026-12-07, but resets if reminder is edited
    dismissReminder(ctx.db, 'h1', { date: '2026-12-07', now: '2026-12-07T02:06:00.000Z' });
    assert.equal(
      getDueReminders(ctx.db, { now: '2026-12-07T02:10:00.000Z', localDate: '2026-12-07', localTime: '09:10' }).length,
      0
    );

    resetReminderOnHabitEdit(ctx.db, 'h1', '2026-12-07');
    assert.equal(
      getDueReminders(ctx.db, { now: '2026-12-07T02:11:00.000Z', localDate: '2026-12-07', localTime: '09:11' }).length,
      1
    );

    // Mark done -> clears snoozed_until and suppresses for today
    markReminderDone(ctx.db, 'h1', '2026-12-07', '2026-12-07T02:12:00.000Z');
    assert.equal(getDeliveryRecord(ctx.db, 'h1', '2026-12-07').action, 'done');
    assert.equal(
      getDueReminders(ctx.db, { now: '2026-12-07T02:15:00.000Z', localDate: '2026-12-07', localTime: '09:15' }).length,
      0
    );
  } finally {
    ctx.cleanup();
  }
});
