import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { launchEdgeBrowser, removeDirWithRetry, sleep } from './cdp_client.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const ARTIFACTS_DIR = path.join(__dirname, '.artifacts');

function getLocalDateStr(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addCalendarDays(dateStr, deltaDays) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays, 12, 0, 0));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function httpFetchText(url) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        resolve({
          status: res.statusCode || 0,
          headers: res.headers,
          body: Buffer.concat(chunks).toString('utf8'),
        });
      });
    });
    req.on('error', reject);
    req.setTimeout(5000, () => req.destroy(new Error(`Timeout fetching ${url}`)));
  });
}

async function startBackendServer(dataDir) {
  const serverEntry = path.join(REPO_ROOT, 'src', 'server.mjs');
  const proc = spawn(
    process.execPath,
    [serverEntry, '--data-dir', dataDir, '--port', '0', '--host', '127.0.0.1'],
    {
      cwd: REPO_ROOT,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    },
  );

  let stdoutBuf = '';
  let stderrBuf = '';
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

  let baseUrl = null;
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    const match = stdoutBuf.match(/HABIT_DAILY_LISTENING\s+(http:\/\/127\.0\.0\.1:\d+)/);
    if (match) {
      baseUrl = match[1];
      break;
    }
    if (exited) {
      throw new Error(
        `Server exited prematurely with code ${exitCode}.\nSTDOUT:\n${stdoutBuf}\nSTDERR:\n${stderrBuf}`,
      );
    }
    await sleep(40);
  }

  if (!baseUrl) {
    proc.kill('SIGKILL');
    throw new Error(`Timed out waiting for HABIT_DAILY_LISTENING.\nSTDOUT:\n${stdoutBuf}\nSTDERR:\n${stderrBuf}`);
  }

  const health = await httpFetchText(`${baseUrl}/api/health`);
  assert.equal(health.status, 200, `Expected /api/health 200, got ${health.status}`);
  const healthJson = JSON.parse(health.body);
  assert.equal(healthJson.status, 'ok');

  async function stop() {
    if (exited) return;
    try {
      proc.stdin.end();
    } catch {
      // ignore
    }
    const waitDeadline = Date.now() + 4000;
    while (!exited && Date.now() < waitDeadline) {
      await sleep(50);
    }
    if (!exited) {
      try {
        proc.kill('SIGTERM');
      } catch {
        // ignore
      }
      const termDeadline = Date.now() + 2000;
      while (!exited && Date.now() < termDeadline) {
        await sleep(50);
      }
    }
    if (!exited) {
      try {
        proc.kill('SIGKILL');
      } catch {
        // ignore
      }
    }
  }

  return { baseUrl, proc, stop };
}

async function clickAndVerifyMotion(page, selector, label, { requireCssTransition = false } = {}) {
  await page.waitForSelector(selector);
  const transitionDuration = await page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const dur = window.getComputedStyle(el).transitionDuration || '0s';
    if (window.__e2eMotionCleanup) {
      try {
        window.__e2eMotionCleanup();
      } catch {
        // ignore
      }
    }
    const state = {
      cssEvents: 0,
      waapiCount: 0,
      domFxCount: 0,
      lastAnimAttrCount: 0,
      done: false,
    };

    const checkFx = () => {
      const anims = document.getAnimations ? document.getAnimations() : [];
      if (anims.length > state.waapiCount) {
        state.waapiCount = anims.length;
      }
      const fxNodes = document.querySelectorAll(
        '#fx-layer .confetti-particle, .confetti-particle, .ripple-wave, .anim-pop, .is-animating',
      );
      if (fxNodes.length > state.domFxCount) {
        state.domFxCount = fxNodes.length;
      }
      const attrNodes = document.querySelectorAll('[data-last-anim]');
      if (attrNodes.length > 0) {
        state.lastAnimAttrCount = attrNodes.length;
      }
    };

    const onCssAnim = () => {
      state.cssEvents += 1;
    };
    document.addEventListener('animationstart', onCssAnim, true);
    document.addEventListener('transitionstart', onCssAnim, true);

    const observer = new MutationObserver(() => checkFx());
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'data-last-anim'],
    });

    let rafId = 0;
    const stopAt = performance.now() + 1800;
    const tick = () => {
      checkFx();
      if (!state.done && performance.now() < stopAt) {
        rafId = requestAnimationFrame(tick);
      }
    };
    rafId = requestAnimationFrame(tick);

    window.__e2eMotionState = state;
    window.__e2eMotionCleanup = () => {
      state.done = true;
      cancelAnimationFrame(rafId);
      observer.disconnect();
      document.removeEventListener('animationstart', onCssAnim, true);
      document.removeEventListener('transitionstart', onCssAnim, true);
    };
    return dur;
  }, selector);

  if (requireCssTransition) {
    assert.ok(
      transitionDuration && transitionDuration !== '0s' && transitionDuration !== '0ms',
      `Expected non-zero CSS transitionDuration on ${label} (${selector}), got ${transitionDuration}`,
    );
  }

  await page.click(selector);

  const motionEvidence = await page.waitForFunction(
    () => {
      const s = window.__e2eMotionState;
      if (!s) return false;
      const anims = document.getAnimations ? document.getAnimations() : [];
      if (anims.length > s.waapiCount) s.waapiCount = anims.length;
      const fxNodes = document.querySelectorAll(
        '#fx-layer .confetti-particle, .confetti-particle, .ripple-wave, .anim-pop, .is-animating',
      );
      if (fxNodes.length > s.domFxCount) s.domFxCount = fxNodes.length;
      const attrNodes = document.querySelectorAll('[data-last-anim]');
      if (attrNodes.length > 0) s.lastAnimAttrCount = attrNodes.length;

      const total = s.waapiCount + s.cssEvents + s.domFxCount + s.lastAnimAttrCount;
      return total > 0 ? { ...s } : false;
    },
    { timeoutMs: 3000, intervalMs: 30 },
  );

  await page.evaluate(() => {
    if (window.__e2eMotionCleanup) {
      window.__e2eMotionCleanup();
    }
  });

  assert.ok(motionEvidence, `Expected observable animation when clicking ${label} (${selector})`);
  return motionEvidence;
}

