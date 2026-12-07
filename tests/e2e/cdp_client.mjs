import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function findEdgeExecutable() {
  const candidates = [
    process.env.EDGE_PATH,
    process.env['ProgramFiles(x86)']
      ? path.join(process.env['ProgramFiles(x86)'], 'Microsoft', 'Edge', 'Application', 'msedge.exe')
      : null,
    process.env.ProgramFiles
      ? path.join(process.env.ProgramFiles, 'Microsoft', 'Edge', 'Application', 'msedge.exe')
      : null,
    process.env.LocalAppData
      ? path.join(process.env.LocalAppData, 'Microsoft', 'Edge', 'Application', 'msedge.exe')
      : null,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ].filter(Boolean);

  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) {
        return candidate;
      }
    } catch {
      // ignore inaccessible candidate
    }
  }

  throw new Error(
    `Microsoft Edge executable (msedge.exe) not found. Checked EDGE_PATH and standard Windows paths: ${candidates.join(', ')}`,
  );
}

export async function removeDirWithRetry(dirPath, { maxAttempts = 25, delayMs = 200 } = {}) {
  if (!dirPath) return;
  let lastErr = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      if (!fs.existsSync(dirPath)) return;
      fs.rmSync(dirPath, { recursive: true, force: true });
      return;
    } catch (err) {
      lastErr = err;
      if (attempt < maxAttempts) {
        await sleep(delayMs);
      }
    }
  }
  if (lastErr && fs.existsSync(dirPath)) {
    throw new Error(`Failed to remove temp directory ${dirPath}: ${lastErr.message}`);
  }
}

function httpGetJson(url) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        body += chunk;
      });
      res.on('end', () => {
        if (res.statusCode && res.statusCode >= 400) {
          reject(new Error(`HTTP ${res.statusCode} from ${url}: ${body}`));
          return;
        }
        try {
          resolve(JSON.parse(body));
        } catch (err) {
          reject(new Error(`Invalid JSON from ${url}: ${err.message}`));
        }
      });
    });
    req.on('error', reject);
    req.setTimeout(5000, () => req.destroy(new Error(`HTTP timeout for ${url}`)));
  });
}

function readDevToolsActivePort(userDataDir) {
  const activePortFile = path.join(userDataDir, 'DevToolsActivePort');
  if (!fs.existsSync(activePortFile)) return null;
  const raw = fs.readFileSync(activePortFile, 'utf8').trim();
  const lines = raw.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (lines.length < 2) return null;
  const port = Number(lines[0]);
  const wsPath = lines[1];
  if (!Number.isInteger(port) || port <= 0 || !wsPath.startsWith('/')) return null;
  return `ws://127.0.0.1:${port}${wsPath}`;
}

function killProcessTree(proc) {
  return new Promise((resolve) => {
    if (!proc || proc.exitCode !== null || proc.signalCode !== null) {
      resolve();
      return;
    }

    if (process.platform === 'win32' && proc.pid) {
      execFile('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { windowsHide: true }, () => {
        resolve();
      });
      return;
    }

    try {
      proc.kill('SIGKILL');
    } catch {
      // ignore
    }
    resolve();
  });
}

class CdpConnection {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    this.closed = false;

    ws.addEventListener('message', (event) => {
      let msg;
      try {
        msg = JSON.parse(String(event.data));
      } catch {
        return;
      }

      if (msg.id !== undefined) {
        const entry = this.pending.get(msg.id);
        if (entry) {
          this.pending.delete(msg.id);
          if (msg.error) {
            entry.reject(new Error(`CDP ${entry.method} failed: ${msg.error.message} (${msg.error.code})`));
          } else {
            entry.resolve(msg.result || {});
          }
        }
        return;
      }

      if (msg.method) {
        const key = `${msg.sessionId || ''}:${msg.method}`;
        const set = this.listeners.get(key);
        if (set) {
          for (const handler of [...set]) {
            try {
              handler(msg.params || {});
            } catch {
              // ignore listener exceptions
            }
          }
        }
      }
    });

