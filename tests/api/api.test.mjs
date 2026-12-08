import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SERVER_PATH = path.resolve(__dirname, '../../src/server.mjs');

function getLocalDateOffset(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

async function startServerProcess(dataDir, { parentStdin = true } = {}) {
  const args = [SERVER_PATH, '--port', '0', '--data-dir', dataDir];
  if (parentStdin) args.push('--parent-stdin');

  const child = spawn(process.execPath, args, {
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  const url = await new Promise((resolve, reject) => {
    let stdoutBuf = '';
    let stderrBuf = '';
    const timer = setTimeout(() => {
      reject(new Error(`Server startup timeout. stderr: ${stderrBuf}`));
    }, 10000);

    child.stdout.on('data', (chunk) => {
      stdoutBuf += chunk.toString('utf8');
      const match = stdoutBuf.match(/HABIT_DAILY_LISTENING (http:\/\/127\.0\.0\.1:\d+)/);
      if (match) {
        clearTimeout(timer);
        resolve(match[1]);
      }
    });
    child.stderr.on('data', (chunk) => {
      stderrBuf += chunk.toString('utf8');
    });
    child.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Server exited prematurely (${code}). stderr: ${stderrBuf}`));
    });
  });

  async function stopGracefully() {
    if (child.exitCode !== null) return child.exitCode;
    const exitPromise = new Promise((resolve) => {
      child.once('exit', (code) => resolve(code));
    });
    child.stdin.end();
    const timeout = new Promise((_, reject) => {
      setTimeout(() => reject(new Error('Graceful shutdown timeout')), 5000);
    });
    return Promise.race([exitPromise, timeout]);
  }

  return { child, url, stopGracefully };
}

async function apiJson(baseUrl, reqPath, options = {}) {
  const res = await fetch(`${baseUrl}${reqPath}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...(options.headers || {}),
    },
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: res.status, headers: res.headers, body: json };
}

function removeDirWithRetry(dir) {
  for (let i = 0; i < 10; i++) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
      return;
    } catch {
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  }
  fs.rmSync(dir, { recursive: true, force: true });
}

test('Full API integration: CRUD, counter/note preservation, future guard, insights, reminders, SSE, backup, --parent-stdin shutdown & restart persistence', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hd-api-'));
  let proc = null;

  try {
    proc = await startServerProcess(dataDir, { parentStdin: true });
    const baseUrl = proc.url;
    const today = getLocalDateOffset(0);
    const yesterday = getLocalDateOffset(-1);
    const tomorrow = getLocalDateOffset(1);

    // 1. Health check & static /favicon.ico + default settings
    const health = await apiJson(baseUrl, '/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.body.status, 'ok');
    assert.equal(health.body.version, '2.2.0');
    assert.equal(health.body.dataDir, path.resolve(dataDir));

    const initialSettings = await apiJson(baseUrl, '/api/settings');
    assert.equal(initialSettings.status, 200);
    assert.equal(initialSettings.body.settings.theme, 'light');

    const faviconRes = await fetch(`${baseUrl}/favicon.ico`);
    assert.equal(faviconRes.status, 200);
    const faviconType = faviconRes.headers.get('content-type') || '';
    assert.equal(faviconType.includes('image/svg+xml') || faviconType.includes('image/x-icon'), true);
    const faviconBytes = await faviconRes.arrayBuffer();
    assert.ok(faviconBytes.byteLength > 0);

    // 2. Connect SSE client
    const sseController = new AbortController();
    const sseRes = await fetch(`${baseUrl}/api/events`, { signal: sseController.signal });
    assert.equal(sseRes.status, 200);
    const sseReader = sseRes.body.getReader();
    const firstChunk = await sseReader.read();
    assert.equal(Buffer.from(firstChunk.value).toString('utf8').includes(': connected'), true);

    // 3. Create counter habit & check habit
    const c1 = await apiJson(baseUrl, '/api/habits', {
      method: 'POST',
      body: JSON.stringify({
        title: 'Drink Water',
        quote: 'Stay hydrated',
        icon: 'water',
        color: '#0EA5E9',
        scheduleType: 'daily',
        targetType: 'counter',
        targetCount: 3,
        unit: 'glasses',
        reminderEnabled: true,
        reminderTime: '00:00',
        startDate: yesterday,
      }),
    });
    assert.equal(c1.status, 201);
    const waterId = c1.body.habit.id;
    assert.equal(c1.body.habit.targetCount, 3);

    // Confirm SSE emitted data_changed
    const sseEventChunk = await sseReader.read();
    const sseText = Buffer.from(sseEventChunk.value).toString('utf8');
    assert.equal(sseText.includes('event: data_changed'), true);
    sseController.abort();

    const c2 = await apiJson(baseUrl, '/api/habits', {
      method: 'POST',
      body: JSON.stringify({
        title: 'Read Book',
        icon: 'book',
        color: '#6366F1',
        scheduleType: 'daily',
        targetType: 'check',
        timerSeconds: 3,
        startDate: yesterday,
      }),
    });
    assert.equal(c2.status, 201);
    const readId = c2.body.habit.id;
    assert.equal(c2.body.habit.timerSeconds, 3);
    assert.equal(c1.body.habit.timerSeconds, 0);

    // Invalid timerSeconds returns 400 INVALID_TIMER_SECONDS
    const badTimer = await apiJson(baseUrl, '/api/habits', {
      method: 'POST',
      body: JSON.stringify({
        title: 'Bad Timer',
        timerSeconds: 86401,
      }),
    });
    assert.equal(badTimer.status, 400);
    assert.equal(badTimer.body.error.code, 'INVALID_TIMER_SECONDS');

    // Update timerSeconds via PUT and verify omitting timerSeconds preserves it
    const updTimer = await apiJson(baseUrl, `/api/habits/${readId}`, {
      method: 'PUT',
      body: JSON.stringify({ timerSeconds: 120 }),
    });
    assert.equal(updTimer.status, 200);
    assert.equal(updTimer.body.habit.timerSeconds, 120);

    const updTitleOnly = await apiJson(baseUrl, `/api/habits/${readId}`, {
      method: 'PUT',
      body: JSON.stringify({ title: 'Read Book Focus' }),
    });
    assert.equal(updTitleOnly.status, 200);
    assert.equal(updTitleOnly.body.habit.timerSeconds, 120);

    // 4. Reorder habits
    const reordered = await apiJson(baseUrl, '/api/habits/reorder', {
      method: 'PATCH',
      body: JSON.stringify({ orderedIds: [readId, waterId] }),
    });
    assert.equal(reordered.status, 200);
    const list1 = await apiJson(baseUrl, `/api/habits?date=${today}`);
    assert.equal(list1.body.habits[0].id, readId);
    assert.equal(list1.body.habits[1].id, waterId);

    // 5. Counter check-in + note preservation
    const noteSave = await apiJson(baseUrl, `/api/habits/${waterId}/checkin`, {
      method: 'POST',
      body: JSON.stringify({ date: today, action: 'increment', note: 'Morning glass' }),
    });
    assert.equal(noteSave.status, 200);
    assert.equal(noteSave.body.log.value, 1);
    assert.equal(noteSave.body.log.completed, false);
    assert.equal(noteSave.body.log.note, 'Morning glass');

    // Subsequent increment WITHOUT note MUST preserve existing note
    const inc2 = await apiJson(baseUrl, `/api/habits/${waterId}/checkin`, {
      method: 'POST',
      body: JSON.stringify({ date: today, action: 'increment' }),
    });
    assert.equal(inc2.status, 200);
    assert.equal(inc2.body.log.value, 2);
    assert.equal(inc2.body.log.note, 'Morning glass');

    // Lowering targetCount via PUT recomputes habit_logs.completed!
    const updTarget = await apiJson(baseUrl, `/api/habits/${waterId}`, {
      method: 'PUT',
      body: JSON.stringify({ targetCount: 2 }),
    });
    assert.equal(updTarget.status, 200);
    assert.equal(updTarget.body.habit.todayLog.completed, true);
    assert.equal(updTarget.body.habit.todayLog.note, 'Morning glass');

    // 6. Future date preview vs 400 mutation guard
    const futurePreview = await apiJson(baseUrl, `/api/habits?date=${tomorrow}`);
    assert.equal(futurePreview.status, 200);

    const futureCheckin = await apiJson(baseUrl, `/api/habits/${readId}/checkin`, {
      method: 'POST',
      body: JSON.stringify({ date: tomorrow, action: 'toggle' }),
    });
    assert.equal(futureCheckin.status, 400);
    assert.equal(futureCheckin.body.error.code, 'FUTURE_DATE_NOT_ALLOWED');

    const futureLogPut = await apiJson(baseUrl, `/api/habits/${readId}/logs/${tomorrow}`, {
      method: 'PUT',
      body: JSON.stringify({ completed: true, note: 'Impossible' }),
    });
    assert.equal(futureLogPut.status, 400);
    assert.equal(futureLogPut.body.error.code, 'FUTURE_DATE_NOT_ALLOWED');

    // 7. Historical log edit + Detail modal API
    const histPut = await apiJson(baseUrl, `/api/habits/${readId}/logs/${yesterday}`, {
      method: 'PUT',
      body: JSON.stringify({ completed: true, note: 'Finished chapter 2' }),
    });
    assert.equal(histPut.status, 200);
    assert.equal(histPut.body.log.completed, true);

    const detail = await apiJson(baseUrl, `/api/habits/${readId}/detail?month=${today.slice(0, 7)}&refDate=${today}`);
    assert.equal(detail.status, 200);
    assert.equal(detail.body.stats.currentStreak, 1);
    assert.equal(detail.body.stats.totalCompletions, 1);
    assert.equal(detail.body.recentNotes[0].note, 'Finished chapter 2');

    // 8. Insights API
    const insights = await apiJson(baseUrl, `/api/insights?range=30d&habitId=all&refDate=${today}`);
    assert.equal(insights.status, 200);
    assert.equal(insights.body.heatmap.length, 365);
    assert.equal(insights.body.weekdayBreakdown.length, 7);
    assert.equal(insights.body.leaderboard.length, 2);

    // 9. Reminders due / snooze / dismiss / pause / edit reset
    // First uncomplete waterId so its reminder is eligible, or edit its reminderTime
    await apiJson(baseUrl, `/api/habits/${waterId}/checkin`, {
      method: 'POST',
      body: JSON.stringify({ date: today, action: 'set', value: 0 }),
    });
    // Reset today's reminder by changing reminderTime
    await apiJson(baseUrl, `/api/habits/${waterId}`, {
      method: 'PUT',
      body: JSON.stringify({ reminderTime: '00:01' }),
    });

    const due1 = await apiJson(baseUrl, `/api/reminders/due?now=${today}T03:00:00.000Z&localDate=${today}&localTime=08:00`);
    assert.equal(due1.status, 200);
    assert.equal(due1.body.due.length, 1);
    assert.equal(due1.body.due[0].habitId, waterId);

    const snoozed = await apiJson(baseUrl, `/api/reminders/${waterId}/snooze`, {
      method: 'POST',
      body: JSON.stringify({ minutes: 5, now: `${today}T03:00:00.000Z`, localDate: today }),
    });
    assert.equal(snoozed.status, 200);

    const dueDuringSnooze = await apiJson(baseUrl, `/api/reminders/due?now=${today}T03:04:00.000Z&localDate=${today}&localTime=08:04`);
    assert.equal(dueDuringSnooze.body.due.length, 0);

    const dueAfterSnooze = await apiJson(baseUrl, `/api/reminders/due?now=${today}T03:05:00.000Z&localDate=${today}&localTime=08:05`);
    assert.equal(dueAfterSnooze.body.due.length, 1);

    // Pause reminders today
    await apiJson(baseUrl, '/api/settings', {
      method: 'PUT',
      body: JSON.stringify({ remindersPausedDate: today, theme: 'dark' }),
    });
    const dueWhilePaused = await apiJson(baseUrl, `/api/reminders/due?now=${today}T03:06:00.000Z&localDate=${today}&localTime=08:06`);
    assert.equal(dueWhilePaused.body.due.length, 0);

    // Resume & dismiss
    await apiJson(baseUrl, '/api/settings', {
      method: 'PUT',
      body: JSON.stringify({ remindersPausedDate: null }),
    });
    const dismissed = await apiJson(baseUrl, `/api/reminders/${waterId}/dismiss`, {
      method: 'POST',
      body: JSON.stringify({ date: today }),
    });
    assert.equal(dismissed.status, 200);
    assert.equal(dismissed.body.dismissed, true);
    const dueAfterDismiss = await apiJson(baseUrl, `/api/reminders/due?now=${today}T03:07:00.000Z&localDate=${today}&localTime=08:07`);
    assert.equal(dueAfterDismiss.body.due.length, 0);

    // 10. Export JSON & CSV, Import JSON
    const exportedJson = await apiJson(baseUrl, '/api/export/json');
    assert.equal(exportedJson.status, 200);
    assert.equal(exportedJson.body.schemaVersion, 1);
    assert.equal(exportedJson.body.habits.length, 2);

    const csvRes = await fetch(`${baseUrl}/api/export/csv`);
    assert.equal(csvRes.status, 200);
    const csvBuf = Buffer.from(await csvRes.arrayBuffer());
    assert.deepEqual(Array.from(csvBuf.subarray(0, 3)), [0xef, 0xbb, 0xbf]);
    const csvText = csvBuf.subarray(3).toString('utf8');
    assert.equal(csvText.startsWith('habit_id,habit_title,log_date'), true);

    // Archive & Delete habit
    const archived = await apiJson(baseUrl, `/api/habits/${readId}/archive`, {
      method: 'POST',
      body: JSON.stringify({ archived: true }),
    });
    assert.equal(archived.status, 200);
    assert.equal(archived.body.habit.archived, true);

    const activeOnly = await apiJson(baseUrl, `/api/habits?date=${today}`);
    assert.equal(activeOnly.body.habits.length, 1);

    // Import replace restoring both habits cleanly
    const reimport = await apiJson(baseUrl, '/api/import/json', {
      method: 'POST',
      body: JSON.stringify({ mode: 'replace', data: exportedJson.body }),
    });
    assert.equal(reimport.status, 200);
    assert.equal(reimport.body.importedHabits, 2);

    // 11. Graceful shutdown via --parent-stdin EOF
    const exitCode = await proc.stopGracefully();
    assert.equal(exitCode, 0);
    proc = null;

    // 12. Restart on same dataDir and verify SQLite persistence
    proc = await startServerProcess(dataDir, { parentStdin: true });
    const afterRestart = await apiJson(proc.url, `/api/habits?date=${today}`);
    assert.equal(afterRestart.status, 200);
    assert.equal(afterRestart.body.habits.length, 2);
    const restoredWater = afterRestart.body.habits.find((h) => h.id === waterId);
    assert.ok(restoredWater);
    assert.equal(restoredWater.todayLog.note, 'Morning glass');
    assert.equal(restoredWater.timerSeconds, 0);

    const restoredRead = afterRestart.body.habits.find((h) => h.id === readId);
    assert.ok(restoredRead);
    assert.equal(restoredRead.timerSeconds, 120);

    const settingsAfterRestart = await apiJson(proc.url, '/api/settings');
    assert.equal(settingsAfterRestart.body.settings.theme, 'dark');

    // 13. Malformed URI encoding returns 400 INVALID_URI (never 500)
    const badStaticUri = await apiJson(proc.url, '/%E0%A4%A');
    assert.equal(badStaticUri.status, 400);
    assert.equal(badStaticUri.body.error.code, 'INVALID_URI');

    const badApiUri = await apiJson(proc.url, '/api/habits/%E0%A4%A/detail');
    assert.equal(badApiUri.status, 400);
    assert.equal(badApiUri.body.error.code, 'INVALID_URI');

    const exitCode2 = await proc.stopGracefully();
    assert.equal(exitCode2, 0);
    proc = null;
  } finally {
    if (proc) {
      try { await proc.stopGracefully(); } catch { proc.child.kill(); }
    }
    removeDirWithRetry(dataDir);
  }
});
