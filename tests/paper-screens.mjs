// Captures the "real output" figure for the paper: Tenant A asks Evolve Studio for a GST
// filings tab (real LLM run), adds a filing through the generated UI; Tenant B's same page is
// captured for comparison. Output: paper/figures/out-tenant-a.png, out-tenant-b.png
import fs from 'node:fs';
import { chromium } from 'playwright';
import { env } from './lib.mjs';

const APP = env('APP_URL');
const OUT = 'paper/figures';
fs.mkdirSync(OUT, { recursive: true });
const PROMPT = 'Add a tab on each company listing its GST filings with period, amount and filed date, where I can add new filings';
const rnd = Math.random().toString(36).slice(2, 7);
const browser = await chromium.launch();

async function tenant(name, org) {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 2 })).newPage();
  await page.goto(`${APP}/signup`);
  await page.getByLabel('Name').fill(name);
  await page.getByLabel('Email').fill(`${name.split(' ')[0].toLowerCase()}-${rnd}@example.com`);
  await page.getByLabel('Password').fill(`Ev0lve-${rnd}-Paper-${rnd}!`);
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.waitForURL('**/onboarding');
  await page.getByLabel('Workspace name').fill(org);
  await page.getByRole('button', { name: 'Create workspace' }).click();
  await page.waitForURL('**/dashboard', { timeout: 30000 });
  return page;
}

const a = await tenant('Asha Menon', 'Menon Traders');
await a.goto(`${APP}/studio`);
await a.getByLabel('Describe a feature').fill(PROMPT);
await a.getByRole('button', { name: 'Send' }).click();
const t0 = Date.now();
while (Date.now() - t0 < 600000) {
  if (await a.getByText(/is live$/).count()) break;
  if (await a.getByText("couldn't build this safely").count()) { console.error('build failed'); process.exit(1); }
  await a.waitForTimeout(1500);
}
console.log(`built in ${Math.round((Date.now() - t0) / 1000)}s`);

// Tenant A: open the first company and use the generated tab.
await a.goto(`${APP}/companies`);
await a.getByRole('link', { name: 'Menon Traders' }).first().click();
await a.waitForURL(/\/companies\/\d+$/);
await a.waitForLoadState('networkidle');
const frame = a.frameLocator('iframe').first();
await frame.locator('body').waitFor({ timeout: 20000 });
await a.waitForTimeout(1500);
// Use the generated UI like a user: open the form if needed, fill it, save (up to 3 rounds).
async function fillVisible() {
  const inputs = frame.locator('input:visible, select:visible');
  const n = await inputs.count();
  let filled = 0;
  for (let i = 0; i < n; i++) {
    const el = inputs.nth(i);
    const tag = await el.evaluate((e) => e.tagName);
    if (tag === 'SELECT') { const o = await el.locator('option').evaluateAll((os) => os.map((x) => x.value).filter(Boolean)); if (o[0]) await el.selectOption(o[0]); continue; }
    const type = (await el.getAttribute('type')) || 'text';
    const hint = `${await el.getAttribute('name') ?? ''} ${await el.getAttribute('placeholder') ?? ''} ${await el.getAttribute('aria-label') ?? ''}`.toLowerCase();
    const v = type === 'date' ? '2026-10-20' : type === 'datetime-local' ? '2026-10-20T11:30' : type === 'month' ? '2026-09'
      : type === 'number' || /amount|tax|value/.test(hint) ? '184500' : 'Sep 2026';
    if (await el.inputValue().catch(() => '')) continue;
    await el.fill(v).then(() => filled++).catch(() => {});
  }
  return filled;
}
for (let round = 0; round < 3; round++) {
  const filled = await fillVisible();
  const btn = frame.getByRole('button').filter({ hasText: filled ? /save|add|create|submit/i : /add|new/i }).first();
  if (!(await btn.count())) break;
  await btn.click();
  await a.waitForTimeout(2500);
  if (filled) break;
}
await a.waitForTimeout(1000);
await a.screenshot({ path: `${OUT}/out-tenant-a.png`, clip: { x: 240, y: 0, width: 1040, height: 860 } });

// Tenant B: the same company page on the same installation.
const b = await tenant('Ravi Kumar', 'Kumar Logistics');
await b.goto(`${APP}/companies`);
await b.getByRole('link', { name: 'Menon Traders' }).first().click();
await b.waitForURL(/\/companies\/\d+$/);
await b.waitForLoadState('networkidle');
await b.screenshot({ path: `${OUT}/out-tenant-b.png`, clip: { x: 240, y: 0, width: 1040, height: 860 } });
console.log('screenshots written');
await browser.close();