async function assertBrightMulticolorTheme(page, label) {
  const report = await page.evaluate(() => {
    function parseRgb(str) {
      if (!str) return null;
      const m = str.match(/rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)/i);
      if (!m) return null;
      return {
        r: Number(m[1]),
        g: Number(m[2]),
        b: Number(m[3]),
        a: m[4] === undefined ? 1 : Number(m[4]),
      };
    }

    function luminance(rgb) {
      const channel = (v) => {
        const c = v / 255;
        return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * channel(rgb.r) + 0.7152 * channel(rgb.g) + 0.0722 * channel(rgb.b);
    }

    function effectiveBg(el) {
      let cur = el;
      while (cur) {
        const parsed = parseRgb(window.getComputedStyle(cur).backgroundColor);
        if (parsed && parsed.a > 0.05) return parsed;
        cur = cur.parentElement;
      }
      return null;
    }

    const bodyBg = effectiveBg(document.body);
    const mainEl = document.querySelector('.main-content') || document.body;
    const mainBg = effectiveBg(mainEl);

    const vibrantSamples = [];
    const seen = [];
    const pushIfVibrant = (rawColor) => {
      if (!rawColor) return;
      const matches = String(rawColor).match(/rgba?\([^)]+\)/gi) || [];
      for (const token of matches) {
        const rgb = parseRgb(token);
        if (!rgb || rgb.a < 0.2) continue;
        const max = Math.max(rgb.r, rgb.g, rgb.b);
        const min = Math.min(rgb.r, rgb.g, rgb.b);
        const chroma = max - min;
        if (chroma < 40) continue;
        const distinct = seen.every((prev) => {
          const dist = Math.hypot(prev.r - rgb.r, prev.g - rgb.g, prev.b - rgb.b);
          return dist >= 45;
        });
        if (distinct) {
          seen.push(rgb);
          vibrantSamples.push(`rgb(${Math.round(rgb.r)}, ${Math.round(rgb.g)}, ${Math.round(rgb.b)})`);
        }
      }
    };

    const selectors = [
      '.btn-primary',
      '.nav-item',
      '.nav-item.active',
      '.progress-card',
      '.progress-bar-fill',
      '.habit-card',
      '.habit-icon-badge',
      '.chip-streak',
      '.chip-done',
      '.chip-timer',
      '.habit-timer-strip',
      '.kpi-card',
      'svg stop',
      'svg path',
      'svg circle',
      'svg rect',
    ];
    for (const sel of selectors) {
      for (const el of document.querySelectorAll(sel)) {
        const st = window.getComputedStyle(el);
        pushIfVibrant(st.backgroundColor);
        pushIfVibrant(st.backgroundImage);
        pushIfVibrant(st.borderLeftColor);
        pushIfVibrant(st.borderTopColor);
        pushIfVibrant(st.color);
        pushIfVibrant(st.fill);
        pushIfVibrant(st.stroke);
        const stopColor = el.getAttribute('stop-color');
        if (stopColor && stopColor.startsWith('#')) {
          const hex = stopColor.slice(1);
          if (hex.length === 6) {
            const r = parseInt(hex.slice(0, 2), 16);
            const g = parseInt(hex.slice(2, 4), 16);
            const b = parseInt(hex.slice(4, 6), 16);
            pushIfVibrant(`rgb(${r}, ${g}, ${b})`);
          }
        }
      }
    }

    return {
      bodyLuminance: bodyBg ? luminance(bodyBg) : 0,
      mainLuminance: mainBg ? luminance(mainBg) : 0,
      vibrantColors: vibrantSamples,
    };
  });

  assert.ok(
    report.bodyLuminance > 0.75,
    `[${label}] Expected bright body luminance > 0.75, got ${report.bodyLuminance.toFixed(3)}`,
  );
  assert.ok(
    report.mainLuminance > 0.75,
    `[${label}] Expected bright .main-content luminance > 0.75, got ${report.mainLuminance.toFixed(3)}`,
  );
  assert.ok(
    report.vibrantColors.length >= 3,
    `[${label}] Expected >= 3 distinct vibrant accent colors, got ${report.vibrantColors.length}: ${report.vibrantColors.join(', ')}`,
  );
  return report;
}

async function assertNoPurpleOrBluePurple(page, label) {
  const violations = await page.evaluate(() => {
    function parseRgbs(raw) {
      if (!raw) return [];
      const matches = String(raw).match(/rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)/gi) || [];
      return matches
        .map((token) => {
          const m = token.match(/rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)/i);
          if (!m) return null;
          return {
            r: Number(m[1]),
            g: Number(m[2]),
            b: Number(m[3]),
            a: m[4] === undefined ? 1 : Number(m[4]),
            token,
          };
        })
        .filter((c) => c && c.a > 0.08);
    }

    function rgbToHueSat(r, g, b) {
      const rn = r / 255;
      const gn = g / 255;
      const bn = b / 255;
      const max = Math.max(rn, gn, bn);
      const min = Math.min(rn, gn, bn);
      const d = max - min;
      if (d === 0) return { hue: 0, sat: 0, chroma: 0 };
      const l = (max + min) / 2;
      const sat = d / (1 - Math.abs(2 * l - 1));
      let h = 0;
      if (max === rn) h = ((gn - bn) / d) % 6;
      else if (max === gn) h = (bn - rn) / d + 2;
      else h = (rn - gn) / d + 4;
      h = Math.round(h * 60);
      if (h < 0) h += 360;
      return { hue: h, sat, chroma: Math.round(d * 255) };
    }

    const selectors = [
      'body',
      '.studio-backdrop',
      '.app-shell',
      '.btn-primary',
      '.nav-item.active',
      '.habit-liquid-fill',
      '.rail-ring-card svg circle',
      '.crystal-theme-toggle',
    ];
    const hits = [];
    for (const sel of selectors) {
      for (const el of document.querySelectorAll(sel)) {
        const st = window.getComputedStyle(el);
        const props = [
          ['backgroundColor', st.backgroundColor],
          ['backgroundImage', st.backgroundImage],
          ['color', st.color],
          ['borderColor', st.borderColor],
          ['fill', st.fill],
          ['stroke', st.stroke],
        ];
        for (const [prop, val] of props) {
          for (const c of parseRgbs(val)) {
            const { hue, sat, chroma } = rgbToHueSat(c.r, c.g, c.b);
            if (chroma >= 28 && sat > 0.25 && hue >= 225 && hue <= 310) {
              hits.push(`${sel} ${prop}=${c.token} (hue=${hue}, sat=${sat.toFixed(2)}, chroma=${chroma})`);
            }
          }
        }
      }
    }
    return hits;
  });

  assert.equal(
    violations.length,
    0,
    `[${label}] Found forbidden purple/violet/indigo/blue-purple colors:\n - ${violations.join('\n - ')}`,
  );
}

