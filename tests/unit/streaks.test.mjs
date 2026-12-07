import assert from 'node:assert/strict';
import test from 'node:test';

import {
  calculateStreaks,
  computeDailySummary,
  computeHabitDetail,
  computeInsights,
  computeWeeklyProgress,
  enrichHabitForDate,
  getWeekStartDate,
  isHabitScheduledOnDate,
} from '../../src/streaks.mjs';

function makeHabit(overrides = {}) {
  return {
    id: 'h1',
    title: 'Test Habit',
    quote: '',
    icon: 'check',
    color: '#6366F1',
    scheduleType: 'daily',
    scheduleDays: [],
    weeklyTarget: 3,
    targetType: 'check',
    targetCount: 1,
    unit: '',
    reminderEnabled: false,
    reminderTime: null,
    snoozedUntil: null,
    sortOrder: 0,
    archived: false,
    startDate: '2026-11-20',
    createdAt: '2026-11-20T00:00:00.000Z',
    updatedAt: '2026-11-20T00:00:00.000Z',
    ...overrides,
  };
}

function makeLogsMap(entries) {
  const map = new Map();
  for (const [date, completed, value = completed ? 1 : 0, note = ''] of entries) {
    map.set(date, {
      date,
      value,
      completed,
      note,
      updatedAt: `${date}T10:00:00.000Z`,
    });
  }
  return map;
}

test('daily habit streaks: open today does not break streak, missed yesterday does', () => {
  const habit = makeHabit({ startDate: '2026-12-01' });
  const logs = makeLogsMap([
    ['2026-12-01', true],
    ['2026-12-02', true],
    ['2026-12-04', true],
    ['2026-12-05', true],
    ['2026-12-06', true],
  ]);

  // Reference 2026-12-07 (not yet completed today) -> current = 3, best = 3
  const s1 = calculateStreaks(habit, logs, '2026-12-07', 1);
  assert.deepEqual(s1, { current: 3, best: 3, unit: 'days' });

  // Complete today 2026-12-07 -> current = 4, best = 4
  logs.set('2026-12-07', { date: '2026-12-07', value: 1, completed: true, note: '', updatedAt: '2026-12-07T10:00:00Z' });
  const s2 = calculateStreaks(habit, logs, '2026-12-07', 1);
  assert.deepEqual(s2, { current: 4, best: 4, unit: 'days' });

  // Skip 2026-12-08, check on 2026-12-09 -> current = 0, best = 4
  const s3 = calculateStreaks(habit, logs, '2026-12-09', 1);
  assert.deepEqual(s3, { current: 0, best: 4, unit: 'days' });
});

test('weekdays habit preserves streak across unscheduled rest days', () => {
  // Mon(1), Wed(3), Fri(5)
  const habit = makeHabit({
    scheduleType: 'weekdays',
    scheduleDays: [1, 3, 5],
    startDate: '2026-11-30', // Monday
  });

  // 2026-11-30 Mon, 12-02 Wed, 12-04 Fri, 12-07 Mon
  const logs = makeLogsMap([
    ['2026-11-30', true],
    ['2026-12-02', true],
    ['2026-12-04', true],
    ['2026-12-07', true],
  ]);

  // Checked on Tuesday 2026-12-08 (rest day) -> streak is 4
  const s = calculateStreaks(habit, logs, '2026-12-08', 1);
  assert.deepEqual(s, { current: 4, best: 4, unit: 'days' });

  assert.equal(isHabitScheduledOnDate(habit, '2026-12-07'), true);  // Mon
  assert.equal(isHabitScheduledOnDate(habit, '2026-12-08'), false); // Tue
  assert.equal(isHabitScheduledOnDate(habit, '2026-12-06'), false); // Sun

  // Missing Monday 2026-12-07 breaks streak
  logs.delete('2026-12-07');
  const broken = calculateStreaks(habit, logs, '2026-12-08', 1);
  assert.deepEqual(broken, { current: 0, best: 3, unit: 'days' });
});

