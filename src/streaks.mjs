import {
  addDays,
  getIsoWeekday,
  getMonthBounds,
} from './validators.mjs';

export function isHabitScheduledOnDate(habit, dateStr) {
  if (habit.scheduleType === 'daily') {
    return true;
  }
  if (habit.scheduleType === 'weekdays') {
    const isoDay = getIsoWeekday(dateStr);
    return Array.isArray(habit.scheduleDays) && habit.scheduleDays.includes(isoDay);
  }
  if (habit.scheduleType === 'weekly_count') {
    return true;
  }
  return true;
}

export function getWeekStartDate(dateStr, weekStart = 1) {
  const isoDay = getIsoWeekday(dateStr); // 1=Mon..7=Sun
  const offset = weekStart === 7 ? (isoDay === 7 ? 0 : isoDay) : isoDay - 1;
  return addDays(dateStr, -offset);
}

export function getEffectiveStartDate(habit, logsMap, upToDateStr = null) {
  let effectiveStart = habit.startDate;
  for (const [dateStr, log] of logsMap.entries()) {
    if (upToDateStr && dateStr > upToDateStr) continue;
    if (log.completed === true && dateStr < effectiveStart) {
      effectiveStart = dateStr;
    }
  }
  return effectiveStart;
}

function buildWeekCounts(logsMap, referenceDateStr, weekStart) {
  const weekCounts = new Map();
  for (const [dateStr, log] of logsMap.entries()) {
    if (dateStr > referenceDateStr || log.completed !== true) continue;
    const wk = getWeekStartDate(dateStr, weekStart);
    weekCounts.set(wk, (weekCounts.get(wk) || 0) + 1);
  }
  return weekCounts;
}

export function calculateStreaks(habit, logsMap, referenceDateStr, weekStart = 1) {
  const effectiveStart = getEffectiveStartDate(habit, logsMap, referenceDateStr);

  if (habit.scheduleType === 'weekly_count') {
    const weekCounts = buildWeekCounts(logsMap, referenceDateStr, weekStart);
    const currentWeek = getWeekStartDate(referenceDateStr, weekStart);
    const startWeek = getWeekStartDate(effectiveStart, weekStart);

    if (currentWeek < startWeek) {
      return { current: 0, best: 0, unit: 'weeks' };
    }

    let current = (weekCounts.get(currentWeek) || 0) >= habit.weeklyTarget ? 1 : 0;
    let cursorWeek = addDays(currentWeek, -7);
    while (cursorWeek >= startWeek) {
      if ((weekCounts.get(cursorWeek) || 0) >= habit.weeklyTarget) {
        current += 1;
      } else {
        break;
      }
      cursorWeek = addDays(cursorWeek, -7);
    }

    let run = 0;
    let best = 0;
    for (let w = startWeek; w <= currentWeek; w = addDays(w, 7)) {
      if ((weekCounts.get(w) || 0) >= habit.weeklyTarget) {
        run += 1;
        if (run > best) best = run;
      } else if (w < currentWeek) {
        run = 0;
      }
    }

    return { current, best, unit: 'weeks' };
  }

  // daily or weekdays
  if (referenceDateStr < effectiveStart) {
    return { current: 0, best: 0, unit: 'days' };
  }

  const todayLog = logsMap.get(referenceDateStr);
  let current = todayLog?.completed === true ? 1 : 0;
  let cursor = addDays(referenceDateStr, -1);
  while (cursor >= effectiveStart) {
    if (logsMap.get(cursor)?.completed === true) {
      current += 1;
    } else if (!isHabitScheduledOnDate(habit, cursor)) {
      // unscheduled rest days never break a streak
    } else {
      break;
    }
    cursor = addDays(cursor, -1);
  }

  let run = 0;
  let best = 0;
  for (let d = effectiveStart; d <= referenceDateStr; d = addDays(d, 1)) {
    if (logsMap.get(d)?.completed === true) {
      run += 1;
      if (run > best) best = run;
    } else if (!isHabitScheduledOnDate(habit, d)) {
      // keep run unchanged
    } else {
      run = 0;
    }
  }

  return { current, best, unit: 'days' };
}