async function assertMascotsAndLayout(page, expectedTestIds, contextLabel, { checkVerticalBounds = true } = {}) {
  const check = await page.evaluate(
    (testIds, checkVert) => {
      const innerWidth = window.innerWidth;
      const innerHeight = window.innerHeight;
      const scrollWidth = document.documentElement.scrollWidth;
      const issues = [];
      const mascots = [];

      if (scrollWidth > innerWidth) {
        issues.push(`Horizontal overflow: scrollWidth=${scrollWidth} > innerWidth=${innerWidth}`);
      }

      const overlapTargets = Array.from(
        document.querySelectorAll(
          'button, a, input, select, textarea, h1, h2, h3, p, label, .habit-title, .habit-quote, .habit-timer-display, .progress-ring-wrap',
        ),
      );

      for (const id of testIds) {
        const el = document.querySelector(`[data-testid="${id}"]`);
        if (!el) {
          issues.push(`Missing mascot element [data-testid="${id}"]`);
          continue;
        }
        const style = window.getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) {
          issues.push(`Mascot [data-testid="${id}"] is hidden`);
          continue;
        }
        const svg = el.tagName.toLowerCase() === 'svg' ? el : el.querySelector('svg');
        if (!svg) {
          issues.push(`Mascot [data-testid="${id}"] has no <svg>`);
          continue;
        }
        const rect = svg.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) {
          issues.push(`Mascot [data-testid="${id}"] <svg> has zero size (${rect.width}x${rect.height})`);
          continue;
        }
        if (rect.left < -1 || rect.right > innerWidth + 1) {
          issues.push(
            `Mascot [data-testid="${id}"] overflows horizontally: [${rect.left.toFixed(1)}, ${rect.right.toFixed(1)}] vs 0..${innerWidth}`,
          );
        }
        if (checkVert && (rect.top < -1 || rect.bottom > innerHeight + 1)) {
          issues.push(
            `Mascot [data-testid="${id}"] overflows vertically: [${rect.top.toFixed(1)}, ${rect.bottom.toFixed(1)}] vs 0..${innerHeight}`,
          );
        }

        const mascotContainerRect = el.getBoundingClientRect();
        for (const target of overlapTargets) {
          if (target === el || el.contains(target) || target.contains(el)) continue;
          const tStyle = window.getComputedStyle(target);
          if (tStyle.display === 'none' || tStyle.visibility === 'hidden' || Number(tStyle.opacity) === 0) {
            continue;
          }
          const tRect = target.getBoundingClientRect();
          if (tRect.width <= 0 || tRect.height <= 0) continue;

          const ix = Math.max(0, Math.min(mascotContainerRect.right, tRect.right) - Math.max(mascotContainerRect.left, tRect.left));
          const iy = Math.max(0, Math.min(mascotContainerRect.bottom, tRect.bottom) - Math.max(mascotContainerRect.top, tRect.top));
          if (ix > 1 && iy > 1) {
            issues.push(
              `Mascot [data-testid="${id}"] overlaps ${target.tagName.toLowerCase()}${target.getAttribute('data-testid') ? `[data-testid="${target.getAttribute('data-testid')}"]` : ''} by ${ix.toFixed(1)}x${iy.toFixed(1)}px`,
            );
          }
        }

        mascots.push({
          id,
          width: Math.round(rect.width),
          height: Math.round(rect.height),
        });
      }

      return { innerWidth, scrollWidth, issues, mascots };
    },
    expectedTestIds,
    checkVerticalBounds,
  );

  assert.equal(
    check.issues.length,
    0,
    `[${contextLabel}] Layout/Mascot check failed:\n - ${check.issues.join('\n - ')}`,
  );
  return check;
}

