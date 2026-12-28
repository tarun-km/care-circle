// Drives the real app in Chrome and takes the README screenshots.
// Once: npm install --no-save playwright-core axe-core     Then: node tools/browser-check.mjs
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { chromium } from 'playwright-core';
import { createApp } from '../server.mjs';

const axe = await readFile(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const dataDir = await mkdtemp(path.join(os.tmpdir(), 'care-check-'));
const server = createApp({ dataDir });
await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
const base = `http://localhost:${server.address().port}`;
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
const problems = [];
const shots = new URL('../docs/screenshots/', import.meta.url);
const at = '2026-12-21T14:10:00+05:30';

async function phone({ width = 390, height = 844, time = at, bypassCSP = true } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, timezoneId: 'Asia/Kolkata', locale: 'en-IN', permissions: ['microphone'], bypassCSP });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
  // 404 = nothing stored yet, 409 = two phones wrote at once and one retries: both are normal answers from the relay.
  page.on('console', (m) => { if (m.type() === 'error' && !/ERR_INTERNET_DISCONNECTED|status of 40(4|9)/.test(m.text())) problems.push(`console: ${m.text()}`); });
  if (time) await page.clock.install({ time: new Date(time) });
  return { ctx, page };
}
const step = (name) => console.log('ok  ', name);
const shot = (page, name) => page.screenshot({ path: decodeURIComponent(new URL(`${name}.png`, shots).pathname).replace(/^\/([A-Z]:)/, '$1') });
async function audit(page, name) {
  await page.evaluate(axe);
  const { violations } = await page.evaluate(() => window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] }));
  for (const v of violations) problems.push(`axe ${name}: ${v.id} ${v.nodes.slice(0, 3).map((n) => n.target).join(' | ')}`);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  if (wide > 0) problems.push(`overflow ${name}: ${wide}px`);
  const small = await page.evaluate(() => [...(document.querySelector('dialog[open]') || document).querySelectorAll('button,a.btn,summary,input:not([type=radio]),select,textarea')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.width < 48 || r.height < 48); }).map((e) => e.id || e.textContent));
  if (small.length) problems.push(`small target ${name}: ${small}`);
}

// Fails loudly if the audit itself stops working: each planted fault must be reported.
async function auditWorks() {
  const { page, ctx } = await phone();
  await page.goto(base);
  const before = problems.length;
  await page.evaluate(() => { document.getElementById('main').insertAdjacentHTML('beforeend', '<button>x</button><img src="icon.svg" width="900"><p id="faint">faint</p>'); document.getElementById('faint').setAttribute('style', 'color:#ccc'); });
  await audit(page, 'planted');
  const found = problems.splice(before).join('\n');
  for (const kind of ['image-alt', 'color-contrast', 'overflow', 'small target']) assert.ok(found.includes(kind), `the audit missed: ${kind}`);
  await ctx.close();
  step('the audit catches planted faults');
}

async function screens(lang) {
  const { page, ctx } = await phone();
  await page.goto(base);
  if (lang === 'en') { await audit(page, 'start'); await shot(page, '0-start'); }
  await page.click('#start-demo');
  await page.click('#tab-more'); await page.click(`#lang-${lang}`);
  for (const size of [1, 2, 3]) {
    await page.click('#tab-more'); await page.click(`#size-${size}`);
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 });
      for (const tab of ['today', 'visits', 'people', 'about', 'more']) { await page.click(`#tab-${tab}`); await audit(page, `${tab} ${lang} size${size} ${width}`); }
    }
  }
  if (lang !== 'en') { await page.click('#size-1'); await page.click('#tab-today'); await shot(page, `7-today-${lang}`); }
  await ctx.close();
  step(`${lang}: all tabs, 3 text sizes, 2 widths: contrast, labels, targets, overflow`);
}

