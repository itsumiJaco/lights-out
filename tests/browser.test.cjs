// Opens the page in Chromium in each state (quiet now, plus next and live via ?at= previews) at phone,
// desktop and bar-display sizes, and fails on any JavaScript error, console error or file that does not
// load. Needs Playwright: npm install --no-save playwright && npx playwright install chromium
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const { chromium } = require('playwright');

const PORT = 3999 + Math.floor(Math.random() * 1000);
const BASE = `http://127.0.0.1:${PORT}`;
let server, browser;

before(async () => {
  server = spawn(process.execPath, [path.join(__dirname, '..', 'scripts', 'serve.js')], { env: { ...process.env, PORT: String(PORT) }, stdio: 'pipe' });
  await new Promise((resolve, reject) => {
    server.stdout.on('data', d => String(d).includes('http://') && resolve());
    server.on('exit', code => reject(new Error('server exited ' + code)));
  });
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); server?.kill(); });

// Find real moments in the stored schedule, so the test follows the data.
async function moments() {
  const feed = await (await fetch(`${BASE}/api/now`)).json();
  const out = [['now', '/', null]];
  const first = feed.upcoming[0];
  if (first) {
    out.push(['next', '/?at=' + new Date(Date.parse(first.startsAt) - 3600e3).toISOString(), /next/i]);
    out.push(['live', '/?at=' + new Date(Date.parse(first.startsAt) + 60e3).toISOString(), /live now/i]);
  }
  return out;
}

const SIZES = { phone: { width: 390, height: 844 }, desktop: { width: 1280, height: 900 }, bar: { width: 1920, height: 480 } };

test('every state renders without errors at every size', async () => {
  for (const [name, url, expect] of await moments()) {
    for (const [size, viewport] of Object.entries(SIZES)) {
      const page = await browser.newPage({ viewport });
      const problems = [];
      page.on('pageerror', e => problems.push('pageerror: ' + e.message));
      page.on('console', m => { if (m.type() === 'error' && !/fonts\.(googleapis|gstatic)/.test(m.text())) problems.push('console: ' + m.text()); });
      page.on('response', r => { if (r.url().startsWith(BASE) && r.status() >= 400) problems.push(`${r.status()} ${r.url()}`); });
      await page.goto(BASE + url);
      await page.waitForFunction(() => !document.querySelector('#hero .loading'));
      const hero = await page.textContent('#hero');
      if (expect) assert.match(hero, expect, `${name} @ ${size}`);
      if (size !== 'bar') assert.equal(await page.locator('#rows section').count(), 6, `${name} @ ${size}: live & upcoming plus one row per series`);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${name} @ ${size}: no sideways scrolling`);
      assert.deepEqual(problems, [], `${name} @ ${size}`);
      await page.close();
    }
  }
});

test('the countdown ticks', async () => {
  const feed = await (await fetch(`${BASE}/api/now`)).json();
  if (!feed.upcoming[0]) return;
  const page = await browser.newPage();
  await page.goto(BASE + '/?at=' + new Date(Date.parse(feed.upcoming[0].startsAt) - 3600e3).toISOString());
  const a = await page.textContent('#countdown');
  await page.waitForTimeout(1300);
  assert.notEqual(await page.textContent('#countdown'), a);
  await page.close();
});

test('the manifest and icons load', async () => {
  const manifest = await (await fetch(`${BASE}/manifest.webmanifest`)).json();
  for (const icon of manifest.icons) assert.equal((await fetch(BASE + icon.src)).status, 200, icon.src);
});

test('the series filter hides a series and remembers it', async () => {
  const page = await browser.newPage();
  await page.goto(BASE + '/');
  await page.waitForSelector('#filters [data-series="f1"]');
  await page.click('#filters [data-series="f1"]');
  assert.equal(await page.locator('#rows section[aria-label="Formula 1"]').count(), 0);
  await page.reload();
  await page.waitForSelector('#filters [data-series="f1"]');
  assert.equal(await page.getAttribute('#filters [data-series="f1"]', 'aria-pressed'), 'false');
  await page.click('#filters [data-all]');
  assert.equal(await page.locator('#rows section[aria-label="Formula 1"]').count(), 1);
  await page.close();
});
