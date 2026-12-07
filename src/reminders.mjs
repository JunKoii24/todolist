import {
  getHabitRowById,
  getSettings,
  habitRowToBaseDto,
  listHabitRows,
  normalizeRow,
  normalizeRows,
} from './db.mjs';
import { isHabitScheduledOnDate } from './streaks.mjs';
import {
  AppError,
  SNOOZE_MINUTES,
  isValidDateStr,
  resolveLocalNow,
} from './validators.mjs';

export function getDueReminders(db, queryParams = {}) {
  const { nowMs, localDate, localTime } = resolveLocalNow(queryParams);
  const settings = getSettings(db);

  if (settings.remindersEnabled === false || settings.remindersPausedDate === localDate) {
    return [];
  }

  const habitRows = listHabitRows(db, { includeArchived: false });
  const logsRows = normalizeRows(
    db.prepare('SELECT habit_id, value, completed FROM habit_logs WHERE log_date = ?').all(localDate)
  );
  const logByHabit = new Map(logsRows.map((r) => [r.habit_id, r]));

  const deliveryRows = normalizeRows(
    db.prepare('SELECT habit_id, action FROM reminder_deliveries WHERE delivery_date = ?').all(localDate)
  );
  const deliveryByHabit = new Map(deliveryRows.map((r) => [r.habit_id, r.action]));

  const due = [];
  for (const row of habitRows) {
    const habit = habitRowToBaseDto(row);
    if (!habit.reminderEnabled || !habit.reminderTime) continue;
    if (!isHabitScheduledOnDate(habit, localDate)) continue;

    const todayLog = logByHabit.get(habit.id);
    if (todayLog && Boolean(todayLog.completed)) continue;

    if (habit.reminderTime > localTime) continue;

    const deliveryAction = deliveryByHabit.get(habit.id);
    if (deliveryAction === 'done' || deliveryAction === 'dismissed') continue;

    if (habit.snoozedUntil !== null) {
      const snoozeMs = new Date(habit.snoozedUntil).getTime();
      if (!Number.isNaN(snoozeMs) && snoozeMs > nowMs) continue;
    }

    due.push({
      habitId: habit.id,
      title: habit.title,
      quote: habit.quote,
      color: habit.color,
      icon: habit.icon,
      reminderTime: habit.reminderTime,
      targetType: habit.targetType,
      targetCount: habit.targetCount,
      value: todayLog ? todayLog.value : 0,
      unit: habit.unit,
    });
  }

  return due;
}

function upsertReminderDelivery(db, habitId, deliveryDate, deliveredAtIso, action) {
  db.prepare(`
    INSERT INTO reminder_deliveries (habit_id, delivery_date, delivered_at, action)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(habit_id, delivery_date) DO UPDATE SET
      delivered_at = excluded.delivered_at,
      action = excluded.action
  `).run(habitId, deliveryDate, deliveredAtIso, action);
}

export function snoozeReminder(db, habitId, body = {}) {
  const row = getHabitRowById(db, habitId);
  if (!row) {
    throw new AppError(404, 'HABIT_NOT_FOUND', 'Habit not found');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new AppError(400, 'INVALID_BODY', 'Request body must be a JSON object');
  }
  if (!SNOOZE_MINUTES.includes(body.minutes)) {
    throw new AppError(400, 'INVALID_SNOOZE_MINUTES', 'minutes must be 5, 60, or 240');
  }

  const { nowMs, nowIso, localDate } = resolveLocalNow({
    now: body.now,
    localDate: body.localDate,
  });

  const snoozedUntil = new Date(nowMs + body.minutes * 60000).toISOString();
  db.prepare('UPDATE habits SET snoozed_until = ?, updated_at = ? WHERE id = ?').run(
    snoozedUntil,
    nowIso,
    habitId
  );
  upsertReminderDelivery(db, habitId, localDate, nowIso, 'snoozed');

  return { habitId, snoozedUntil };
}

export function dismissReminder(db, habitId, body = {}) {
  const row = getHabitRowById(db, habitId);
  if (!row) {
    throw new AppError(404, 'HABIT_NOT_FOUND', 'Habit not found');
  }
  if (body && (typeof body !== 'object' || Array.isArray(body))) {
    throw new AppError(400, 'INVALID_BODY', 'Request body must be a JSON object');
  }

  const { nowIso, localDate } = resolveLocalNow({ now: body?.now });
  let targetDate = localDate;
  if (body?.date !== undefined && body.date !== null && body.date !== '') {
    if (!isValidDateStr(body.date)) {
      throw new AppError(400, 'INVALID_DATE', 'date must be YYYY-MM-DD');
    }
    targetDate = body.date;
  }

  db.prepare('UPDATE habits SET snoozed_until = NULL WHERE id = ?').run(habitId);
  upsertReminderDelivery(db, habitId, targetDate, nowIso, 'dismissed');

  return { habitId, dismissed: true };
}

export function markReminderDone(db, habitId, localDate, nowIso) {
  db.prepare('UPDATE habits SET snoozed_until = NULL WHERE id = ?').run(habitId);
  upsertReminderDelivery(db, habitId, localDate, nowIso, 'done');
}

export function resetReminderOnHabitEdit(db, habitId, localDate) {
  db.prepare('UPDATE habits SET snoozed_until = NULL WHERE id = ?').run(habitId);
  db.prepare('DELETE FROM reminder_deliveries WHERE habit_id = ? AND delivery_date = ?').run(
    habitId,
    localDate
  );
}

export function getDeliveryRecord(db, habitId, localDate) {
  const row = db
    .prepare('SELECT * FROM reminder_deliveries WHERE habit_id = ? AND delivery_date = ?')
    .get(habitId, localDate);
  return normalizeRow(row);
}