async function sample() {
  const { page, ctx } = await phone();
  await page.goto(`${base}/?demo=1&lang=en`);
  // 2. Guard, record, undo
  await page.click('#tab-today');
  await shot(page, '1-today');
  await page.click('#d-i-meal2-1300');
  assert.match(await page.textContent('#toast'), /Recorded: Lunch/);
  assert.equal(await page.locator('#d-i-meal2-1300').count(), 0);
  await page.click('#toast button');
  await page.waitForSelector('#d-i-meal2-1300');
  await page.click('#g-i-med3');
  await page.click('#g-i-med3');
  await page.waitForSelector('dialog.warn');
  await audit(page, 'guard');
  await shot(page, '2-double-dose-guard');
  await page.click('dialog.warn .primary');
  await page.click('#d-i-med1-2000');
  assert.match(await page.textContent('dialog.warn'), /Asha|Sunita|early/);
  await page.keyboard.press('Escape');
  await page.click('#n-i-meal2-1300');
  await page.click('dialog >> text=Asleep');
  await page.waitForSelector('#u-i-meal2-1300');
  assert.match(await page.textContent('.hero h1'), /^3 of 7/, '"not done" is not counted as done');
  await page.click('#u-i-meal2-1300'); await page.click('dialog .danger');
  await page.waitForSelector('#d-i-meal2-1300');
  step('one-tap record, toast undo, row undo, not done, guard stops a second dose');

  assert.match(await page.textContent('.hero h1'), /^3 of 7/, 'a skipped or undone entry is not counted as done');

  // 3. The other screens
  await page.clock.runFor(11000); // let the message at the bottom go away
  for (const [tab, name] of [['visits', '3-visits'], ['people', '4-people'], ['about', '5-about-me'], ['more', '6-more']]) { await page.click(`#tab-${tab}`); await shot(page, name); }
  await page.click('#week'); await audit(page, 'week'); await page.keyboard.press('Escape');
  await page.click('#checkin');
  for (const n of ['sleep', 'time', 'cope']) await page.check(`input[name=${n}][value=hard]`, { force: true });
  await page.click('dialog button[type=submit]');
  await page.waitForSelector('a[href="tel:14416"]'); await audit(page, 'check-in'); await page.keyboard.press('Escape');
  await page.click('#tab-people'); await page.click('#show-cards'); await audit(page, 'full screen'); await shot(page, '4b-person-full-screen'); await page.keyboard.press('Escape');
  await page.click('#add-card'); await audit(page, 'card form');
  await page.fill('input[name=name]', 'Kaka'); await page.fill('input[name=relation]', 'Your brother');
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  await page.setInputFiles('input[type=file]', { name: 'a.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await page.waitForSelector('.preview img');
  await page.click('dialog >> text=Record'); await page.waitForTimeout(700); await page.click('dialog >> text=Stop recording');
  await page.waitForSelector('text=Voice message added');
  await page.click('dialog button[type=submit]');
  await page.waitForSelector('text=Kaka');
  step('visits, people, photo and voice card, about, week, check-in');

  // 4. One printed page
  await page.click('#tab-about');
  const pdf = (await page.pdf({ preferCSSPageSize: true })).toString('latin1');
  assert.equal((pdf.match(/\/Type\s*\/Page\b/g) || []).length, 1, 'hospital page must fit one A4 page');
  await page.click('#tab-more'); await page.click('#lang-hi'); await page.click('#tab-about');
  assert.equal(((await page.pdf({ preferCSSPageSize: true })).toString('latin1').match(/\/Type\s*\/Page\b/g) || []).length, 1, 'Hindi too');
  step('hospital page prints on one A4 page');
  await ctx.close();
}

async function family() {
  // 5. A real family on two phones, with the real clock
  const a = await phone({ time: null, bypassCSP: false });
  await a.page.goto(base); await a.page.click('#start-new');
  await a.page.click('dialog button[type=submit]'); assert.equal(await a.page.locator('dialog').count(), 1, 'empty names are refused');
  await a.page.fill('input[name=person]', 'Aai'); await a.page.fill('input[name=name]', 'Asha'); await a.page.click('dialog button[type=submit]');
  await a.page.click('#first-item');
  await a.page.fill('input[name=name]', 'Pain tablet'); await a.page.fill('input[name=gap]', '6');
  await a.page.click('dialog button[type=submit]');
  await a.page.click('#tab-visits'); await a.page.click('#add-visit');
  await a.page.fill('input[name=title]', '<img src=x onerror=alert(1)>'); await a.page.fill('input[name=day]', '2035-01-01'); await a.page.click('dialog button[type=submit]');
  await a.page.waitForSelector('text=<img src=x onerror=alert(1)>');
  await a.page.click('#tab-more'); await a.page.click('#invite');
  const link = await a.page.inputValue('dialog input[readonly]');
  await a.page.keyboard.press('Escape');
  await a.page.waitForSelector('text=Up to date');
  const b = await phone({ time: null, bypassCSP: false });
  await b.page.goto(link); await b.page.click('dialog >> text=I am new here');
  await b.page.fill('input[name=name]', 'Ravi'); await b.page.click('dialog button[type=submit]');
  await b.page.waitForSelector('#me >> text=Ravi');
  assert.ok(!b.page.url().includes('join='), 'the key leaves the address bar');
  await a.page.click('#sync'); await a.page.waitForSelector('text=Ravi');
  step('new circle, join by link, no account; typed HTML stays text');

  // Both go offline, both give the same medicine, both come back.
  await a.page.click('#tab-today'); await b.page.click('#tab-today');
  await b.page.waitForSelector('[id^="g-i-"]');
  await a.page.evaluate(() => navigator.serviceWorker.ready); await b.page.evaluate(() => navigator.serviceWorker.ready);
  await a.ctx.setOffline(true); await b.ctx.setOffline(true);
  await a.page.click('[id^="g-i-"]'); await b.page.click('[id^="g-i-"]');
  await b.page.waitForTimeout(1500);
  await b.page.reload();
  await b.page.waitForSelector('text=Last given: Ravi');
  step('offline: the app reopens and the entry is still there');
  await a.ctx.setOffline(false); await b.ctx.setOffline(false);
  for (const p of [a.page, b.page]) await p.waitForSelector('section.danger', { timeout: 60000 });
  await audit(b.page, 'double dose');
  await shot(b.page, '8-double-dose-after-sync');
  await b.page.click('section.danger button:first-of-type');
  await b.page.waitForSelector('section.danger', { state: 'detached' });
  await a.page.waitForSelector('section.danger', { state: 'detached', timeout: 60000 });
  step('back online: both phones warn, and one check clears both');
  await a.ctx.close(); await b.ctx.close();
}

try {
  await Promise.all([auditWorks(), screens('en'), screens('hi'), screens('mr'), sample(), family()]);
} finally {
  await browser.close(); server.closeAllConnections(); server.close(); await rm(dataDir, { recursive: true, force: true });
}
if (problems.length) { console.log([...new Set(problems)].slice(0, 60).join('\n')); console.log(`${problems.length} problems`); process.exitCode = 1; } else console.log('No problems found.');
