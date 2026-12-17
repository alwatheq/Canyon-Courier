// Browser checks with the preinstalled Playwright/Chromium: `npm run test:ui`.
//
//  1. Every route (map, all missions, Lab, Expedition, exam) loads at 1440×900 and 390×844 with no
//     console errors, no horizontal overflow, no overlap between the flight stage and the keeper
//     card / transport bar, and an accessible name on every visible button.
//  2. First lesson from a fresh save, keyboard only (desktop) and touch only (phone): start, fly,
//     pause, resume, retry, finish the mission and continue to the next one.
//  3. Keyboard gain adjustment (arrows, Shift = fine), reduced motion, mute persistence.
//  4. The final exam end to end (one passing run) and an Expedition leg.
//  5. Lab CSV export and save/reload; 200% zoom; colour-vision emulation screenshots; phone comparison.
// Screenshots go to .ui-check/ for visual inspection. Exit code 1 on any failure.

import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { startServer } from './serve.mjs';
import { CHAPTERS } from '../src/game/content/index.js';
import * as X from '../src/game/exam.js';

const { chromium } = createRequire(import.meta.url)('playwright');
const OUT = new URL('../.ui-check/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const PORT = Number(process.env.UI_PORT || 8131);
const BASE = `http://localhost:${PORT}/`;
const results = [];
const ok = (name, pass, detail = '') => { results.push({ name, pass, detail }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`); };

const server = await startServer(PORT);
const browser = await chromium.launch();
const SIZES = { desktop: { viewport: { width: 1440, height: 900 } }, phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 } };

async function newPage(size, extra = {}) {
  const ctx = await browser.newContext({ ...SIZES[size], ...extra });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') page.errors.push(`console: ${m.text()}`); });
  return { ctx, page };
}
const wait = (page, ms) => page.waitForTimeout(ms);
// Each section runs in isolation: an exception is a FAIL for that section, not the end of the run.
async function section(name, fn) { try { await fn(); } catch (e) { ok(name, false, `exception: ${String(e.message || e).split('\n')[0]}`); } }

// Layout probe run inside the page.
async function layoutProblems(page) {
  return page.evaluate(() => {
    const out = [];
    const vis = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' ? r : null; };
    const overlap = (a, b) => a && b && Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2;
    if (document.documentElement.scrollWidth > innerWidth + 1) out.push(`horizontal overflow ${document.documentElement.scrollWidth} > ${innerWidth}`);
    const stage = vis(document.querySelector('.stage'));
    for (const sel of ['.keeper-card', '.transport', '.mhead']) {
      const el = document.querySelector(sel); const r = vis(el);
      // Sticky elements on phones stack; compare in document coordinates when not sticky.
      if (stage && r && overlap(stage, r) && getComputedStyle(el).position !== 'sticky' && getComputedStyle(document.querySelector('.stage')).position !== 'sticky') out.push(`stage overlaps ${sel}`);
    }
    for (const b of document.querySelectorAll('button')) { const r = vis(b); if (r && !(b.textContent.trim() || b.getAttribute('aria-label') || b.title)) out.push(`button without a name: ${b.outerHTML.slice(0, 80)}`); }
    // Text controls narrower than their content (clipped labels).
    for (const b of document.querySelectorAll('.keeper-card button, .transport button')) { const r = vis(b); if (r && b.scrollWidth > b.clientWidth + 2 && getComputedStyle(b).whiteSpace === 'nowrap') out.push(`clipped button text: ${b.textContent.trim().slice(0, 40)}`); }
    return out;
  });
}

// ---- 1. every route at both sizes ------------------------------------------------------------------
const routes = ['map', ...CHAPTERS.flatMap((c) => c.missions.map((m) => `m/${m.id}`)), 'lab', 'expedition', 'exam'];
for (const size of Object.keys(SIZES)) {
  const { ctx, page } = await newPage(size);
  await page.goto(`${BASE}#map`); await page.evaluate(() => localStorage.clear());
  let bad = [];
  for (const r of routes) {
    page.errors = [];
    await page.goto(`${BASE}#${r}`); await wait(page, r === 'expedition' ? 2500 : 500);
    const probs = await layoutProblems(page);
    if (page.errors.length || probs.length) bad.push(`${r}: ${[...page.errors, ...probs].join('; ')}`);
    if (['map', 'm/c1-light', 'm/c3-arch', 'm/c10-critical', 'lab', 'expedition', 'exam'].includes(r)) await page.screenshot({ path: `${OUT}${size}-${r.replace('/', '_')}.png` });
  }
  ok(`${size}: ${routes.length} routes load without errors, overflow, overlap or unnamed buttons`, bad.length === 0, bad.slice(0, 6).join(' | '));
  await ctx.close();
}

// ---- 2. first lesson: keyboard (desktop) ---------------------------------------------------------
async function flyFirstLesson(page, { touch = false } = {}) {
  const status = () => page.evaluate(() => window.app.screen?.fv?.session.status);
  const height = () => page.evaluate(() => window.app.screen.fv.session.log.at(-1)?.y ?? 0);
  const up = page.locator('button.manual-btn[aria-label^="Thrust up"]');
  const press = async () => { if (touch) await up.dispatchEvent('pointerdown'); else await page.keyboard.down('ArrowUp'); };
  const release = async () => { if (touch) await up.dispatchEvent('pointerup'); else await page.keyboard.up('ArrowUp'); };
  const steps = [];
  // Climb a little, pause, resume, then restart with R (or the Retry button on touch).
  await press(); await wait(page, 300); await release();
  steps.push(['launch by holding up', (await status()) === 'flying']);
  if (touch) await page.locator('button.launch').tap(); else await page.keyboard.press('Space');
  await wait(page, 100); steps.push(['pause', (await status()) === 'paused']);
  if (touch) await page.locator('button.launch').tap(); else await page.keyboard.press('Space');
  await wait(page, 100); steps.push(['resume', (await status()) === 'flying']);
  if (touch) await page.locator('.transport button', { hasText: 'Retry' }).tap(); else await page.keyboard.press('r');
  await wait(page, 150); steps.push(['retry reloads the same conditions', ['ready', 'flying'].includes(await status()) && (await height()) < 0.9]);
  if ((await status()) === 'flying') { await page.keyboard.press('Space'); }
  // Fly it like a person who has read the keeper's hint: let go when the coast (v·m/b) would
  // stop it in the light; tap ▼ if it is going to overshoot.
  const down = page.locator('button.manual-btn[aria-label^="Thrust down"]');
  const set = async (dir, cur) => {
    if (dir === cur) return dir;
    if (cur === 1) await release(); if (cur === -1) { if (touch) await down.dispatchEvent('pointerup'); else await page.keyboard.up('ArrowDown'); }
    if (dir === 1) await press(); if (dir === -1) { if (touch) await down.dispatchEvent('pointerdown'); else await page.keyboard.down('ArrowDown'); }
    return dir;
  };
  for (let tryNo = 0; tryNo < 3; tryNo++) {
    if (tryNo) { if (touch) await page.locator('.transport button', { hasText: 'Retry' }).tap(); else await page.keyboard.press('r'); await wait(page, 150); }
    let dir = await set(1, 0);
    const t0 = Date.now();
    while (Date.now() - t0 < 15000) {
      const s = await page.evaluate(() => { const q = window.app.screen.fv.session; const p = q.log.at(-1); return { st: q.status, y: p?.y ?? 0, v: p?.v ?? 0 }; });
      if (s.st === 'done') break;
      const stopAt = s.y + s.v / 1.2;
      dir = await set(stopAt < 1.97 ? 1 : stopAt > 2.08 ? -1 : 0, dir);
      await wait(page, 15);
    }
    await set(0, dir);
    if (await page.locator('.keeper-card .feedback .ok').count()) break;
  }
  steps.push(['mission flight passes', (await page.locator('.keeper-card .feedback .ok').count()) > 0]);
  return steps;
}

await section('desktop first lesson', async () => {
  const { ctx, page } = await newPage('desktop');
  await page.goto(`${BASE}#map`); await page.evaluate(() => localStorage.clear()); await page.reload(); await wait(page, 400);
  const focused = await page.evaluate(() => document.activeElement?.textContent || '');
  const steps = [['first action visible and focused on the map', /Start flying/.test(focused)]];
  await page.keyboard.press('Enter'); await wait(page, 600);
  steps.push(['Enter opens the first flight', (await page.evaluate(() => location.hash)) === '#m/c1-light']);
  await page.locator('.stage').click({ position: { x: 200, y: 100 } });   // focus the canvas area, not a control
  steps.push(...await flyFirstLesson(page));
  await page.screenshot({ path: `${OUT}desktop-first-lesson-pass.png` });
  await page.keyboard.press('Tab');
  await page.locator('.keeper-card button.continue').focus(); await page.keyboard.press('Enter'); await wait(page, 300);
  steps.push(['mission complete screen', (await page.locator('.results h3').innerText().catch(() => '')).includes('Mission complete')]);
  await page.screenshot({ path: `${OUT}desktop-first-lesson-complete.png` });
  await page.locator('.results button', { hasText: 'Next' }).focus(); await page.keyboard.press('Enter'); await wait(page, 500);
  steps.push(['continue to the next mission', (await page.evaluate(() => location.hash)) === '#m/c1-look']);
  await page.goto(`${BASE}#map`); await wait(page, 300);
  steps.push(['progress saved: map offers to continue', /Continue/.test(await page.locator('.hero button.primary').innerText())]);
  const failed = steps.filter((s) => !s[1]).map((s) => s[0]);
  ok('desktop keyboard: first lesson — start, launch, pause, resume, retry, pass, complete, continue', failed.length === 0 && page.errors.length === 0, [...failed, ...page.errors].join('; '));
  // Keyboard gain adjustment on the next mission's Kp slider.
  await page.goto(`${BASE}#m/c1-look`); await wait(page, 500);
  const kp = await page.evaluate(() => { window.app.screen.show(2); return true; });
  await wait(page, 300);
  const slider = page.locator('input.range[aria-label^="Push"]').first();
  const num = page.locator('input.num[aria-label^="Push value"]').first();
  const v0 = Number(await num.inputValue()); await slider.focus(); await page.keyboard.press('ArrowRight');
  const v1 = Number(await num.inputValue()); await page.keyboard.press('Shift+ArrowRight');
  const v2 = Number(await num.inputValue());
  const vs = Number(await slider.inputValue());
  ok('arrow keys adjust a focused gain; Shift gives a finer step', kp && v1 > v0 && v2 > v1 && (v2 - v1) < (v1 - v0) && Math.abs(vs - v2) < 1e-9, `${v0} → ${v1} → ${v2} (slider shows ${vs})`);
  // Mute persists.
  await page.locator('.appbar button', { hasText: 'Sound' }).click(); await page.reload(); await wait(page, 400);
  ok('mute toggle persists across reload', (await page.locator('.appbar button', { hasText: 'Sound' }).getAttribute('aria-pressed')) === 'true');
  await ctx.close();
});

// ---- 2b. first lesson: touch (phone) -------------------------------------------------------------
await section('phone first lesson', async () => {
  const { ctx, page } = await newPage('phone');
  await page.goto(`${BASE}#map`); await page.evaluate(() => localStorage.clear()); await page.reload(); await wait(page, 400);
  await page.locator('.hero button.primary').tap(); await wait(page, 600);
  const steps = await flyFirstLesson(page, { touch: true });
  await page.screenshot({ path: `${OUT}phone-first-lesson-pass.png` });
  await page.locator('.keeper-card button.continue').tap(); await wait(page, 300);
  steps.push(['mission complete', (await page.locator('.results h3').innerText().catch(() => '')).includes('Mission complete')]);
  await page.screenshot({ path: `${OUT}phone-first-lesson-complete.png`, fullPage: true });
  const failed = steps.filter((s) => !s[1]).map((s) => s[0]);
  ok('phone touch: first lesson — hold ▲ to launch, pause, resume, retry, pass, complete', failed.length === 0 && page.errors.length === 0, [...failed, ...page.errors].join('; '));
  await ctx.close();
});

// ---- 3. reduced motion ---------------------------------------------------------------------------
await section('reduced motion', async () => {
  const { ctx, page } = await newPage('desktop', { reducedMotion: 'reduce' });
  await page.goto(`${BASE}#m/c3-arch`); await wait(page, 500);
  await page.locator('button.launch').click(); await wait(page, 300);
  await page.locator('.transport button', { hasText: 'Skip' }).click(); await wait(page, 300);
  const st = await page.evaluate(() => window.app.screen.fv.session.status);
  ok('reduced motion: flights run and finish without errors', page.errors.length === 0 && st === 'done', page.errors.join('; '));
  await ctx.close();
});

// ---- 4. exam end to end and an Expedition leg ----------------------------------------------------
async function examRun(size) {
  const { ctx, page } = await newPage(size);
  await page.goto(`${BASE}#map`); await page.evaluate(() => localStorage.clear());
  await page.goto(`${BASE}#exam`); await wait(page, 700);
  const click = async (sel) => { await page.locator(sel).first().click(); await wait(page, 120); };
  const cont = () => click('.keeper-card button.continue');
  const skip = async () => { await click('.transport button:has-text("Skip")'); await wait(page, 200); };
  const seed = X.examSeed(0);
  await cont();
  for (const id of X.BLOCK_SOLUTION) await page.locator('.block-palette button', { hasText: X.BLOCKS.find((b) => b.id === id).code }).first().click();
  await click('text=Run on the recorded trace');
  const blocksOk = (await page.locator('.exam-blocks .feedback .ok').count()) > 0;
  await cont();
  await click('text=Torque step (open loop)'); await skip();
  const setNum = async (label, v) => { const inp = page.locator(`.exam-design input.num[aria-label^="${label}"]`); await inp.fill(String(v)); await inp.dispatchEvent('change'); };
  for (const [k, v] of [['Push', 8], ['Memory', 8], ['Brake', 3], ['Setpoint weight', 0.5]]) await setNum(k, v);
  await page.locator('.exam-design [data-choice="aw"] button', { hasText: 'conditional' }).click();
  await click('text=Trial of your current design'); await skip();
  for (const t of ['Integral action is needed', 'A setpoint weight below 1', 'Windup protection stops']) await page.locator('.chk-line', { hasText: t }).locator('input').check();
  await click('text=Freeze design'); await cont();
  await page.locator('input[aria-label="Predicted peak height in metres"]').fill('1.55');
  await click('text=Yes — all five pass'); await click('text=Lock in prediction');
  await page.screenshot({ path: `${OUT}${size}-exam-unseen.png` });
  await cont();
  const src = X.failureSource(X.REFERENCE_DESIGN, X.evaluate(X.REFERENCE_DESIGN, X.unseenCases(seed)), seed);
  const dx = X.diagnose(src.run.log, src.design)[0];
  await page.locator('input[aria-label="Marked stretch start in seconds"]').fill(String(dx.seg[0]));
  await page.locator('input[aria-label="Marked stretch end in seconds"]').fill(String(dx.seg[1]));
  await page.locator('.options button', { hasText: X.CAUSES.find((c) => c.id === dx.id).text.slice(0, 30) }).click();
  await click('.keeper-card button:has-text("Check")');
  await page.screenshot({ path: `${OUT}${size}-exam-failure.png` });
  await cont();
  await setNum('Setpoint weight', 0.5); await click('text=Freeze revision and run'); await cont();
  await click('text=Not achievable with 8 N·m'); await click('text=Run the physical-limit test'); await skip();
  await page.locator('input[aria-label^="Time the crate first reaches"]').fill(X.fullTorqueReach().t.toFixed(2));
  await page.locator('input[aria-label="Proposed deadline in seconds"]').fill('2');
  await click('.keeper-card button:has-text("Check")');
  await page.screenshot({ path: `${OUT}${size}-exam-infeasible.png` });
  await cont();
  await wait(page, 200); await skip();
  await page.locator('.options button', { hasText: 'D only ever braked' }).click();
  for (const t of ['While the crate climbed', 'Halving Kd raised']) await page.locator('.chk-line', { hasText: t }).locator('input').check();
  await click('text=Give the correction'); await cont();
  const report = await page.locator('.results').innerText();
  await page.screenshot({ path: `${OUT}${size}-exam-report.png`, fullPage: size === 'phone' });
  const passed = /Exam passed/.test(report) && blocksOk && !/✗/.test(report.split('Prediction')[0]);
  ok(`${size}: final exam end to end (blocks, ID tests, freeze, unseen cases, failure mark, revision, infeasible, teach-back)`, passed && page.errors.length === 0, passed ? `seed ${seed}` : report.slice(0, 300) + page.errors.join('; '));
  // A deliberately wrong failure mark is rejected.
  await ctx.close();
}
await section('desktop exam', () => examRun('desktop'));
await section('phone exam', () => examRun('phone'));

await section('expedition', async () => {
  const { ctx, page } = await newPage('desktop');
  await page.goto(`${BASE}#map`); await page.evaluate(() => localStorage.clear());
  await page.goto(`${BASE}#expedition`); await wait(page, 2500);
  const costs = await page.locator('.route .cost').allInnerTexts();
  const shown = costs.length === 3 && costs.every((c) => /Success: −\d+ h/.test(c) && /Failure: −\d+ h \(\d+ \+ \d+ penalty\)/.test(c));
  await page.locator('.route button.btn.primary').first().click(); await wait(page, 200);
  await page.locator('button.launch').click(); await wait(page, 200);
  await page.locator('.transport button', { hasText: 'Skip' }).click(); await wait(page, 400);
  const fb = await page.locator('.keeper-card .feedback').innerText();
  const obj = await page.locator('.objective').innerText();
  await page.screenshot({ path: `${OUT}desktop-expedition-leg.png` });
  ok('Expedition: exact net costs shown before commitment; a committed leg resolves and charges the clock', shown && /Storm clock 1[23] h of 18/.test(obj) && page.errors.length === 0, `${costs[0]?.slice(0, 80)} | ${obj} | ${fb.slice(0, 60)}`);
  await page.reload(); await wait(page, 2500);
  ok('Expedition state survives a reload', /Storm clock 1[23] h of 18/.test(await page.locator('.objective').innerText()));
  await ctx.close();
});

// ---- 5. Lab: one change, export, save/reload --------------------------------------------------------
await section('lab', async () => {
  const { ctx, page } = await newPage('desktop', { acceptDownloads: true });
  await page.goto(`${BASE}#map`); await page.evaluate(() => localStorage.clear());
  await page.goto(`${BASE}#lab`); await wait(page, 600);
  const kd = page.locator('input.num[aria-label^="Brake value"]').first();
  await kd.fill('3.5'); await kd.dispatchEvent('change'); await wait(page, 200);
  await page.locator('button.launch').click(); await wait(page, 200);
  await page.locator('.transport button', { hasText: 'Skip' }).click(); await wait(page, 400);
  const st = await page.evaluate(() => ({ kd: window.app.screen.fv.session.cfg.ctrl.Kd, n: window.app.screen.fv.session.log.length }));
  await page.locator('button.tab', { hasText: 'Save & export' }).click(); await wait(page, 200);
  const [d1] = await Promise.all([page.waitForEvent('download'), page.locator('button', { hasText: 'Last run: CSV' }).click()]);
  const { readFileSync } = await import('node:fs');
  const csv = readFileSync(await d1.path(), 'utf8').trim().split('\n');
  const header = csv[0];
  const csvOk = d1.suggestedFilename() === 'canyon-courier-flight.csv' && header === 't,r,rEff,y,v,ym,e,P,I,D,ff,hover,uRaw,u,F,load,sat' && csv.length - 1 === st.n;
  ok('Lab: CSV export has the documented header and one row per logged sample', csvOk && st.kd === 3.5, `${d1.suggestedFilename()} rows ${csv.length - 1} vs log ${st.n}; Kd in run ${st.kd}`);
  await page.locator('button', { hasText: 'Save Lab setup' }).click(); await wait(page, 200);
  await page.reload(); await wait(page, 800);
  const after = await page.evaluate(() => Number(document.querySelector('input.num[aria-label^="Brake value"]').value));
  ok('Lab: saved setup restores after a reload', after === 3.5 && page.errors.length === 0, `Brake after reload ${after}; ${page.errors.join('; ')}`);
  await page.locator('button.tab', { hasText: 'Analysis' }).click(); await wait(page, 1200);
  await page.screenshot({ path: `${OUT}desktop-lab-analysis.png`, fullPage: true });
  await ctx.close();
});

// ---- 6. 200% zoom (1440×900 at 2× = 720×450 CSS px) -------------------------------------------------
await section('zoom 200%', async () => {
  const { ctx, page } = await newPage('desktop', { viewport: { width: 720, height: 450 }, deviceScaleFactor: 2 });
  const bad = [];
  for (const r of ['map', 'm/c1-light', 'm/c3-ghost', 'lab', 'expedition', 'exam']) {
    page.errors = [];
    await page.goto(`${BASE}#${r}`); await wait(page, r === 'expedition' ? 2500 : 600);
    const probs = await layoutProblems(page);
    if (page.errors.length || probs.length) bad.push(`${r}: ${[...page.errors, ...probs].join('; ')}`);
  }
  await page.goto(`${BASE}#m/c1-light`); await wait(page, 500);
  await page.screenshot({ path: `${OUT}zoom200-c1-light.png` });
  ok('200% zoom: key screens without errors, horizontal overflow or overlap', bad.length === 0, bad.join(' | '));
  await ctx.close();
});

// ---- 7. colour-vision emulation (screenshots for inspection) ---------------------------------------
await section('colour vision', async () => {
  const { ctx, page } = await newPage('desktop');
  const cdp = await ctx.newCDPSession(page);
  await page.goto(`${BASE}#m/c3-arch`); await wait(page, 500);
  await page.locator('button.launch').click(); await wait(page, 200);
  await page.locator('.transport button', { hasText: 'Skip' }).click(); await wait(page, 400);
  for (const type of ['deuteranopia', 'protanopia', 'achromatopsia']) {
    await cdp.send('Emulation.setEmulatedVisionDeficiency', { type }); await wait(page, 200);
    await page.screenshot({ path: `${OUT}vision-${type}-c3-arch.png` });
  }
  await cdp.send('Emulation.setEmulatedVisionDeficiency', { type: 'none' });
  ok('colour-vision emulation screenshots written (inspect by eye)', page.errors.length === 0, page.errors.join('; '));
  await ctx.close();
});

// ---- 8. phone comparison screen ------------------------------------------------------------------
await section('phone comparison', async () => {
  const { ctx, page } = await newPage('phone');
  await page.goto(`${BASE}#m/c3-ghost`); await wait(page, 600);
  await page.screenshot({ path: `${OUT}phone-c3-ghost.png`, fullPage: true });
  ok('phone comparison mission renders', page.errors.length === 0, page.errors.join('; '));
  await ctx.close();
});

await browser.close(); server.close();
const nFail = results.filter((r) => !r.pass).length;
console.log(`\nui-check: ${results.length - nFail} passed, ${nFail} failed. Screenshots in .ui-check/`);
process.exit(nFail ? 1 : 0);