export function computeWeeklyProgress(habit, logsMap, referenceDateStr, weekStart = 1) {
  if (habit.scheduleType !== 'weekly_count') {
    return null;
  }
  const currentWeek = getWeekStartDate(referenceDateStr, weekStart);
  const weekEnd = addDays(currentWeek, 6);
  let done = 0;
  for (let d = currentWeek; d <= weekEnd; d = addDays(d, 1)) {
    if (logsMap.get(d)?.completed === true) {
      done += 1;
    }
  }
  return {
    done,
    target: habit.weeklyTarget,
    weekStart: currentWeek,
  };
}

export function enrichHabitForDate(baseHabit, logsMap, dateStr, weekStart = 1) {
  const existingLog = logsMap.get(dateStr);
  const todayLog = existingLog
    ? {
        date: dateStr,
        value: existingLog.value,
        completed: existingLog.completed,
        note: existingLog.note,
        updatedAt: existingLog.updatedAt,
      }
    : {
        date: dateStr,
        value: 0,
        completed: false,
        note: '',
        updatedAt: null,
      };

  const streaks = calculateStreaks(baseHabit, logsMap, dateStr, weekStart);
  const weeklyProgress = computeWeeklyProgress(baseHabit, logsMap, dateStr, weekStart);
  const isScheduledToday = isHabitScheduledOnDate(baseHabit, dateStr);

  return {
    ...baseHabit,
    isScheduledToday,
    todayLog,
    streaks,
    weeklyProgress,
  };
}

export function computeDailySummary(enrichedHabits, dateStr) {
  const active = enrichedHabits.filter((h) => !h.archived);
  const dueHabits = active.filter((h) => {
    const activeOnDate = dateStr >= h.startDate || h.todayLog.updatedAt !== null;
    if (!activeOnDate) return false;
    if (h.scheduleType === 'weekly_count') {
      return (h.weeklyProgress?.done ?? 0) < h.weeklyTarget || h.todayLog.completed === true;
    }
    return h.isScheduledToday;
  });

  const dueCount = dueHabits.length;
  const completedDueCount = dueHabits.filter((h) => h.todayLog.completed === true).length;
  const totalCompletedCount = active.filter((h) => h.todayLog.completed === true).length;
  const completionRate = dueCount === 0 ? 0 : Math.round((completedDueCount / dueCount) * 100);

  return {
    dueCount,
    completedDueCount,
    totalCompletedCount,
    completionRate,
  };
}

function computeHabitRateInWindow(habit, logsMap, startDate, endDate, weekStart) {
  const effectiveStart = getEffectiveStartDate(habit, logsMap, endDate);
  const windowStart = startDate > effectiveStart ? startDate : effectiveStart;
  if (endDate < windowStart) {
    return { due: 0, completedDue: 0, totalCompleted: 0, rate: 0 };
  }

  let due = 0;
  let completedDue = 0;
  let totalCompleted = 0;
  const weekCounts = habit.scheduleType === 'weekly_count'
    ? buildWeekCounts(logsMap, endDate, weekStart)
    : null;

  for (let d = windowStart; d <= endDate; d = addDays(d, 1)) {
    const log = logsMap.get(d);
    const isCompleted = log?.completed === true;
    if (isCompleted) totalCompleted += 1;

    let isDue = false;
    if (habit.scheduleType === 'weekly_count') {
      const wk = getWeekStartDate(d, weekStart);
      const doneInWeek = weekCounts.get(wk) || 0;
      isDue = doneInWeek < habit.weeklyTarget || isCompleted;
    } else {
      isDue = isHabitScheduledOnDate(habit, d);
    }

    if (isDue) {
      due += 1;
      if (isCompleted) completedDue += 1;
    }
  }

  const rate = due === 0 ? (totalCompleted > 0 ? 100 : 0) : Math.round((completedDue / due) * 100);
  return { due, completedDue, totalCompleted, rate };
}

