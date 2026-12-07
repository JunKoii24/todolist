import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { exportCsv, exportJson, importJson } from './backup.mjs';
import {
  buildLogsMap,
  getAllLogs,
  getHabitRowById,
  getLogsForHabit,
  getSettings,
  habitRowToBaseDto,
  listHabitRows,
  normalizeRows,
  openDatabase,
  resolveDataDir,
  updateSettings,
} from './db.mjs';
import {
  dismissReminder,
  getDueReminders,
  markReminderDone,
  resetReminderOnHabitEdit,
  snoozeReminder,
} from './reminders.mjs';
import {
  computeDailySummary,
  computeHabitDetail,
  computeInsights,
  enrichHabitForDate,
} from './streaks.mjs';
import {
  AppError,
  assertNotFutureDate,
  getLocalDateStr,
  isValidDateStr,
  isValidMonthStr,
  validateCheckinBody,
  validateHabitCreate,
  validateHabitUpdate,
  validateLogUpdateBody,
  validateSettingsUpdate,
} from './validators.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_PUBLIC_DIR = path.resolve(__dirname, '..', 'public');
const PACKAGE_JSON_PATH = path.resolve(__dirname, '..', 'package.json');

function readAppVersion() {
  try {
    const pkg = JSON.parse(fs.readFileSync(PACKAGE_JSON_PATH, 'utf8'));
    return pkg.version || '2.0.0';
  } catch {
    return '2.0.0';
  }
}

const APP_VERSION = readAppVersion();

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

function sendError(res, err) {
  if (err instanceof AppError) {
    return sendJson(res, err.status, {
      error: {
        code: err.code,
        message: err.message,
      },
    });
  }
  if (err instanceof URIError) {
    return sendJson(res, 400, {
      error: {
        code: 'INVALID_URI',
        message: 'Malformed URI encoding',
      },
    });
  }
  const message = err instanceof Error ? err.message : 'Internal server error';
  return sendJson(res, 500, {
    error: {
      code: 'INTERNAL_ERROR',
      message,
    },
  });
}

function safeDecodeUriComponent(value) {
  try {
    return decodeURIComponent(value);
  } catch (err) {
    if (err instanceof URIError) {
      throw new AppError(400, 'INVALID_URI', 'Malformed URI encoding');
    }
    throw err;
  }
}

async function readJsonBody(req, maxBytes = 16 * 1024 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      throw new AppError(413, 'PAYLOAD_TOO_LARGE', 'Request payload too large');
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (raw === '') return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new AppError(400, 'INVALID_JSON', 'Malformed JSON request body');
  }
}

function buildLogsByHabitMap(allLogs) {
  const map = new Map();
  for (const row of allLogs) {
    let inner = map.get(row.habit_id);
    if (!inner) {
      inner = new Map();
      map.set(row.habit_id, inner);
    }
    inner.set(row.log_date, {
      id: row.id,
      date: row.log_date,
      value: row.value,
      completed: Boolean(row.completed),
      note: row.note,
      updatedAt: row.updated_at,
    });
  }
  return map;
}

