import assert from 'node:assert/strict';
import test from 'node:test';

import {
  AppError,
  assertNotFutureDate,
  isValidDateStr,
  MAX_TIMER_SECONDS,
  resolveLocalNow,
  validateCheckinBody,
  validateHabitCreate,
  validateHabitUpdate,
  validateSettingsUpdate,
} from '../../src/validators.mjs';

test('isValidDateStr rejects malformed and impossible calendar dates', () => {
  assert.equal(isValidDateStr('2026-12-07'), true);
  assert.equal(isValidDateStr('2024-02-29'), true);
  assert.equal(isValidDateStr('2025-02-29'), false);
  assert.equal(isValidDateStr('2026-13-01'), false);
  assert.equal(isValidDateStr('2026-12-32'), false);
  assert.equal(isValidDateStr('12-07-2026'), false);
});

test('validateHabitCreate enforces invariants and defaults', () => {
  const created = validateHabitCreate({ title: '  Drink Water  ' }, '2026-12-07');
  assert.equal(created.title, 'Drink Water');
  assert.equal(created.icon, 'check');
  assert.equal(created.color, '#6366F1');
  assert.equal(created.scheduleType, 'daily');
  assert.equal(created.targetType, 'check');
  assert.equal(created.targetCount, 1);
  assert.equal(created.timerSeconds, 0);
  assert.equal(created.startDate, '2026-12-07');

  assert.throws(() => validateHabitCreate({ title: '   ' }), AppError);
  assert.throws(
    () => validateHabitCreate({ title: 'Gym', scheduleType: 'weekdays', scheduleDays: [] }),
    AppError
  );
  assert.throws(
    () => validateHabitCreate({ title: 'Water', targetType: 'check', targetCount: 5 }),
    AppError
  );
  assert.throws(
    () => validateHabitCreate({ title: 'Run', reminderEnabled: true }),
    AppError
  );
  assert.throws(
    () => validateHabitCreate({ title: 'Bad Color', color: 'red' }),
    AppError
  );

  const weekdays = validateHabitCreate({
    title: 'Yoga',
    scheduleType: 'weekdays',
    scheduleDays: [5, 1, 3, 1],
    targetType: 'counter',
    targetCount: 20,
    unit: 'min',
    reminderEnabled: true,
    reminderTime: '07:30',
  }, '2026-12-07');
  assert.deepEqual(weekdays.scheduleDays, [1, 3, 5]);
  assert.equal(weekdays.targetCount, 20);
  assert.equal(weekdays.reminderTime, '07:30');
});

test('validateHabitUpdate handles check/counter switching cleanly', () => {
  const existing = {
    title: 'Water',
    quote: '',
    icon: 'water',
    color: '#0EA5E9',
    scheduleType: 'daily',
    scheduleDays: [],
    weeklyTarget: 3,
    targetType: 'counter',
    targetCount: 8,
    unit: 'glasses',
    reminderEnabled: false,
    reminderTime: null,
    startDate: '2026-12-01',
    sortOrder: 0,
  };

  const switchedToCheck = validateHabitUpdate({ targetType: 'check' }, existing);
  assert.equal(switchedToCheck.targetType, 'check');
  assert.equal(switchedToCheck.targetCount, 1);
  assert.equal(switchedToCheck.timerSeconds, 0);
});

test('validateHabitCreate and validateHabitUpdate validate and preserve timerSeconds', () => {
  assert.equal(MAX_TIMER_SECONDS, 86400);

  assert.equal(validateHabitCreate({ title: 'Null timer', timerSeconds: null }).timerSeconds, 0);
  assert.equal(validateHabitCreate({ title: 'Zero timer', timerSeconds: 0 }).timerSeconds, 0);
  assert.equal(validateHabitCreate({ title: 'Short timer', timerSeconds: 3 }).timerSeconds, 3);
  assert.equal(validateHabitCreate({ title: 'Max timer', timerSeconds: 86400 }).timerSeconds, 86400);

  for (const bad of [-1, 1.5, 86401, '5', NaN, true, {}]) {
    assert.throws(
      () => validateHabitCreate({ title: 'Invalid timer', timerSeconds: bad }),
      (err) => err instanceof AppError && err.status === 400 && err.code === 'INVALID_TIMER_SECONDS'
    );
  }

  const existingTimed = {
    title: 'Focus',
    quote: '',
    icon: 'clock',
    color: '#6366F1',
    scheduleType: 'daily',
    scheduleDays: [],
    weeklyTarget: 3,
    targetType: 'check',
    targetCount: 1,
    unit: '',
    timerSeconds: 300,
    reminderEnabled: false,
    reminderTime: null,
    startDate: '2026-12-01',
    sortOrder: 0,
  };

  const preserved = validateHabitUpdate({ title: 'Deep Focus' }, existingTimed);
  assert.equal(preserved.title, 'Deep Focus');
  assert.equal(preserved.timerSeconds, 300);

  const updated = validateHabitUpdate({ timerSeconds: 900 }, existingTimed);
  assert.equal(updated.timerSeconds, 900);

  assert.throws(
    () => validateHabitUpdate({ timerSeconds: -10 }, existingTimed),
    (err) => err instanceof AppError && err.status === 400 && err.code === 'INVALID_TIMER_SECONDS'
  );
});

test('assertNotFutureDate throws FUTURE_DATE_NOT_ALLOWED for future dates', () => {
  assert.doesNotThrow(() => assertNotFutureDate('2026-12-07', '2026-12-07'));
  assert.doesNotThrow(() => assertNotFutureDate('2026-12-06', '2026-12-07'));
  assert.throws(
    () => assertNotFutureDate('2026-12-08', '2026-12-07'),
    (err) => err instanceof AppError && err.status === 400 && err.code === 'FUTURE_DATE_NOT_ALLOWED'
  );
});

test('validateCheckinBody preserves undefined note', () => {
  const parsed = validateCheckinBody({ date: '2026-12-07', action: 'toggle' });
  assert.equal(parsed.note, undefined);

  const withNote = validateCheckinBody({ date: '2026-12-07', action: 'set', value: 4, note: 'halfway' });
  assert.equal(withNote.value, 4);
  assert.equal(withNote.note, 'halfway');

  assert.throws(() => validateCheckinBody({ date: '2026-12-07', action: 'set' }), AppError);
});

test('validateSettingsUpdate and resolveLocalNow validate strict options', () => {
  const s = validateSettingsUpdate({ theme: 'dark', language: 'vi', weekStart: 7, defaultSnoozeMinutes: 60 });
  assert.deepEqual(s, { theme: 'dark', language: 'vi', weekStart: 7, defaultSnoozeMinutes: 60 });

  assert.throws(() => validateSettingsUpdate({ weekStart: 2 }), AppError);
  assert.throws(() => validateSettingsUpdate({ defaultSnoozeMinutes: 15 }), AppError);

  const local = resolveLocalNow({ now: '2026-12-07T08:00:00.000Z', localDate: '2026-12-07', localTime: '09:30' });
  assert.equal(local.localDate, '2026-12-07');
  assert.equal(local.localTime, '09:30');
});