export function computeHabitDetail(baseHabit, logsMap, { monthStr, refDate, weekStart = 1 }) {
  const enriched = enrichHabitForDate(baseHabit, logsMap, refDate, weekStart);
  const effectiveStart = getEffectiveStartDate(baseHabit, logsMap, refDate);

  let totalCompletions = 0;
  const recentNotes = [];
  for (const [dateStr, log] of logsMap.entries()) {
    if (dateStr <= refDate && log.completed === true) {
      totalCompletions += 1;
    }
    if (log.note && log.note.trim().length > 0) {
      recentNotes.push({
        date: dateStr,
        note: log.note,
        completed: log.completed,
        value: log.value,
        updatedAt: log.updatedAt,
      });
    }
  }
  recentNotes.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));

  const r30 = computeHabitRateInWindow(baseHabit, logsMap, addDays(refDate, -29), refDate, weekStart);
  const rAll = computeHabitRateInWindow(baseHabit, logsMap, effectiveStart, refDate, weekStart);

  const { startDate: mStart, endDate: mEnd } = getMonthBounds(monthStr);
  const monthLogs = [];
  for (let d = mStart; d <= mEnd; d = addDays(d, 1)) {
    const log = logsMap.get(d);
    if (log) {
      monthLogs.push({
        date: d,
        value: log.value,
        completed: log.completed,
        note: log.note,
        updatedAt: log.updatedAt,
        scheduled: isHabitScheduledOnDate(baseHabit, d),
      });
    }
  }

  return {
    habit: enriched,
    stats: {
      currentStreak: enriched.streaks.current,
      bestStreak: enriched.streaks.best,
      streakUnit: enriched.streaks.unit,
      totalCompletions,
      rate30d: r30.rate,
      rateAllTime: rAll.rate,
    },
    monthLogs,
    recentNotes: recentNotes.slice(0, 20),
  };
}