test('weekly_count streaks differ properly between weekStart=1 (Mon) and weekStart=7 (Sun)', () => {
  const habit = makeHabit({
    scheduleType: 'weekly_count',
    weeklyTarget: 2,
    startDate: '2026-11-23',
  });

  // Week starting Mon Nov 23: Nov 24 (Tue), Nov 26 (Thu) -> 2
  // Week starting Mon Nov 30: Dec 1 (Tue), Dec 6 (Sun) -> 2 under Mon start,
  // BUT under Sun start (weekStart=7):
  //   Sun Nov 22..Sat Nov 28: Nov 24, Nov 26 -> 2
  //   Sun Nov 29..Sat Dec 05: Dec 1 ONLY -> 1 (MISSED!)
  //   Sun Dec 06..Sat Dec 12: Dec 6 (Sun), Dec 7 (Mon) -> 2
  const logs = makeLogsMap([
    ['2026-11-24', true],
    ['2026-11-26', true],
    ['2026-12-01', true],
    ['2026-12-06', true],
    ['2026-12-07', true],
  ]);

  assert.equal(getWeekStartDate('2026-12-06', 1), '2026-11-30');
  assert.equal(getWeekStartDate('2026-12-06', 7), '2026-12-06');

  // Under Monday weekStart (1): Nov 23 (2), Nov 30 (2), Dec 7 (1 - in progress) -> current = 2, best = 2
  const monStreaks = calculateStreaks(habit, logs, '2026-12-07', 1);
  assert.deepEqual(monStreaks, { current: 2, best: 2, unit: 'weeks' });
  assert.deepEqual(computeWeeklyProgress(habit, logs, '2026-12-07', 1), {
    done: 1,
    target: 2,
    weekStart: '2026-12-07',
  });

  // Under Sunday weekStart (7): Nov 22 (2), Nov 29 (1 miss!), Dec 6 (2 achieved!) -> current = 1, best = 1
  const sunStreaks = calculateStreaks(habit, logs, '2026-12-07', 7);
  assert.deepEqual(sunStreaks, { current: 1, best: 1, unit: 'weeks' });
  assert.deepEqual(computeWeeklyProgress(habit, logs, '2026-12-07', 7), {
    done: 2,
    target: 2,
    weekStart: '2026-12-06',
  });
});

test('weekly_count satisfied quota does not penalize Today completionRate', () => {
  const weeklyHabit = makeHabit({
    id: 'w1',
    scheduleType: 'weekly_count',
    weeklyTarget: 2,
    startDate: '2026-12-07',
  });
  const dailyHabit = makeHabit({
    id: 'd1',
    scheduleType: 'daily',
    startDate: '2026-12-07',
  });

  const weeklyLogs = makeLogsMap([
    ['2026-12-07', true],
    ['2026-12-08', true],
  ]);
  const dailyLogs = makeLogsMap([
    ['2026-12-09', true],
  ]);

  // On 2026-12-09 (Wednesday), weeklyHabit already has 2/2 and is not completed on 12-09 -> not due!
  const enriched = [
    enrichHabitForDate(weeklyHabit, weeklyLogs, '2026-12-09', 1),
    enrichHabitForDate(dailyHabit, dailyLogs, '2026-12-09', 1),
  ];
  const summary = computeDailySummary(enriched, '2026-12-09');
  assert.deepEqual(summary, {
    dueCount: 1,
    completedDueCount: 1,
    totalCompletedCount: 1,
    completionRate: 100,
  });
});

test('calendar arithmetic handles leap day and DST boundaries without off-by-one', () => {
  const habit = makeHabit({ startDate: '2024-02-28' });
  const logs = makeLogsMap([
    ['2024-02-28', true],
    ['2024-02-29', true],
    ['2024-03-01', true],
  ]);
  assert.deepEqual(calculateStreaks(habit, logs, '2024-03-01', 1), {
    current: 3,
    best: 3,
    unit: 'days',
  });

  const dstHabit = makeHabit({ startDate: '2026-03-07' });
  const dstLogs = makeLogsMap([
    ['2026-03-07', true],
    ['2026-03-08', true],
    ['2026-03-09', true],
  ]);
  assert.deepEqual(calculateStreaks(dstHabit, dstLogs, '2026-03-09', 1), {
    current: 3,
    best: 3,
    unit: 'days',
  });
});

test('computeHabitDetail and computeInsights produce consistent metrics and heatmap', () => {
  const habit = makeHabit({ id: 'h1', startDate: '2026-12-01' });
  const logs = makeLogsMap([
    ['2026-12-01', true, 1, 'Great start'],
    ['2026-12-02', true, 1, ''],
    ['2026-12-03', false, 0, 'Skipped'],
    ['2026-12-04', true, 1, 'Back on track'],
  ]);

  const detail = computeHabitDetail(habit, logs, {
    monthStr: '2026-12',
    refDate: '2026-12-04',
    weekStart: 1,
  });

  assert.equal(detail.stats.currentStreak, 1);
  assert.equal(detail.stats.bestStreak, 2);
  assert.equal(detail.stats.totalCompletions, 3);
  assert.equal(detail.stats.rateAllTime, 75);
  assert.equal(detail.monthLogs.length, 4);
  assert.equal(detail.recentNotes.length, 3);
  assert.equal(detail.recentNotes[0].date, '2026-12-04');

  const insights = computeInsights([habit], new Map([['h1', logs]]), {
    range: '7d',
    habitId: 'all',
    refDate: '2026-12-04',
    weekStart: 7,
  });

  assert.equal(insights.heatmap.length, 365);
  assert.equal(insights.trend.length, 7);
  assert.equal(insights.weekdayBreakdown.length, 7);
  assert.equal(insights.weekdayBreakdown[0].isoDay, 7);
  assert.equal(insights.leaderboard.length, 1);
  assert.equal(insights.leaderboard[0].bestStreak, 2);
});