    ws.addEventListener('close', () => {
      this.closed = true;
      for (const [, entry] of this.pending) {
        entry.reject(new Error(`CDP WebSocket closed before ${entry.method} completed`));
      }
      this.pending.clear();
    });
  }

  send(method, params = {}, sessionId = undefined, timeoutMs = 20000) {
    if (this.closed || this.ws.readyState !== globalThis.WebSocket.OPEN) {
      return Promise.reject(new Error(`CDP WebSocket is not open for ${method}`));
    }

    const id = this.nextId;
    this.nextId += 1;

    const payload = { id, method, params };
    if (sessionId) {
      payload.sessionId = sessionId;
    }

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP timeout after ${timeoutMs}ms for ${method}`));
      }, timeoutMs);

      this.pending.set(id, {
        method,
        resolve: (val) => {
          clearTimeout(timer);
          resolve(val);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      });

      this.ws.send(JSON.stringify(payload));
    });
  }

  on(method, handler, sessionId = '') {
    const key = `${sessionId}:${method}`;
    let set = this.listeners.get(key);
    if (!set) {
      set = new Set();
      this.listeners.set(key, set);
    }
    set.add(handler);
    return () => {
      set.delete(handler);
    };
  }

  once(method, sessionId = '', timeoutMs = 20000, predicate = null) {
    return new Promise((resolve, reject) => {
      let off = () => {};
      const timer = setTimeout(() => {
        off();
        reject(new Error(`Timed out after ${timeoutMs}ms waiting for CDP event ${method}`));
      }, timeoutMs);

      off = this.on(
        method,
        (params) => {
          if (predicate && !predicate(params)) return;
          clearTimeout(timer);
          off();
          resolve(params);
        },
        sessionId,
      );
    });
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    try {
      this.ws.close();
    } catch {
      // ignore
    }
  }
}

export class CdpPage {
  constructor(conn, targetId, sessionId) {
    this.conn = conn;
    this.targetId = targetId;
    this.sessionId = sessionId;
    this._initialized = false;
    this._unsubscribers = [];
    this._requests = new Map();
    this._errors = {
      consoleErrors: [],
      exceptions: [],
      logErrors: [],
      networkErrors: [],
      loadingFailures: [],
    };
  }

  async init() {
    if (!this._initialized) {
      this._initialized = true;
      this._unsubscribers.push(
        this.on('Runtime.consoleAPICalled', (params) => {
          if (params.type !== 'error') return;
          const args = Array.isArray(params.args)
            ? params.args.map((a) => a.value ?? a.description ?? a.type).join(' ')
            : '';
          this._errors.consoleErrors.push({
            message: args || 'console.error',
            stackTrace: params.stackTrace?.callFrames?.[0]?.url || null,
          });
        }),
        this.on('Runtime.exceptionThrown', (params) => {
          const details = params.exceptionDetails || {};
          const msg =
            details.exception?.description ||
            details.text ||
            'Uncaught page exception';
          this._errors.exceptions.push({
            message: msg,
            url: details.url || null,
            lineNumber: details.lineNumber ?? null,
          });
        }),
        this.on('Log.entryAdded', (params) => {
          const entry = params.entry;
          if (!entry || entry.level !== 'error') return;
          this._errors.logErrors.push({
            source: entry.source || 'unknown',
            text: entry.text || 'Log error',
            url: entry.url || null,
          });
        }),
        this.on('Network.requestWillBeSent', (params) => {
          if (params.requestId && params.request?.url) {
            this._requests.set(params.requestId, {
              url: params.request.url,
              type: params.type || 'Other',
            });
          }
        }),
        this.on('Network.responseReceived', (params) => {
          const resp = params.response;
          if (params.requestId && resp?.url) {
            this._requests.set(params.requestId, {
              url: resp.url,
              type: params.type || 'Other',
            });
          }
          if (resp && resp.status >= 400) {
            this._errors.networkErrors.push({
              url: resp.url,
              status: resp.status,
              statusText: resp.statusText || '',
              type: params.type || 'Other',
            });
          }
        }),
        this.on('Network.loadingFinished', (params) => {
          if (params.requestId) {
            this._requests.delete(params.requestId);
          }
        }),
        this.on('Network.loadingFailed', (params) => {
          const reqInfo = params.requestId ? this._requests.get(params.requestId) : null;
          if (params.requestId) {
            this._requests.delete(params.requestId);
          }
          if (params.canceled) return;
          this._errors.loadingFailures.push({
            url: reqInfo?.url || '(unknown)',
            errorText: params.errorText || 'loadingFailed',
            type: params.type || reqInfo?.type || 'Other',
          });
        }),
      );
    }

    await this.send('Page.enable');
    await this.send('Runtime.enable');
    await this.send('DOM.enable');
    await this.send('Log.enable');
    await this.send('Network.enable');
  }

  getErrors() {
    const all = [
      ...this._errors.consoleErrors.map((e) => `console.error: ${e.message}`),
      ...this._errors.exceptions.map((e) => `exception: ${e.message}${e.url ? ` (${e.url})` : ''}`),
      ...this._errors.logErrors.map((e) => `log[${e.source}]: ${e.text}${e.url ? ` (${e.url})` : ''}`),
      ...this._errors.networkErrors.map((e) => `http ${e.status}: ${e.url}`),
      ...this._errors.loadingFailures.map((e) => `network failed (${e.errorText}): ${e.url}`),
    ];
    return {
      consoleErrors: [...this._errors.consoleErrors],
      exceptions: [...this._errors.exceptions],
      logErrors: [...this._errors.logErrors],
      networkErrors: [...this._errors.networkErrors],
      loadingFailures: [...this._errors.loadingFailures],
      all,
    };
  }

  clearErrors() {
    this._errors.consoleErrors = [];
    this._errors.exceptions = [];
    this._errors.logErrors = [];
    this._errors.networkErrors = [];
    this._errors.loadingFailures = [];
  }

  assertNoErrors(contextLabel = 'page') {
    const { all } = this.getErrors();
    if (all.length > 0) {
      throw new Error(`Expected zero console/network errors on ${contextLabel}, found ${all.length}:\n - ${all.join('\n - ')}`);
    }
  }

  async setViewport({ width, height, deviceScaleFactor = 1, mobile = false }) {
    await this.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor,
      mobile,
    });
  }

  async captureScreenshot(filePath, options = {}) {
    const absPath = path.resolve(filePath);
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    const params = {
      format: 'png',
      fromSurface: true,
      ...options,
    };
    const result = await this.send('Page.captureScreenshot', params);
    if (!result || !result.data) {
      throw new Error(`Page.captureScreenshot returned empty data for ${absPath}`);
    }
    fs.writeFileSync(absPath, Buffer.from(result.data, 'base64'));
    return absPath;
  }

  send(method, params = {}, timeoutMs = 20000) {
    return this.conn.send(method, params, this.sessionId, timeoutMs);
  }

  on(method, handler) {
    return this.conn.on(method, handler, this.sessionId);
  }

  async goto(url, { timeoutMs = 25000 } = {}) {
    const loadPromise = this.conn.once('Page.loadEventFired', this.sessionId, timeoutMs);
    const navRes = await this.send('Page.navigate', { url }, timeoutMs);
    if (navRes.errorText) {
      throw new Error(`Navigation to ${url} failed: ${navRes.errorText}`);
    }
    await loadPromise;
    await this.waitForFunction(() => document.readyState === 'complete', { timeoutMs });
  }

  async reload({ timeoutMs = 25000 } = {}) {
    const loadPromise = this.conn.once('Page.loadEventFired', this.sessionId, timeoutMs);
    await this.send('Page.reload', { ignoreCache: true }, timeoutMs);
    await loadPromise;
    await this.waitForFunction(() => document.readyState === 'complete', { timeoutMs });
  }

  async evaluate(fnOrExpr, ...args) {
    const expression =
      typeof fnOrExpr === 'function'
        ? `(${fnOrExpr.toString()})(${args.map((a) => JSON.stringify(a)).join(',')})`
        : String(fnOrExpr);

    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });

    if (res.exceptionDetails) {
      const text =
        res.exceptionDetails.exception?.description ||
        res.exceptionDetails.text ||
        'Unknown page evaluation error';
      throw new Error(`Page evaluate error: ${text}`);
    }

    return res.result ? res.result.value : undefined;
  }

  async waitForSelector(selector, { timeoutMs = 15000, visible = false } = {}) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const found = await this.evaluate(
        (sel, checkVisible) => {
          const el = document.querySelector(sel);
          if (!el) return false;
          if (!checkVisible) return true;
          const style = window.getComputedStyle(el);
          const rect = el.getBoundingClientRect();
          return style.display !== 'none' && style.visibility !== 'hidden' && (rect.width > 0 || rect.height > 0);
        },
        selector,
        visible,
      );
      if (found) return true;
      await sleep(60);
    }
    throw new Error(`Timed out after ${timeoutMs}ms waiting for selector: ${selector}`);
  }

  async waitForFunction(fn, { timeoutMs = 15000, intervalMs = 80 } = {}, ...args) {
    const deadline = Date.now() + timeoutMs;
    let lastErr = null;
    while (Date.now() < deadline) {
      try {
        const result = await this.evaluate(fn, ...args);
        if (result) return result;
      } catch (err) {
        lastErr = err;
      }
      await sleep(intervalMs);
    }
    throw new Error(
      `Timed out after ${timeoutMs}ms waiting for condition${lastErr ? `: ${lastErr.message}` : ''}`,
    );
  }

  async click(selector, { timeoutMs = 15000 } = {}) {
    await this.waitForSelector(selector, { timeoutMs });
    await this.evaluate((sel) => {
      const el = document.querySelector(sel);
      if (!el) throw new Error(`Element disappeared before click: ${sel}`);
      if (el.disabled) throw new Error(`Element is disabled: ${sel}`);
      el.scrollIntoView({ block: 'center', inline: 'center' });
      el.click();
    }, selector);
  }

  async fill(selector, value, { timeoutMs = 15000 } = {}) {
    await this.waitForSelector(selector, { timeoutMs });
    await this.evaluate(
      (sel, val) => {
        const el = document.querySelector(sel);
        if (!el) throw new Error(`Element not found for fill: ${sel}`);
        el.focus();
        el.value = String(val);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      },
      selector,
      value,
    );
  }

  async selectOption(selector, value, { timeoutMs = 15000 } = {}) {
    await this.waitForSelector(selector, { timeoutMs });
    await this.evaluate(
      (sel, val) => {
        const el = document.querySelector(sel);
        if (!el) throw new Error(`Select element not found: ${sel}`);
        el.value = String(val);
        el.dispatchEvent(new Event('change', { bubbles: true }));
      },
      selector,
      value,
    );
  }

  async setChecked(selector, checked, { timeoutMs = 15000 } = {}) {
    await this.waitForSelector(selector, { timeoutMs });
    await this.evaluate(
      (sel, wantChecked) => {
        const el = document.querySelector(sel);
        if (!el) throw new Error(`Checkbox element not found: ${sel}`);
        if (Boolean(el.checked) !== Boolean(wantChecked)) {
          el.click();
          if (Boolean(el.checked) !== Boolean(wantChecked)) {
            el.checked = Boolean(wantChecked);
            el.dispatchEvent(new Event('change', { bubbles: true }));
          }
        }
      },
      selector,
      checked,
    );
  }

  async setInputFiles(selector, filePaths, { timeoutMs = 15000 } = {}) {
    await this.waitForSelector(selector, { timeoutMs });
    const files = Array.isArray(filePaths) ? filePaths.map((f) => path.resolve(f)) : [path.resolve(filePaths)];
    const { root } = await this.send('DOM.getDocument', { depth: -1 });
    const { nodeId } = await this.send('DOM.querySelector', {
      nodeId: root.nodeId,
      selector,
    });
    if (!nodeId) {
      throw new Error(`DOM.querySelector could not find ${selector}`);
    }
    await this.send('DOM.setFileInputFiles', { nodeId, files });
  }

  async textContent(selector, { timeoutMs = 15000 } = {}) {
    await this.waitForSelector(selector, { timeoutMs });
    return this.evaluate((sel) => {
      const el = document.querySelector(sel);
      return el ? el.textContent.trim() : null;
    }, selector);
  }

  async getComputedStyle(selector, prop, { timeoutMs = 15000 } = {}) {
    await this.waitForSelector(selector, { timeoutMs });
    return this.evaluate(
      (sel, p) => {
        const el = document.querySelector(sel);
        return el ? window.getComputedStyle(el)[p] : null;
      },
      selector,
      prop,
    );
  }

  async close() {
    for (const off of this._unsubscribers) {
      try {
        off();
      } catch {
        // ignore
      }
    }
    this._unsubscribers = [];
    this._requests.clear();
    try {
      await this.conn.send('Target.closeTarget', { targetId: this.targetId }, undefined, 5000);
    } catch {
      // ignore if browser already closing
    }
  }
}

export async function launchEdgeBrowser(options = {}) {
  const edgePath = options.edgePath || findEdgeExecutable();
  const userDataDir =
    options.userDataDir || fs.mkdtempSync(path.join(os.tmpdir(), 'habitdaily-edge-'));
  const startupTimeoutMs = options.startupTimeoutMs ?? 20000;
  const extraArgs = Array.isArray(options.extraArgs)
    ? options.extraArgs
    : (process.env.EDGE_EXTRA_ARGS || '')
        .split(/\s+/)
        .map((s) => s.trim())
        .filter(Boolean);

  const args = [
    '--headless=new',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu',
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
    ...extraArgs,
    'about:blank',
  ];

  const proc = spawn(edgePath, args, {
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });

  let stderrBuf = '';
  let stdoutBuf = '';
  let exited = false;
  let exitCode = null;

  proc.stdout.setEncoding('utf8');
  proc.stderr.setEncoding('utf8');
  proc.stdout.on('data', (chunk) => {
    stdoutBuf += chunk;
  });
  proc.stderr.on('data', (chunk) => {
    stderrBuf += chunk;
  });
  proc.on('exit', (code) => {
    exited = true;
    exitCode = code;
  });

  let wsUrl = null;
  try {
    const deadline = Date.now() + startupTimeoutMs;
    while (Date.now() < deadline) {
      const match =
        stderrBuf.match(/DevTools listening on (ws:\/\/[^\s\r\n]+)/) ||
        stdoutBuf.match(/DevTools listening on (ws:\/\/[^\s\r\n]+)/);
      if (match) {
        wsUrl = match[1];
        break;
      }

      const fromPortFile = readDevToolsActivePort(userDataDir);
      if (fromPortFile) {
        wsUrl = fromPortFile;
        break;
      }

      if (exited) {
        throw new Error(
          `Edge exited prematurely with code ${exitCode}.\nSTDERR:\n${stderrBuf}\nSTDOUT:\n${stdoutBuf}`,
        );
      }
      await sleep(50);
    }

    if (!wsUrl) {
      throw new Error(
        `Timed out after ${startupTimeoutMs}ms waiting for Edge DevTools endpoint.\nSTDERR:\n${stderrBuf}`,
      );
    }

    const debugPort = Number(new URL(wsUrl).port);
    // Verify HTTP /json/version responds cleanly as well
    await httpGetJson(`http://127.0.0.1:${debugPort}/json/version`).catch(() => null);

    const ws = new globalThis.WebSocket(wsUrl);
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Timed out connecting WebSocket to ${wsUrl}`)), 10000);
      ws.addEventListener('open', () => {
        clearTimeout(timer);
        resolve();
      }, { once: true });
      ws.addEventListener('error', (err) => {
        clearTimeout(timer);
        reject(new Error(`WebSocket connection failed to ${wsUrl}: ${err?.message || 'error'}`));
      }, { once: true });
    });

    const conn = new CdpConnection(ws);

    async function newPage(initialUrl = 'about:blank') {
      const { targetId } = await conn.send('Target.createTarget', { url: initialUrl });
      const { sessionId } = await conn.send('Target.attachToTarget', {
        targetId,
        flatten: true,
      });
      const page = new CdpPage(conn, targetId, sessionId);
      await page.init();
      if (initialUrl && initialUrl !== 'about:blank') {
        await page.waitForFunction(() => document.readyState === 'complete', { timeoutMs: 25000 });
      }
      return page;
    }

    async function getInitialPage() {
      const { targetInfos } = await conn.send('Target.getTargets');
      const pageTarget = (targetInfos || []).find((t) => t.type === 'page');
      if (!pageTarget) {
        return newPage('about:blank');
      }
      const { sessionId } = await conn.send('Target.attachToTarget', {
        targetId: pageTarget.targetId,
        flatten: true,
      });
      const page = new CdpPage(conn, pageTarget.targetId, sessionId);
      await page.init();
      return page;
    }

    async function close() {
      try {
        if (!conn.closed) {
          await conn.send('Browser.close', {}, undefined, 2000).catch(() => {});
          conn.close();
        }
      } finally {
        const waitDeadline = Date.now() + 2000;
        while (!exited && Date.now() < waitDeadline) {
          await sleep(50);
        }
        if (!exited) {
          await killProcessTree(proc);
          await sleep(150);
        }
        await removeDirWithRetry(userDataDir);
      }
    }

    return {
      edgePath,
      userDataDir,
      debugPort,
      wsUrl,
      conn,
      getInitialPage,
      newPage,
      close,
    };
  } catch (err) {
    await killProcessTree(proc);
    await removeDirWithRetry(userDataDir).catch(() => {});
    throw err;
  }
}