function serveStaticFile(reqPath, publicDir, res) {
  let relPath = safeDecodeUriComponent(reqPath);
  if (!fs.existsSync(publicDir)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Frontend assets not found');
    return;
  }
  if (relPath === '/' || relPath === '') {
    relPath = '/index.html';
  }
  const safePath = path.normalize(relPath).replace(/^(\.\.[/\\])+/, '');
  let targetPath = path.join(publicDir, safePath);

  if (!targetPath.startsWith(path.resolve(publicDir))) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  if (fs.existsSync(targetPath) && fs.statSync(targetPath).isDirectory()) {
    targetPath = path.join(targetPath, 'index.html');
  }

  if (relPath === '/favicon.ico' && !fs.existsSync(targetPath)) {
    const fallbackIcon = path.join(publicDir, 'assets', 'icon.svg');
    if (fs.existsSync(fallbackIcon)) {
      res.writeHead(200, { 'Content-Type': 'image/svg+xml' });
      fs.createReadStream(fallbackIcon).pipe(res);
      return;
    }
  }

  if (!fs.existsSync(targetPath)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
    return;
  }

  const ext = path.extname(targetPath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': contentType });
  fs.createReadStream(targetPath).pipe(res);
}

export function createAppServer({
  dataDir,
  publicDir = DEFAULT_PUBLIC_DIR,
} = {}) {
  const resolvedDataDir = resolveDataDir(dataDir);
  const { db, dbPath } = openDatabase(resolvedDataDir);
  const startedAtMs = Date.now();
  const sseClients = new Set();
  let closed = false;

  function emitDataChanged(reason) {
    const payload = JSON.stringify({
      type: 'data_changed',
      reason,
      ts: new Date().toISOString(),
    });
    const frame = `event: data_changed\ndata: ${payload}\n\n`;
    for (const clientRes of sseClients) {
      try {
        clientRes.write(frame);
      } catch {
        sseClients.delete(clientRes);
      }
    }
  }

  function getEnrichedHabitsForDate(dateStr, { includeArchived = false } = {}) {
    const settings = getSettings(db);
    const rows = listHabitRows(db, { includeArchived });
    const allLogs = getAllLogs(db);
    const logsByHabit = buildLogsByHabitMap(allLogs);
    return rows.map((row) => {
      const base = habitRowToBaseDto(row);
      const logsMap = logsByHabit.get(base.id) || new Map();
      return enrichHabitForDate(base, logsMap, dateStr, settings.weekStart);
    });
  }

  function getEnrichedHabitById(habitId, dateStr) {
    const row = getHabitRowById(db, habitId);
    if (!row) return null;
    const settings = getSettings(db);
    const base = habitRowToBaseDto(row);
    const logsMap = buildLogsMap(getLogsForHabit(db, habitId));
    return enrichHabitForDate(base, logsMap, dateStr, settings.weekStart);
  }

  const server = http.createServer(async (req, res) => {
    try {
      const urlObj = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
      const pathname = urlObj.pathname;
      const method = (req.method || 'GET').toUpperCase();

      if (!pathname.startsWith('/api/')) {
        if (method !== 'GET' && method !== 'HEAD') {
          return sendJson(res, 405, { error: { code: 'METHOD_NOT_ALLOWED', message: 'Method not allowed' } });
        }
        return serveStaticFile(pathname, publicDir, res);
      }

      // GET /api/health
      if (method === 'GET' && pathname === '/api/health') {
        db.prepare('SELECT 1').get();
        return sendJson(res, 200, {
          status: 'ok',
          version: APP_VERSION,
          pid: process.pid,
          dataDir: resolvedDataDir,
          dbPath,
          uptimeSec: Math.floor((Date.now() - startedAtMs) / 1000),
        });
      }

      // GET /api/events (SSE)
      if (method === 'GET' && pathname === '/api/events') {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
        });
        res.write(': connected\n\n');
        sseClients.add(res);
        req.on('close', () => {
          sseClients.delete(res);
        });
        return;
      }

      // GET /api/habits
      if (method === 'GET' && pathname === '/api/habits') {
        const dateParam = urlObj.searchParams.get('date');
        const dateStr = dateParam || getLocalDateStr();
        if (!isValidDateStr(dateStr)) {
          throw new AppError(400, 'INVALID_DATE', 'date query param must be YYYY-MM-DD');
        }
        const includeArchived = urlObj.searchParams.get('includeArchived') === '1';
        const allEnriched = getEnrichedHabitsForDate(dateStr, { includeArchived: true });
        const summary = computeDailySummary(allEnriched, dateStr);
        const habits = includeArchived ? allEnriched : allEnriched.filter((h) => !h.archived);
        return sendJson(res, 200, { date: dateStr, habits, summary });
      }

      // POST /api/habits
      if (method === 'POST' && pathname === '/api/habits') {
        const body = await readJsonBody(req);
        const todayLocal = getLocalDateStr();
        const validated = validateHabitCreate(body, todayLocal);
        const id = crypto.randomUUID();
        const nowIso = new Date().toISOString();

        let sortOrder = validated.sortOrder;
        if (body.sortOrder === undefined) {
          const maxRow = db.prepare('SELECT COALESCE(MAX(sort_order), -1) AS maxOrder FROM habits').get();
          sortOrder = Number(maxRow?.maxOrder ?? -1) + 1;
        }

        db.prepare(`
          INSERT INTO habits (
            id, title, quote, icon, color, schedule_type, schedule_days,
            weekly_target, target_type, target_count, unit, timer_seconds,
            reminder_enabled, reminder_time, snoozed_until, sort_order,
            archived, start_date, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          id,
          validated.title,
          validated.quote,
          validated.icon,
          validated.color,
          validated.scheduleType,
          JSON.stringify(validated.scheduleDays),
          validated.weeklyTarget,
          validated.targetType,
          validated.targetCount,
          validated.unit,
          validated.timerSeconds,
          validated.reminderEnabled ? 1 : 0,
          validated.reminderTime,
          null,
          sortOrder,
          0,
          validated.startDate,
          nowIso,
          nowIso
        );

        const habit = getEnrichedHabitById(id, todayLocal);
        emitDataChanged('habit_created');
        return sendJson(res, 201, { habit });
      }

      // PATCH /api/habits/reorder
      if (method === 'PATCH' && pathname === '/api/habits/reorder') {
        const body = await readJsonBody(req);
        if (!body || !Array.isArray(body.orderedIds)) {
          throw new AppError(400, 'INVALID_BODY', 'orderedIds must be an array of habit IDs');
        }
        const seen = new Set();
        for (const id of body.orderedIds) {
          if (typeof id !== 'string' || id.trim() === '') {
            throw new AppError(400, 'INVALID_BODY', 'orderedIds entries must be non-empty strings');
          }
          if (seen.has(id)) {
            throw new AppError(400, 'INVALID_BODY', 'orderedIds contains duplicate IDs');
          }
          seen.add(id);
        }

        const nowIso = new Date().toISOString();
        db.exec('BEGIN IMMEDIATE');
        try {
          const stmt = db.prepare('UPDATE habits SET sort_order = ?, updated_at = ? WHERE id = ?');
          body.orderedIds.forEach((id, idx) => {
            stmt.run(idx, nowIso, id);
          });
          db.exec('COMMIT');
        } catch (err) {
          try { db.exec('ROLLBACK'); } catch {}
          throw err;
        }

        emitDataChanged('habits_reordered');
        return sendJson(res, 200, { ok: true });
      }

      // Habit-specific routes
      const habitDetailMatch = pathname.match(/^\/api\/habits\/([^/]+)\/detail$/);
      if (method === 'GET' && habitDetailMatch) {
        const habitId = safeDecodeUriComponent(habitDetailMatch[1]);
        const row = getHabitRowById(db, habitId);
        if (!row) {
          throw new AppError(404, 'HABIT_NOT_FOUND', 'Habit not found');
        }
        const refDate = urlObj.searchParams.get('refDate') || getLocalDateStr();
        if (!isValidDateStr(refDate)) {
          throw new AppError(400, 'INVALID_DATE', 'refDate must be YYYY-MM-DD');
        }
        const monthStr = urlObj.searchParams.get('month') || refDate.slice(0, 7);
        if (!isValidMonthStr(monthStr)) {
          throw new AppError(400, 'INVALID_MONTH', 'month must be YYYY-MM');
        }
        const settings = getSettings(db);
        const baseHabit = habitRowToBaseDto(row);
        const logsMap = buildLogsMap(getLogsForHabit(db, habitId));
        const detail = computeHabitDetail(baseHabit, logsMap, {
          monthStr,
          refDate,
          weekStart: settings.weekStart,
        });
        return sendJson(res, 200, detail);
      }

      const habitArchiveMatch = pathname.match(/^\/api\/habits\/([^/]+)\/archive$/);
      if (method === 'POST' && habitArchiveMatch) {
        const habitId = safeDecodeUriComponent(habitArchiveMatch[1]);
        const existingRow = getHabitRowById(db, habitId);
        if (!existingRow) {
          throw new AppError(404, 'HABIT_NOT_FOUND', 'Habit not found');
        }
        const body = await readJsonBody(req);
        if (typeof body.archived !== 'boolean') {
          throw new AppError(400, 'INVALID_BODY', 'archived must be a boolean');
        }
        const nowIso = new Date().toISOString();
        db.prepare('UPDATE habits SET archived = ?, updated_at = ? WHERE id = ?').run(
          body.archived ? 1 : 0,
          nowIso,
          habitId
        );
        const habit = getEnrichedHabitById(habitId, getLocalDateStr());
        emitDataChanged('habit_archived');
        return sendJson(res, 200, { habit });
      }

      const habitCheckinMatch = pathname.match(/^\/api\/habits\/([^/]+)\/checkin$/);
      if (method === 'POST' && habitCheckinMatch) {
        const habitId = safeDecodeUriComponent(habitCheckinMatch[1]);
        const existingRow = getHabitRowById(db, habitId);
        if (!existingRow) {
          throw new AppError(404, 'HABIT_NOT_FOUND', 'Habit not found');
        }
        const body = await readJsonBody(req);
        const parsed = validateCheckinBody(body);
        const todayLocal = getLocalDateStr();
        assertNotFutureDate(parsed.date, todayLocal);

        const existingLogRow = db
          .prepare('SELECT * FROM habit_logs WHERE habit_id = ? AND log_date = ?')
          .get(habitId, parsed.date);
        const existingLog = existingLogRow ? { ...existingLogRow } : null;
        const currentValue = existingLog ? existingLog.value : 0;
        const currentCompleted = existingLog ? Boolean(existingLog.completed) : false;
        const nextNote = parsed.note !== undefined ? parsed.note : (existingLog ? existingLog.note : '');

        let nextValue;
        let nextCompleted;
        const targetCount = existingRow.target_count;

        if (parsed.action === 'toggle') {
          if (currentCompleted) {
            nextValue = 0;
            nextCompleted = false;
          } else {
            nextValue = targetCount;
            nextCompleted = true;
          }
        } else if (parsed.action === 'increment') {
          nextValue = currentValue + 1;
          nextCompleted = nextValue >= targetCount;
        } else if (parsed.action === 'decrement') {
          nextValue = Math.max(0, currentValue - 1);
          nextCompleted = nextValue >= targetCount;
        } else {
          // set
          nextValue = parsed.value;
          nextCompleted = nextValue >= targetCount;
        }

        const nowIso = new Date().toISOString();
        const logId = existingLog ? existingLog.id : crypto.randomUUID();
        db.prepare(`
          INSERT INTO habit_logs (id, habit_id, log_date, value, completed, note, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(habit_id, log_date) DO UPDATE SET
            value = excluded.value,
            completed = excluded.completed,
            note = excluded.note,
            updated_at = excluded.updated_at
        `).run(logId, habitId, parsed.date, nextValue, nextCompleted ? 1 : 0, nextNote, nowIso);

        if (nextCompleted && parsed.date === todayLocal) {
          markReminderDone(db, habitId, todayLocal, nowIso);
        }

        const allEnriched = getEnrichedHabitsForDate(parsed.date, { includeArchived: true });
        const summary = computeDailySummary(allEnriched, parsed.date);
        const habit = allEnriched.find((h) => h.id === habitId) || getEnrichedHabitById(habitId, parsed.date);
        emitDataChanged('habit_checked_in');
        return sendJson(res, 200, { habit, log: habit.todayLog, summary });
      }

      const habitLogDateMatch = pathname.match(/^\/api\/habits\/([^/]+)\/logs\/([^/]+)$/);
      if (method === 'PUT' && habitLogDateMatch) {
        const habitId = safeDecodeUriComponent(habitLogDateMatch[1]);
        const dateStr = safeDecodeUriComponent(habitLogDateMatch[2]);
        const existingRow = getHabitRowById(db, habitId);
        if (!existingRow) {
          throw new AppError(404, 'HABIT_NOT_FOUND', 'Habit not found');
        }
        const todayLocal = getLocalDateStr();
        assertNotFutureDate(dateStr, todayLocal);

        const body = await readJsonBody(req);
        const updates = validateLogUpdateBody(body);

        const existingLogRow = db
          .prepare('SELECT * FROM habit_logs WHERE habit_id = ? AND log_date = ?')
          .get(habitId, dateStr);
        const existingLog = existingLogRow ? { ...existingLogRow } : null;

        const targetCount = existingRow.target_count;
        let nextValue = existingLog ? existingLog.value : 0;
        let nextCompleted = existingLog ? Boolean(existingLog.completed) : false;

        if (updates.value !== undefined && updates.completed !== undefined) {
          nextValue = updates.value;
          nextCompleted = updates.completed;
        } else if (updates.value !== undefined) {
          nextValue = updates.value;
          nextCompleted = nextValue >= targetCount;
        } else if (updates.completed !== undefined) {
          nextCompleted = updates.completed;
          if (nextCompleted) {
            nextValue = Math.max(nextValue, targetCount);
          } else {
            nextValue = existingRow.target_type === 'check' ? 0 : Math.min(nextValue, Math.max(0, targetCount - 1));
          }
        }

        const nextNote = updates.note !== undefined ? updates.note : (existingLog ? existingLog.note : '');
        const nowIso = new Date().toISOString();
        const logId = existingLog ? existingLog.id : crypto.randomUUID();

        db.prepare(`
          INSERT INTO habit_logs (id, habit_id, log_date, value, completed, note, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(habit_id, log_date) DO UPDATE SET
            value = excluded.value,
            completed = excluded.completed,
            note = excluded.note,
            updated_at = excluded.updated_at
        `).run(logId, habitId, dateStr, nextValue, nextCompleted ? 1 : 0, nextNote, nowIso);

        if (nextCompleted && dateStr === todayLocal) {
          markReminderDone(db, habitId, todayLocal, nowIso);
        }

        const habit = getEnrichedHabitById(habitId, dateStr);
        emitDataChanged('habit_log_updated');
        return sendJson(res, 200, { habit, log: habit.todayLog });
      }

      const habitIdMatch = pathname.match(/^\/api\/habits\/([^/]+)$/);
      if (habitIdMatch) {
        const habitId = safeDecodeUriComponent(habitIdMatch[1]);

        if (method === 'PUT') {
          const existingRow = getHabitRowById(db, habitId);
          if (!existingRow) {
            throw new AppError(404, 'HABIT_NOT_FOUND', 'Habit not found');
          }
          const existingDto = habitRowToBaseDto(existingRow);
          const body = await readJsonBody(req);
          const validated = validateHabitUpdate(body, existingDto);
          const nowIso = new Date().toISOString();
          const todayLocal = getLocalDateStr();

          db.exec('BEGIN IMMEDIATE');
          try {
            db.prepare(`
              UPDATE habits SET
                title = ?, quote = ?, icon = ?, color = ?,
                schedule_type = ?, schedule_days = ?, weekly_target = ?,
                target_type = ?, target_count = ?, unit = ?, timer_seconds = ?,
                reminder_enabled = ?, reminder_time = ?,
                sort_order = ?, start_date = ?, updated_at = ?
              WHERE id = ?
            `).run(
              validated.title,
              validated.quote,
              validated.icon,
              validated.color,
              validated.scheduleType,
              JSON.stringify(validated.scheduleDays),
              validated.weeklyTarget,
              validated.targetType,
              validated.targetCount,
              validated.unit,
              validated.timerSeconds,
              validated.reminderEnabled ? 1 : 0,
              validated.reminderTime,
              validated.sortOrder,
              validated.startDate,
              nowIso,
              habitId
            );

            if (validated.targetCount !== existingDto.targetCount || validated.targetType !== existingDto.targetType) {
              const logs = normalizeRows(
                db.prepare('SELECT id, value FROM habit_logs WHERE habit_id = ?').all(habitId)
              );
              const updateLogStmt = db.prepare('UPDATE habit_logs SET completed = ? WHERE id = ?');
              for (const log of logs) {
                updateLogStmt.run(log.value >= validated.targetCount ? 1 : 0, log.id);
              }
            }

            const reminderTimeChanged = validated.reminderTime !== existingDto.reminderTime;
            const reminderActivated = !existingDto.reminderEnabled && validated.reminderEnabled;
            if (reminderTimeChanged || reminderActivated) {
              resetReminderOnHabitEdit(db, habitId, todayLocal);
            }

            db.exec('COMMIT');
          } catch (err) {
            try { db.exec('ROLLBACK'); } catch {}
            throw err;
          }

          const habit = getEnrichedHabitById(habitId, todayLocal);
          emitDataChanged('habit_updated');
          return sendJson(res, 200, { habit });
        }

        if (method === 'DELETE') {
          const existingRow = getHabitRowById(db, habitId);
          if (!existingRow) {
            throw new AppError(404, 'HABIT_NOT_FOUND', 'Habit not found');
          }
          db.prepare('DELETE FROM habits WHERE id = ?').run(habitId);
          emitDataChanged('habit_deleted');
          return sendJson(res, 200, { deleted: true, id: habitId });
        }
      }

      // GET /api/insights
      if (method === 'GET' && pathname === '/api/insights') {
        const range = urlObj.searchParams.get('range') || '30d';
        if (!['7d', '30d', '90d', '365d', 'all'].includes(range)) {
          throw new AppError(400, 'INVALID_RANGE', 'range must be 7d, 30d, 90d, 365d, or all');
        }
        const habitId = urlObj.searchParams.get('habitId') || 'all';
        const refDate = urlObj.searchParams.get('refDate') || getLocalDateStr();
        if (!isValidDateStr(refDate)) {
          throw new AppError(400, 'INVALID_DATE', 'refDate must be YYYY-MM-DD');
        }

        const settings = getSettings(db);
        const habits = listHabitRows(db, { includeArchived: true }).map(habitRowToBaseDto);
        if (habitId !== 'all' && !habits.some((h) => h.id === habitId)) {
          throw new AppError(404, 'HABIT_NOT_FOUND', 'Habit not found');
        }
        const logsByHabitId = buildLogsByHabitMap(getAllLogs(db));
        const insights = computeInsights(habits, logsByHabitId, {
          range,
          habitId,
          refDate,
          weekStart: settings.weekStart,
        });
        return sendJson(res, 200, insights);
      }

      // GET / PUT /api/settings
      if (pathname === '/api/settings') {
        if (method === 'GET') {
          return sendJson(res, 200, { settings: getSettings(db) });
        }
        if (method === 'PUT') {
          const body = await readJsonBody(req);
          const updates = validateSettingsUpdate(body);
          const settings = updateSettings(db, updates);
          emitDataChanged('settings_updated');
          return sendJson(res, 200, { settings });
        }
      }

      // GET /api/reminders/due (strictly read-only)
      if (method === 'GET' && pathname === '/api/reminders/due') {
        const due = getDueReminders(db, {
          now: urlObj.searchParams.get('now') ?? undefined,
          localDate: urlObj.searchParams.get('localDate') ?? undefined,
          localTime: urlObj.searchParams.get('localTime') ?? undefined,
        });
        return sendJson(res, 200, { due });
      }

      // POST /api/reminders/:id/snooze
      const snoozeMatch = pathname.match(/^\/api\/reminders\/([^/]+)\/snooze$/);
      if (method === 'POST' && snoozeMatch) {
        const habitId = safeDecodeUriComponent(snoozeMatch[1]);
        const body = await readJsonBody(req);
        const result = snoozeReminder(db, habitId, body);
        emitDataChanged('reminder_snoozed');
        return sendJson(res, 200, result);
      }

      // POST /api/reminders/:id/dismiss
      const dismissMatch = pathname.match(/^\/api\/reminders\/([^/]+)\/dismiss$/);
      if (method === 'POST' && dismissMatch) {
        const habitId = safeDecodeUriComponent(dismissMatch[1]);
        const body = await readJsonBody(req);
        const result = dismissReminder(db, habitId, body);
        emitDataChanged('reminder_dismissed');
        return sendJson(res, 200, result);
      }

      // GET /api/export/json
      if (method === 'GET' && pathname === '/api/export/json') {
        const data = exportJson(db);
        const todayLocal = getLocalDateStr();
        return sendJson(res, 200, data, {
          'Content-Disposition': `attachment; filename="habitdaily-backup-${todayLocal}.json"`,
        });
      }

      // POST /api/import/json
      if (method === 'POST' && pathname === '/api/import/json') {
        const body = await readJsonBody(req);
        const result = importJson(db, body);
        emitDataChanged('data_imported');
        return sendJson(res, 200, result);
      }

      // GET /api/export/csv
      if (method === 'GET' && pathname === '/api/export/csv') {
        const csv = exportCsv(db);
        const todayLocal = getLocalDateStr();
        res.writeHead(200, {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="habitdaily-export-${todayLocal}.csv"`,
          'Cache-Control': 'no-store',
        });
        res.end(csv);
        return;
      }

      return sendJson(res, 404, {
        error: { code: 'NOT_FOUND', message: `Unknown API route: ${method} ${pathname}` },
      });
    } catch (err) {
      return sendError(res, err);
    }
  });

  async function close() {
    if (closed) return;
    closed = true;
    for (const clientRes of sseClients) {
      try {
        clientRes.end();
      } catch {
        // ignore
      }
    }
    sseClients.clear();
    await new Promise((resolve) => {
      server.close(() => resolve());
      if (typeof server.closeAllConnections === 'function') {
        server.closeAllConnections();
      }
    });
    try {
      db.close();
    } catch {
      // ignore
    }
  }

  return {
    server,
    db,
    dbPath,
    dataDir: resolvedDataDir,
    close,
    emitDataChanged,
  };
}