export function computeInsights(habits, logsByHabitId, { range = '30d', habitId = 'all', refDate, weekStart = 1 }) {
  const selectedHabits = habitId === 'all'
    ? habits.filter((h) => !h.archived)
    : habits.filter((h) => h.id === habitId);

  const effectiveStarts = new Map();
  let earliestStart = refDate;
  for (const h of selectedHabits) {
    const logsMap = logsByHabitId.get(h.id) || new Map();
    const eff = getEffectiveStartDate(h, logsMap, refDate);
    effectiveStarts.set(h.id, eff);
    if (eff < earliestStart) earliestStart = eff;
  }

  const weekCountsByHabit = new Map();
  for (const h of selectedHabits) {
    if (h.scheduleType === 'weekly_count') {
      const logsMap = logsByHabitId.get(h.id) || new Map();
      weekCountsByHabit.set(h.id, buildWeekCounts(logsMap, refDate, weekStart));
    }
  }

  function evaluateDay(dateStr) {
    let dueCount = 0;
    let completedDueCount = 0;
    let totalCompletedCount = 0;

    for (const h of selectedHabits) {
      const logsMap = logsByHabitId.get(h.id) || new Map();
      const log = logsMap.get(dateStr);
      const isCompleted = log?.completed === true;
      const effStart = effectiveStarts.get(h.id);
      if (dateStr < effStart && !log) continue;

      if (isCompleted) totalCompletedCount += 1;

      let isDue = false;
      if (h.scheduleType === 'weekly_count') {
        const wk = getWeekStartDate(dateStr, weekStart);
        const doneInWeek = weekCountsByHabit.get(h.id)?.get(wk) || 0;
        isDue = doneInWeek < h.weeklyTarget || isCompleted;
      } else {
        isDue = isHabitScheduledOnDate(h, dateStr);
      }

      if (isDue) {
        dueCount += 1;
        if (isCompleted) completedDueCount += 1;
      }
    }

    const rate = dueCount === 0
      ? (totalCompletedCount > 0 ? 100 : 0)
      : Math.round((completedDueCount / dueCount) * 100);

    return { date: dateStr, completedCount: totalCompletedCount, dueCount, completedDueCount, rate };
  }

  function aggregateWindow(startDate, endDate) {
    if (selectedHabits.length === 0 || endDate < startDate) {
      return { rate: 0, completedDue: 0, due: 0, totalCompleted: 0 };
    }
    let due = 0;
    let completedDue = 0;
    let totalCompleted = 0;
    for (let d = startDate; d <= endDate; d = addDays(d, 1)) {
      const dayStats = evaluateDay(d);
      due += dayStats.dueCount;
      completedDue += dayStats.completedDueCount;
      totalCompleted += dayStats.completedCount;
    }
    const rate = due === 0 ? 0 : Math.round((completedDue / due) * 100);
    return { rate, completedDue, due, totalCompleted };
  }

  let rangeStart;
  if (range === '7d') rangeStart = addDays(refDate, -6);
  else if (range === '30d') rangeStart = addDays(refDate, -29);
  else if (range === '90d') rangeStart = addDays(refDate, -89);
  else if (range === '365d') rangeStart = addDays(refDate, -364);
  else rangeStart = earliestStart;

  const k7 = aggregateWindow(addDays(refDate, -6), refDate);
  const k30 = aggregateWindow(addDays(refDate, -29), refDate);
  const kAll = aggregateWindow(earliestStart, refDate);

  const trend = [];
  for (let d = rangeStart; d <= refDate; d = addDays(d, 1)) {
    const s = evaluateDay(d);
    trend.push({
      date: d,
      completedCount: s.completedCount,
      dueCount: s.dueCount,
      rate: s.rate,
    });
  }

  const heatmapStart = addDays(refDate, -364);
  const heatmap = [];
  for (let d = heatmapStart; d <= refDate; d = addDays(d, 1)) {
    const s = evaluateDay(d);
    let level = 0;
    if (s.completedCount > 0) {
      if (s.dueCount === 0 || s.rate > 75) level = 4;
      else if (s.rate > 50) level = 3;
      else if (s.rate > 25) level = 2;
      else level = 1;
    }
    heatmap.push({
      date: d,
      completedCount: s.completedCount,
      dueCount: s.dueCount,
      rate: s.rate,
      level,
    });
  }

  const dayBuckets = new Map();
  for (let iso = 1; iso <= 7; iso++) {
    dayBuckets.set(iso, { isoDay: iso, completedCount: 0, dueCount: 0 });
  }
  for (const item of trend) {
    const iso = getIsoWeekday(item.date);
    const b = dayBuckets.get(iso);
    b.completedCount += item.completedCount;
    b.dueCount += item.dueCount;
  }
  const dayOrder = weekStart === 7 ? [7, 1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5, 6, 7];
  const weekdayBreakdown = dayOrder.map((iso) => {
    const b = dayBuckets.get(iso);
    const rate = b.dueCount === 0
      ? (b.completedCount > 0 ? 100 : 0)
      : Math.min(100, Math.round((b.completedCount / b.dueCount) * 100));
    return {
      isoDay: iso,
      completedCount: b.completedCount,
      dueCount: b.dueCount,
      rate,
    };
  });

  let bestOverallStreak = 0;
  const leaderboard = selectedHabits.map((h) => {
    const logsMap = logsByHabitId.get(h.id) || new Map();
    const streaks = calculateStreaks(h, logsMap, refDate, weekStart);
    if (streaks.best > bestOverallStreak) bestOverallStreak = streaks.best;
    const win = computeHabitRateInWindow(h, logsMap, rangeStart, refDate, weekStart);
    return {
      habitId: h.id,
      title: h.title,
      color: h.color,
      icon: h.icon,
      targetType: h.targetType,
      targetCount: h.targetCount,
      unit: h.unit,
      currentStreak: streaks.current,
      bestStreak: streaks.best,
      streakUnit: streaks.unit,
      completionsInRange: win.totalCompleted,
      rateInRange: win.rate,
    };
  });

  leaderboard.sort((a, b) => {
    if (b.rateInRange !== a.rateInRange) return b.rateInRange - a.rateInRange;
    if (b.currentStreak !== a.currentStreak) return b.currentStreak - a.currentStreak;
    return b.completionsInRange - a.completionsInRange;
  });

  return {
    kpis: {
      rate7d: k7.rate,
      rate30d: k30.rate,
      rateAllTime: kAll.rate,
      totalCompletions: kAll.totalCompleted,
      activeHabits: selectedHabits.length,
      bestOverallStreak,
    },
    trend,
    heatmap,
    weekdayBreakdown,
    leaderboard,
  };
}