test('Habit Daily Windows v2 — Full Headless Edge CDP E2E Parity, Motion, Timer, Bright Mascots & Persistence', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'habitdaily-e2e-data-'));
  const backupDir = fs.mkdtempSync(path.join(os.tmpdir(), 'habitdaily-e2e-backup-'));

  fs.rmSync(ARTIFACTS_DIR, { recursive: true, force: true });
  fs.mkdirSync(ARTIFACTS_DIR, { recursive: true });
  console.log(`[e2e] Visual judge screenshots directory: ${ARTIFACTS_DIR}`);

  let server = null;
  let browser = null;

  try {
    server = await startBackendServer(dataDir);

    // Verify /favicon.ico and offline /vendor/motion.min.js + /vendor/gsap.min.js return 200 cleanly
    const faviconRes = await httpFetchText(`${server.baseUrl}/favicon.ico`);
    assert.equal(faviconRes.status, 200, `Expected /favicon.ico to return 200, got ${faviconRes.status}`);
    const motionRes = await httpFetchText(`${server.baseUrl}/vendor/motion.min.js`);
    assert.equal(motionRes.status, 200, `Expected /vendor/motion.min.js to return 200, got ${motionRes.status}`);
    assert.ok(motionRes.body.length > 10000, 'Expected non-empty offline motion.min.js bundle');
    const gsapRes = await httpFetchText(`${server.baseUrl}/vendor/gsap.min.js`);
    assert.equal(gsapRes.status, 200, `Expected /vendor/gsap.min.js to return 200, got ${gsapRes.status}`);
    assert.ok(gsapRes.body.length > 10000, 'Expected non-empty offline gsap.min.js bundle');

    browser = await launchEdgeBrowser();
    const page = await browser.getInitialPage();
    const externalRequests = [];
    page.on('Network.requestWillBeSent', (params) => {
      const url = params.request?.url || '';
      if (!url || url.startsWith(server.baseUrl) || url.startsWith('data:') || url.startsWith('blob:')) return;
      externalRequests.push(url);
    });
    await page.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });

    await page.goto(server.baseUrl);
    await page.waitForSelector('[data-testid="nav-today"]');
    await page.waitForSelector('[data-testid="habit-list"]');
    await page.waitForSelector('[data-testid="mascot-empty"]');

    // 0. Default Neumorphic Soft-Stone Light Theme, Crystal Toggle, Multi-Segment Ring, Zero Purple & Empty Mascot
    await page.waitForFunction(
      () => document.documentElement.getAttribute('data-theme') === 'light',
    );
    await page.waitForFunction(
      () => window.getComputedStyle(document.body).backgroundColor === 'rgb(236, 239, 244)',
    );
    const defaultLightBg = await page.getComputedStyle('body', 'backgroundColor');
    assert.equal(defaultLightBg, 'rgb(236, 239, 244)', 'Default v2.2 Neumorphic Soft-Stone body background should be #ECEFF4');

    const v22VisualAudit = await page.evaluate(() => {
      const shell = document.querySelector('.app-shell');
      const shellShadow = shell ? window.getComputedStyle(shell).boxShadow : '';
      const crystalToggle = document.querySelector('.crystal-theme-toggle');
      const crystalRect = crystalToggle ? crystalToggle.getBoundingClientRect() : null;
      const neuPlus = document.querySelector('.btn-neu-plus');
      const neuPlusShadow = neuPlus ? window.getComputedStyle(neuPlus).boxShadow : '';
      const ringSvg = document.querySelector('.rail-ring-card svg');
      const ringCircles = ringSvg ? ringSvg.querySelectorAll('circle').length : 0;
      return {
        shellShadow,
        hasCrystalToggle: Boolean(crystalRect && crystalRect.width > 0 && crystalRect.height > 0),
        neuPlusShadow,
        hasRingSvg: Boolean(ringSvg),
        ringCircles,
      };
    });
    assert.ok(v22VisualAudit.shellShadow && v22VisualAudit.shellShadow !== 'none', 'Expected neumorphic shadow on .app-shell');
    assert.equal(v22VisualAudit.hasCrystalToggle, true, 'Expected visible .crystal-theme-toggle pill');
    assert.ok(v22VisualAudit.neuPlusShadow && v22VisualAudit.neuPlusShadow !== 'none', 'Expected neumorphic shadow on .btn-neu-plus');
    assert.equal(v22VisualAudit.hasRingSvg, true, 'Expected multi-segment circular progress ring SVG in right rail');
    assert.ok(v22VisualAudit.ringCircles >= 4, `Expected multi-segment ring circles >= 4, got ${v22VisualAudit.ringCircles}`);

    await assertNoPurpleOrBluePurple(page, 'initial-light-neumorphic');
    await assertBrightMulticolorTheme(page, 'initial-empty-today');
    await assertMascotsAndLayout(page, ['mascot-hero', 'mascot-sidebar', 'mascot-empty'], 'desktop-empty-state');
    await page.captureScreenshot(path.join(ARTIFACTS_DIR, 'empty-state.png'));
    assert.equal(externalRequests.length, 0, `Expected 0 external network requests, got: ${externalRequests.join(', ')}`);
    page.assertNoErrors('initial load & empty state');

    // 1. Theme Switching (Light <-> Dark <-> System) with v2 contracts
    await clickAndVerifyMotion(page, '[data-testid="nav-settings"]', 'nav-settings');
    await page.waitForSelector('[data-testid="settings-view"]');
    await assertMascotsAndLayout(page, ['mascot-settings', 'mascot-sidebar'], 'desktop-settings');
    await page.captureScreenshot(path.join(ARTIFACTS_DIR, 'settings.png'));

    await page.selectOption('[data-testid="select-theme"]', 'light');
    await page.waitForFunction(
      () => document.documentElement.getAttribute('data-theme') === 'light',
    );
    await page.waitForFunction(
      () => window.getComputedStyle(document.body).backgroundColor === 'rgb(236, 239, 244)',
    );
    const lightBg = await page.getComputedStyle('body', 'backgroundColor');
    assert.equal(lightBg, 'rgb(236, 239, 244)', 'Light theme body background should be #ECEFF4');

    await clickAndVerifyMotion(page, '[data-testid="btn-theme-toggle"]', 'btn-theme-toggle');
    await page.waitForFunction(
      () => document.documentElement.getAttribute('data-theme') === 'dark',
    );
    await page.waitForFunction(
      () => window.getComputedStyle(document.body).backgroundColor === 'rgb(75, 85, 99)',
    );
    const darkBg = await page.getComputedStyle('body', 'backgroundColor');
    assert.equal(darkBg, 'rgb(75, 85, 99)', 'Dark theme body background should be #4B5563');
    assert.notEqual(darkBg, lightBg);
    await assertNoPurpleOrBluePurple(page, 'dark-slate-mist-settings');

    await page.selectOption('[data-testid="select-theme"]', 'system');
    await page.waitForFunction(
      () => document.documentElement.getAttribute('data-theme') === 'system',
    );

    // Return to bright 'light' theme for v2.2 tests & visual judge captures
    await page.selectOption('[data-testid="select-theme"]', 'light');
    await page.waitForFunction(
      () => document.documentElement.getAttribute('data-theme') === 'light',
    );
    await page.waitForFunction(
      () => window.getComputedStyle(document.body).backgroundColor === 'rgb(236, 239, 244)',
    );

    // 2. Create daily check habit & numeric counter habit (and verify R1 CTA + Modal motion)
    await clickAndVerifyMotion(page, '[data-testid="nav-today"]', 'nav-today');
    await page.waitForSelector('[data-testid="btn-new-habit"]');

    // 2a. Daily check habit with quote, icon, custom color, daily schedule, reminder
    await clickAndVerifyMotion(page, '[data-testid="btn-new-habit"]', 'btn-new-habit CTA', {
      requireCssTransition: true,
    });
    await page.waitForSelector('[data-testid="habit-modal"]');
    await page.fill('[data-testid="input-habit-title"]', 'Morning Meditation');
    await page.fill('[data-testid="input-habit-quote"]', 'Breathe before the day begins');
    await page.click('[data-testid="icon-option-meditation"]');
    await page.click('[data-testid="color-swatch-3"]');
    await page.selectOption('[data-testid="select-schedule-type"]', 'daily');
    await page.selectOption('[data-testid="select-target-type"]', 'check');
    await page.setChecked('[data-testid="toggle-reminder"]', true);
    await page.fill('[data-testid="input-reminder-time"]', '08:30');
    await page.click('[data-testid="btn-save-habit"]');
    await page.waitForFunction(() => !document.querySelector('[data-testid="habit-modal"]'));

    // 2b. Numeric counter habit with custom hex, icon, unit, target count 3, reminder
    await page.click('[data-testid="btn-new-habit"]');
    await page.waitForSelector('[data-testid="habit-modal"]');
    await page.fill('[data-testid="input-habit-title"]', 'Drink Water');
    await page.fill('[data-testid="input-habit-quote"]', 'Hydration fuels focus');
    await page.click('[data-testid="icon-option-water"]');
    await page.fill('[data-testid="input-habit-color"]', '#26C26A');
    await page.selectOption('[data-testid="select-schedule-type"]', 'daily');
    await page.selectOption('[data-testid="select-target-type"]', 'counter');
    await page.waitForSelector('[data-testid="input-target-count"]');
    await page.fill('[data-testid="input-target-count"]', '3');
    await page.fill('[data-testid="input-target-unit"]', 'glasses');
    await page.setChecked('[data-testid="toggle-reminder"]', true);
    await page.fill('[data-testid="input-reminder-time"]', '10:15');
    await page.click('[data-testid="btn-save-habit"]');
    await page.waitForFunction(() => !document.querySelector('[data-testid="habit-modal"]'));

    await page.waitForFunction(
      () => document.querySelectorAll('[data-testid^="habit-card-"]').length === 2,
    );

    const habitIds = await page.evaluate(() => {
      const result = {};
      for (const card of document.querySelectorAll('[data-testid^="habit-card-"]')) {
        const id = card.getAttribute('data-testid').replace('habit-card-', '');
        const text = card.textContent || '';
        if (text.includes('Morning Meditation')) result.checkId = id;
        if (text.includes('Drink Water')) result.counterId = id;
      }
      return result;
    });
    assert.ok(habitIds.checkId, 'Check habit card ID should be rendered');
    assert.ok(habitIds.counterId, 'Counter habit card ID should be rendered');

    const initialProgress = await page.textContent('[data-testid="daily-progress-text"]');
    assert.match(initialProgress, /0\s*\/\s*2\s*\(0%\)/);

    // 3. Daily note creation, 1-click check-in toggle + R1 motion, note preservation & counter +/-
    await page.click(`[data-testid="habit-note-btn-${habitIds.checkId}"]`);
    await page.waitForSelector('[data-testid="note-modal"]');
    await page.fill('[data-testid="input-daily-note"]', 'Felt calm and focused');
    await page.click('[data-testid="btn-save-note"]');
    await page.waitForFunction(() => !document.querySelector('[data-testid="note-modal"]'));

    // Non-timer habit completes in 1 click & triggers rich animation/confetti/ripple
    await clickAndVerifyMotion(
      page,
      `[data-testid="habit-toggle-${habitIds.checkId}"]`,
      'habit-toggle check button',
      { requireCssTransition: true },
    );
    await page.waitForFunction(
      (id) => document.querySelector(`[data-testid="habit-toggle-${id}"]`)?.getAttribute('aria-pressed') === 'true',
      {},
      habitIds.checkId,
    );
    const midProgress = await page.textContent('[data-testid="daily-progress-text"]');
    assert.match(midProgress, /1\s*\/\s*2\s*\(50%\)/);

    // Re-open note modal to verify note was preserved after toggle check-in
    await page.click(`[data-testid="habit-note-btn-${habitIds.checkId}"]`);
    await page.waitForSelector('[data-testid="note-modal"]');
    const preservedNote = await page.evaluate(
      () => document.querySelector('[data-testid="input-daily-note"]')?.value,
    );
    assert.equal(preservedNote, 'Felt calm and focused');
    await page.click('[data-action="close-note-modal"]');
    await page.waitForFunction(() => !document.querySelector('[data-testid="note-modal"]'));

    // Counter + / - operations
    await page.click(`[data-testid="habit-inc-${habitIds.counterId}"]`);
    await page.waitForFunction(
      (id) => (document.querySelector(`[data-testid="habit-count-${id}"]`)?.textContent || '').includes('1 / 3'),
      {},
      habitIds.counterId,
    );
    await page.click(`[data-testid="habit-inc-${habitIds.counterId}"]`);
    await page.waitForFunction(
      (id) => (document.querySelector(`[data-testid="habit-count-${id}"]`)?.textContent || '').includes('2 / 3'),
      {},
      habitIds.counterId,
    );
    await page.click(`[data-testid="habit-dec-${habitIds.counterId}"]`);
    await page.waitForFunction(
      (id) => (document.querySelector(`[data-testid="habit-count-${id}"]`)?.textContent || '').includes('1 / 3'),
      {},
      habitIds.counterId,
    );
    await page.click(`[data-testid="habit-inc-${habitIds.counterId}"]`);
    await page.waitForFunction(
      (id) => (document.querySelector(`[data-testid="habit-count-${id}"]`)?.textContent || '').includes('2 / 3'),
      {},
      habitIds.counterId,
    );
    await page.click(`[data-testid="habit-inc-${habitIds.counterId}"]`);
    await page.waitForFunction(
      (id) => (document.querySelector(`[data-testid="habit-count-${id}"]`)?.textContent || '').includes('3 / 3'),
      {},
      habitIds.counterId,
    );

    await page.waitForFunction(() =>
      /2\s*\/\s*2\s*\(100%\)/.test(document.querySelector('[data-testid="daily-progress-text"]')?.textContent || ''),
    );

    // Capture bright multicolor Today view with completed habits + check mascots & colors
    await assertBrightMulticolorTheme(page, 'today-bright-with-habits');
    await assertMascotsAndLayout(page, ['mascot-hero', 'mascot-sidebar'], 'desktop-today-bright');
    await page.captureScreenshot(path.join(ARTIFACTS_DIR, 'today-bright.png'));

    // Quick filter check with R1 motion verification
    await clickAndVerifyMotion(page, '[data-testid="filter-completed"]', 'filter-completed pill', {
      requireCssTransition: true,
    });
    await page.waitForFunction(
      () => document.querySelectorAll('[data-testid^="habit-card-"]').length === 2,
    );
    await clickAndVerifyMotion(page, '[data-testid="filter-due"]', 'filter-due pill', {
      requireCssTransition: true,
    });

    // 4. Detail Modal: streaks, calendar navigation, backfill yesterday & verify streak=2
    await page.click(`[data-testid="habit-detail-btn-${habitIds.checkId}"]`);
    await page.waitForSelector('[data-testid="detail-modal"]');
    await page.waitForSelector('[data-testid="detail-current-streak"]');

    const currentStreakBefore = await page.textContent('[data-testid="detail-current-streak"]');
    const bestStreakBefore = await page.textContent('[data-testid="detail-best-streak"]');
    assert.match(currentStreakBefore, /1/);
    assert.match(bestStreakBefore, /1/);

    const monthBefore = await page.textContent('.calendar-month-label');
    await page.click('[data-testid="detail-cal-prev"]');
    await page.waitForFunction(
      (prevLabel) => document.querySelector('.calendar-month-label')?.textContent?.trim() !== prevLabel,
      {},
      monthBefore,
    );
    await page.click('[data-testid="detail-cal-next"]');
    await page.waitForFunction(
      (prevLabel) => document.querySelector('.calendar-month-label')?.textContent?.trim() === prevLabel,
      {},
      monthBefore,
    );

    const todayStr = getLocalDateStr();
    const yesterdayStr = addCalendarDays(todayStr, -1);
    if (yesterdayStr.slice(0, 7) !== todayStr.slice(0, 7)) {
      await page.click('[data-testid="detail-cal-prev"]');
      await page.waitForSelector(`[data-testid="detail-cal-day-${yesterdayStr}"]`);
    }

    await page.click(`[data-testid="detail-cal-day-${yesterdayStr}"]`);
    await page.waitForSelector('[data-testid="detail-log-editor"]');
    await page.fill('[data-testid="detail-log-value"]', '1');
    await page.setChecked('[data-testid="detail-log-completed"]', true);
    await page.fill('[data-testid="detail-log-note"]', 'Backfilled yesterday session');
    await page.click('[data-testid="detail-log-save"]');

    await page.waitForFunction(
      () => (document.querySelector('[data-testid="detail-current-streak"]')?.textContent || '').includes('2'),
    );
    const bestStreakAfter = await page.textContent('[data-testid="detail-best-streak"]');
    assert.match(bestStreakAfter, /2/, 'Best streak should update to 2 after yesterday backfill');

    await page.click('[data-testid="detail-close-btn"]');
    await page.waitForFunction(() => !document.querySelector('[data-testid="detail-modal"]'));

    // 5. Insights View: KPIs, multicolor SVG heatmap, trend chart, weekday chart, mascot & screenshot
    await clickAndVerifyMotion(page, '[data-testid="nav-insights"]', 'nav-insights tab');
    await page.waitForSelector('[data-testid="insights-view"]');
    await page.waitForSelector('[data-testid="insights-heatmap"] svg');
    await page.waitForSelector('[data-testid="insights-trend-chart"] svg');
    await page.waitForSelector('[data-testid="insights-weekday-chart"] svg');

    const kpi7 = await page.textContent('[data-testid="insights-kpi-7d"]');
    const kpi30 = await page.textContent('[data-testid="insights-kpi-30d"]');
    const kpiAll = await page.textContent('[data-testid="insights-kpi-all"]');
    assert.match(kpi7, /\d+%/);
    assert.match(kpi30, /\d+%/);
    assert.match(kpiAll, /\d+%/);

    const insightsCheck = await page.evaluate(() => {
      const heatmapRects = document.querySelectorAll('[data-testid="insights-heatmap"] svg rect').length;
      const trendNodes = document.querySelectorAll('[data-testid="insights-trend-chart"] svg *').length;
      const weekdayRects = document.querySelectorAll('[data-testid="insights-weekday-chart"] svg rect').length;
      const leaderboardText = document.querySelector('[data-testid="insights-leaderboard"]')?.textContent || '';
      return { heatmapRects, trendNodes, weekdayRects, leaderboardText };
    });
    assert.ok(insightsCheck.heatmapRects >= 30, `Expected heatmap rects >= 30, got ${insightsCheck.heatmapRects}`);
    assert.ok(insightsCheck.trendNodes > 0, 'Expected trend SVG elements');
    assert.ok(insightsCheck.weekdayRects >= 7, 'Expected 7 weekday bars in SVG');
    assert.ok(insightsCheck.leaderboardText.includes('Morning Meditation'));
    assert.ok(insightsCheck.leaderboardText.includes('Drink Water'));

    await assertBrightMulticolorTheme(page, 'insights-bright');
    await assertMascotsAndLayout(page, ['mascot-insights', 'mascot-sidebar'], 'desktop-insights');
    await page.waitForFunction(
      () => document.querySelectorAll('#toast-container .toast, #toast-container > *').length === 0,
      { timeoutMs: 8000, intervalMs: 100 },
    );
    await sleep(450);
    await page.captureScreenshot(path.join(ARTIFACTS_DIR, 'insights.png'));

    await page.selectOption('[data-testid="insights-habit-filter"]', habitIds.checkId);
    await page.selectOption('[data-testid="insights-range-select"]', '30d');
    await page.waitForSelector('[data-testid="insights-heatmap"] svg');

    // 6. Settings & Backup: Language toggle, JSON export, CSV export, Import merge & replace
    await page.click('[data-testid="nav-settings"]');
    await page.waitForSelector('[data-testid="settings-view"]');

    // Language toggle EN <-> VI
    await page.selectOption('[data-testid="select-language"]', 'vi');
    await page.waitForFunction(
      () => (document.querySelector('[data-testid="nav-today"]')?.textContent || '').includes('Hôm nay'),
    );
    await page.selectOption('[data-testid="select-language"]', 'en');
    await page.waitForFunction(
      () => (document.querySelector('[data-testid="nav-today"]')?.textContent || '').includes('Today'),
    );

    // Export JSON & CSV endpoint verification via links rendered in Settings
    const exportLinks = await page.evaluate(() => ({
      jsonHref: document.querySelector('[data-testid="btn-export-json"]')?.getAttribute('href'),
      csvHref: document.querySelector('[data-testid="btn-export-csv"]')?.getAttribute('href'),
    }));
    assert.equal(exportLinks.jsonHref, '/api/export/json');
    assert.equal(exportLinks.csvHref, '/api/export/csv');

    const jsonRes = await httpFetchText(`${server.baseUrl}${exportLinks.jsonHref}`);
    assert.equal(jsonRes.status, 200);
    const exportedData = JSON.parse(jsonRes.body);
    assert.equal(exportedData.schemaVersion, 1);
    assert.equal(exportedData.habits.length, 2);
    assert.ok(exportedData.logs.length >= 3);

    const csvRes = await httpFetchText(`${server.baseUrl}${exportLinks.csvHref}`);
    assert.equal(csvRes.status, 200);
    assert.match(String(csvRes.headers['content-type']), /text\/csv/i);
    assert.ok(csvRes.body.includes('habit_id,habit_title,log_date,value,target_count,completed,unit,note'));
    assert.ok(csvRes.body.includes('Morning Meditation'));
    assert.ok(csvRes.body.includes('Backfilled yesterday session'));

    const backupFilePath = path.join(backupDir, 'backup.json');
    fs.writeFileSync(backupFilePath, JSON.stringify(exportedData, null, 2), 'utf8');

    // Import JSON (merge) adding a 3rd habit
    const mergePayload = structuredClone(exportedData);
    mergePayload.habits.push({
      id: crypto.randomUUID(),
      title: 'Read 10 Pages',
      quote: 'Daily learning compounds',
      icon: 'book',
      color: '#EA6A4F',
      scheduleType: 'daily',
      scheduleDays: [],
      weeklyTarget: 3,
      targetType: 'check',
      targetCount: 1,
      unit: '',
      reminderEnabled: false,
      reminderTime: null,
      snoozedUntil: null,
      sortOrder: 2,
      archived: false,
      startDate: todayStr,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    const mergeFilePath = path.join(backupDir, 'merge.json');
    fs.writeFileSync(mergeFilePath, JSON.stringify(mergePayload, null, 2), 'utf8');

    await page.selectOption('[data-testid="select-import-mode"]', 'merge');
    await page.setInputFiles('[data-testid="input-import-json"]', mergeFilePath);
    await page.waitForFunction(
      () => (document.querySelector('[data-testid="settings-view"]')?.textContent || '').includes('Imported'),
    );

    await page.click('[data-testid="nav-today"]');
    await page.waitForFunction(
      () => document.querySelectorAll('[data-testid^="habit-card-"]').length === 3,
    );
    const mergedText = await page.textContent('[data-testid="habit-list"]');
    assert.ok(mergedText.includes('Read 10 Pages'), 'Merged habit should appear in Today view');

    // Import JSON (replace) restoring exact 2-habit backup
    await page.click('[data-testid="nav-settings"]');
    await page.waitForSelector('[data-testid="settings-view"]');
    await page.selectOption('[data-testid="select-import-mode"]', 'replace');
    await page.setInputFiles('[data-testid="input-import-json"]', backupFilePath);
    await page.waitForFunction(
      () => (document.querySelector('[data-testid="settings-view"]')?.textContent || '').includes('Imported'),
    );

    await page.click('[data-testid="nav-today"]');
    await page.waitForFunction(
      () => document.querySelectorAll('[data-testid^="habit-card-"]').length === 2,
    );

    // 7. Mini-Widget (/?mode=widget) — bright multicolor, mascot, responsive 360x540 & live DB sync
    const widgetPage = await browser.newPage();
    await widgetPage.setViewport({ width: 360, height: 540, deviceScaleFactor: 1, mobile: false });
    await widgetPage.goto(`${server.baseUrl}/?mode=widget`);
    await widgetPage.waitForSelector('[data-testid="widget-view"]');
    await widgetPage.waitForSelector('[data-testid="widget-open-full"]');
    await widgetPage.waitForFunction(() =>
      /2\s*\/\s*2\s*\(100%\)/.test(
        document.querySelector('[data-testid="widget-progress-text"]')?.textContent || '',
      ),
    );

    await assertBrightMulticolorTheme(widgetPage, 'mini-widget');
    await assertMascotsAndLayout(widgetPage, ['mascot-widget'], 'widget-360x540');
    await sleep(500);
    await widgetPage.waitForFunction(() => {
      const cards = document.querySelectorAll('[data-testid="widget-view"] [data-testid^="habit-card-"], [data-testid="widget-view"] .widget-habit-item');
      return Array.from(cards).every((el) => Number(window.getComputedStyle(el).opacity) >= 0.99);
    }, { timeoutMs: 3000, intervalMs: 50 });
    await widgetPage.captureScreenshot(path.join(ARTIFACTS_DIR, 'widget.png'));

    // Toggle check habit off and back on from widget, verifying shared DB updates
    await widgetPage.click(`[data-testid="habit-toggle-${habitIds.checkId}"]`);
    await widgetPage.waitForFunction(() =>
      /1\s*\/\s*2\s*\(50%\)/.test(
        document.querySelector('[data-testid="widget-progress-text"]')?.textContent || '',
      ),
    );
    await widgetPage.click(`[data-testid="habit-toggle-${habitIds.checkId}"]`);
    await widgetPage.waitForFunction(() =>
      /2\s*\/\s*2\s*\(100%\)/.test(
        document.querySelector('[data-testid="widget-progress-text"]')?.textContent || '',
      ),
    );
    widgetPage.assertNoErrors('mini-widget page');
    await widgetPage.close();

    // 8. R2 Real Countdown Timer E2E Test + R1 Timer Motion + Running Mascot + Mobile Viewport Check
    await page.click('[data-testid="btn-new-habit"]');
    await page.waitForSelector('[data-testid="habit-modal"]');
    await page.fill('[data-testid="input-habit-title"]', 'Focus Sprint');
    await page.fill('[data-testid="input-habit-quote"]', 'Deep work beats distraction');
    await page.click('[data-testid="icon-option-clock"]');
    await page.fill('[data-testid="input-timer-minutes"]', '0');
    await page.fill('[data-testid="input-timer-seconds"]', '3');
    await page.click('[data-testid="btn-save-habit"]');
    await page.waitForFunction(() => !document.querySelector('[data-testid="habit-modal"]'));

    await page.waitForFunction(
      () => document.querySelectorAll('[data-testid^="habit-card-"]').length === 3,
    );

    const timerId = await page.evaluate(() => {
      for (const card of document.querySelectorAll('[data-testid^="habit-card-"]')) {
        if ((card.textContent || '').includes('Focus Sprint')) {
          return card.getAttribute('data-testid').replace('habit-card-', '');
        }
      }
      return null;
    });
    assert.ok(timerId, 'Timed habit card ID should be rendered');

    const initialTimerText = await page.textContent(`[data-testid="habit-timer-display-${timerId}"]`);
    assert.equal(initialTimerText, '00:03', 'Timed habit should initialize display at 00:03');

    // Start timer -> verify R1 motion, tick down, pause, resume, reset
    await clickAndVerifyMotion(
      page,
      `[data-testid="habit-timer-start-${timerId}"]`,
      'habit-timer-start button',
      { requireCssTransition: true },
    );
    await page.waitForSelector(`[data-testid="habit-timer-pause-${timerId}"]`);
    await page.waitForSelector(`[data-testid="mascot-timer-${timerId}"]`);

    // Wait for real countdown tick below 00:03 AND verify left-to-right .habit-liquid-fill scaleX progresses
    const readLiquidFillScaleX = (id) =>
      page.evaluate((habitId) => {
        const el =
          document.querySelector(`[data-testid="habit-liquid-fill-${habitId}"]`) ||
          document.querySelector(`[data-testid="habit-card-${habitId}"] .habit-liquid-fill`);
        if (!el) return null;
        const tr = window.getComputedStyle(el).transform;
        if (!tr || tr === 'none') return 0;
        const m = tr.match(/matrix\(([^,]+),/);
        return m ? Number(m[1]) : 0;
      }, id);

    await page.waitForFunction(
      (id) => {
        const text = document.querySelector(`[data-testid="habit-timer-display-${id}"]`)?.textContent?.trim();
        return text && text !== '00:03';
      },
      { timeoutMs: 4000, intervalMs: 50 },
      timerId,
    );
    const fillScale1 = await readLiquidFillScaleX(timerId);
    assert.ok(fillScale1 !== null && fillScale1 > 0 && fillScale1 < 1, `Expected .habit-liquid-fill scaleX in (0, 1) while running, got ${fillScale1}`);
    await sleep(350);
    const fillScale2 = await readLiquidFillScaleX(timerId);
    assert.ok(fillScale2 !== null && fillScale2 > fillScale1, `Expected .habit-liquid-fill scaleX to advance smoothly (${fillScale1} -> ${fillScale2})`);

    // Pause and verify timer + liquid fill freeze cleanly
    await clickAndVerifyMotion(
      page,
      `[data-testid="habit-timer-pause-${timerId}"]`,
      'habit-timer-pause button',
    );
    await page.waitForSelector(`[data-testid="habit-timer-resume-${timerId}"]`);
    const pausedDisplay = await page.textContent(`[data-testid="habit-timer-display-${timerId}"]`);
    const pausedFillScale = await readLiquidFillScaleX(timerId);
    await sleep(650);
    const pausedDisplayAfter = await page.textContent(`[data-testid="habit-timer-display-${timerId}"]`);
    const pausedFillScaleAfter = await readLiquidFillScaleX(timerId);
    assert.equal(pausedDisplayAfter, pausedDisplay, 'Paused timer display should not tick down');
    assert.ok(
      Math.abs((pausedFillScaleAfter ?? 0) - (pausedFillScale ?? 0)) < 0.02,
      `Paused liquid fill should freeze (${pausedFillScale} vs ${pausedFillScaleAfter})`,
    );

    // Resume, then Reset to get a clean 3s run for running screenshot & completion
    await clickAndVerifyMotion(
      page,
      `[data-testid="habit-timer-resume-${timerId}"]`,
      'habit-timer-resume button',
    );
    await page.waitForSelector(`[data-testid="habit-timer-pause-${timerId}"]`);
    await page.click(`[data-testid="habit-timer-reset-${timerId}"]`);
    await page.waitForSelector(`[data-testid="habit-timer-start-${timerId}"]`);
    const resetDisplay = await page.textContent(`[data-testid="habit-timer-display-${timerId}"]`);
    assert.equal(resetDisplay, '00:03', 'Reset timer display should return to 00:03');

    // Start full 3s countdown, wait ~1.1s so liquid fill bar is clearly visible mid-progress, capture timer-running.png
    await page.click(`[data-testid="habit-timer-start-${timerId}"]`);
    await page.waitForSelector(`[data-testid="mascot-timer-${timerId}"]`);
    await sleep(1100);
    await assertNoPurpleOrBluePurple(page, 'timer-running-light');
    await assertMascotsAndLayout(
      page,
      ['mascot-hero', 'mascot-sidebar', `mascot-timer-${timerId}`],
      'desktop-timer-running',
    );
    await page.captureScreenshot(path.join(ARTIFACTS_DIR, 'timer-running.png'));

    // Check narrow mobile viewport (390x844) responsiveness while habits & timer are rendered
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await assertMascotsAndLayout(page, ['mascot-hero', 'mascot-sidebar'], 'mobile-390x844', {
      checkVerticalBounds: false,
    });
    await page.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });

    // Wait for timer to finish at 00:00 and auto-complete the habit
    await page.waitForFunction(
      (id) => document.querySelector(`[data-testid="habit-toggle-${id}"]`)?.getAttribute('aria-pressed') === 'true',
      { timeoutMs: 8000, intervalMs: 60 },
      timerId,
    );
    const timerCardCompleted = await page.evaluate((id) =>
      document.querySelector(`[data-testid="habit-card-${id}"]`)?.classList.contains('completed'),
      timerId,
    );
    assert.equal(timerCardCompleted, true, 'Timed habit card should gain .completed class on auto-completion');

    await page.waitForFunction(() =>
      /3\s*\/\s*3\s*\(100%\)/.test(document.querySelector('[data-testid="daily-progress-text"]')?.textContent || ''),
    );
    await page.waitForSelector('[data-testid="mascot-celebration"]');
    await assertMascotsAndLayout(page, ['mascot-hero', 'mascot-sidebar', 'mascot-celebration'], 'celebration-banner');
    const celebrationOverlapIssues = await page.evaluate(() => {
      const banner = document.querySelector('#celebration-slot .celebration-banner, .celebration-banner');
      if (!banner) return ['Missing .celebration-banner'];
      const bRect = banner.getBoundingClientRect();
      const issues = [];
      for (const target of document.querySelectorAll('button, a, input, select, textarea, h1, h2, h3, .progress-card, .habit-card')) {
        if (target === banner || banner.contains(target) || target.contains(banner)) continue;
        const st = window.getComputedStyle(target);
        if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) continue;
        const tRect = target.getBoundingClientRect();
        if (tRect.width <= 0 || tRect.height <= 0) continue;
        const ix = Math.max(0, Math.min(bRect.right, tRect.right) - Math.max(bRect.left, tRect.left));
        const iy = Math.max(0, Math.min(bRect.bottom, tRect.bottom) - Math.max(bRect.top, tRect.top));
        if (ix > 1 && iy > 1) {
          issues.push(`Celebration banner overlaps ${target.tagName.toLowerCase()}.${target.className} by ${ix.toFixed(1)}x${iy.toFixed(1)}px`);
        }
      }
      return issues;
    });
    assert.equal(celebrationOverlapIssues.length, 0, celebrationOverlapIssues.join('; '));

    // Switch back to Dark theme before restart to verify Dark theme + timed completion SQLite persistence
    await page.click('[data-testid="nav-settings"]');
    await page.waitForSelector('[data-testid="settings-view"]');
    await page.selectOption('[data-testid="select-theme"]', 'dark');
    await page.waitForFunction(
      () => document.documentElement.getAttribute('data-theme') === 'dark',
    );
    await page.waitForFunction(
      () => window.getComputedStyle(document.body).backgroundColor === 'rgb(75, 85, 99)',
    );

    assert.equal(externalRequests.length, 0, `Expected 0 external network requests across session, got: ${externalRequests.join(', ')}`);
    page.assertNoErrors('main page before restart');

    // 9. Full Server & Browser Restart Persistence against the SAME --data-dir
    await browser.close();
    browser = null;
    await server.stop();
    server = null;

    server = await startBackendServer(dataDir);
    browser = await launchEdgeBrowser();
    const freshPage = await browser.getInitialPage();
    await freshPage.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
    await freshPage.goto(server.baseUrl);
    await freshPage.waitForSelector('[data-testid="habit-list"]');

    // Verify Dark theme persisted in SQLite (fresh Edge profile has empty localStorage)
    await freshPage.waitForFunction(
      () => document.documentElement.getAttribute('data-theme') === 'dark',
    );
    await freshPage.waitForFunction(
      () => window.getComputedStyle(document.body).backgroundColor === 'rgb(75, 85, 99)',
    );

    // Verify all 3 habits, timed completion, counts, streaks, and notes persisted
    await freshPage.waitForFunction(
      () => document.querySelectorAll('[data-testid^="habit-card-"]').length === 3,
    );
    await sleep(450);
    await assertNoPurpleOrBluePurple(freshPage, 'dark-slate-mist-today');
    await freshPage.captureScreenshot(path.join(ARTIFACTS_DIR, 'dark-liquid-glass.png'));
    const persistedProgress = await freshPage.textContent('[data-testid="daily-progress-text"]');
    assert.match(persistedProgress, /3\s*\/\s*3\s*\(100%\)/);

    const persistedTimerPressed = await freshPage.evaluate(
      (id) => document.querySelector(`[data-testid="habit-toggle-${id}"]`)?.getAttribute('aria-pressed'),
      timerId,
    );
    assert.equal(persistedTimerPressed, 'true', 'Auto-completed timed habit should persist in SQLite across restart');

    const persistedCounterText = await freshPage.textContent(`[data-testid="habit-count-${habitIds.counterId}"]`);
    assert.ok(persistedCounterText.includes('3 / 3 glasses'));

    const persistedCheckStreak = await freshPage.textContent(`[data-testid="habit-streak-${habitIds.checkId}"]`);
    assert.match(persistedCheckStreak, /2/);

    await freshPage.click(`[data-testid="habit-note-btn-${habitIds.checkId}"]`);
    await freshPage.waitForSelector('[data-testid="note-modal"]');
    const persistedNote = await freshPage.evaluate(
      () => document.querySelector('[data-testid="input-daily-note"]')?.value,
    );
    assert.equal(persistedNote, 'Felt calm and focused');
    await freshPage.click('[data-action="close-note-modal"]');

    await freshPage.click(`[data-testid="habit-detail-btn-${habitIds.checkId}"]`);
    await freshPage.waitForSelector('[data-testid="detail-modal"]');
    const persistedDetailCurrent = await freshPage.textContent('[data-testid="detail-current-streak"]');
    const persistedDetailBest = await freshPage.textContent('[data-testid="detail-best-streak"]');
    assert.match(persistedDetailCurrent, /2/);
    assert.match(persistedDetailBest, /2/);

    freshPage.assertNoErrors('fresh page after restart');
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
    if (server) {
      await server.stop().catch(() => {});
    }
    await removeDirWithRetry(backupDir).catch(() => {});
    await removeDirWithRetry(dataDir).catch(() => {});
  }
});