function parseCliArgs(argv) {
  const args = {
    port: process.env.PORT !== undefined && process.env.PORT !== '' ? Number(process.env.PORT) : 3456,
    host: '127.0.0.1',
    dataDir: undefined,
    parentStdin: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === '--port' && i + 1 < argv.length) {
      args.port = Number(argv[++i]);
    } else if (token === '--host' && i + 1 < argv.length) {
      args.host = argv[++i];
    } else if (token === '--data-dir' && i + 1 < argv.length) {
      args.dataDir = argv[++i];
    } else if (token === '--parent-stdin') {
      args.parentStdin = true;
    }
  }
  return args;
}

function isStdinPipe() {
  try {
    return fs.fstatSync(0).isFIFO();
  } catch {
    return false;
  }
}

async function main() {
  const cli = parseCliArgs(process.argv.slice(2));
  const host = '127.0.0.1';
  const port = Number.isInteger(cli.port) && cli.port >= 0 ? cli.port : 3456;

  const app = createAppServer({ dataDir: cli.dataDir });

  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    await app.close();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  if (cli.parentStdin || (!process.stdin.isTTY && isStdinPipe())) {
    process.stdin.resume();
    process.stdin.once('end', shutdown);
    process.stdin.once('close', shutdown);
  }

  app.server.listen(port, host, () => {
    const addr = app.server.address();
    const actualPort = typeof addr === 'object' && addr ? addr.port : port;
    process.stdout.write(`HABIT_DAILY_LISTENING http://127.0.0.1:${actualPort}\n`);
  });
}

const isEntrypoint = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isEntrypoint) {
  main().catch((err) => {
    process.stderr.write(`Fatal startup error: ${err?.stack || err}\n`);
    process.exit(1);
  });
}
