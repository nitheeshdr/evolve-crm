// Browser test of the core CRM flows (Phase 2/3). Run: node tests/browser-crm.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { env } from './lib.mjs';

const APP = env('APP_URL');
const shots = path.join(path.dirname(fileURLToPath(import.meta.url)), 'results', 'screens');
fs.mkdirSync(shots, { recursive: true });
const results = [];
const check = (name, cond, detail = '') => { results.push({ name, pass: Boolean(cond) }); console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`); };

const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 1360, height: 860 } })).newPage();
const problems = [];
page.on('pageerror', (e) => problems.push(`pageerror on ${page.url()}: ${e.message.slice(0, 120)}`));
page.on('console', (m) => { if (m.type() === 'error') problems.push(`console: ${m.text()}`); });
// ERR_ABORTED = prefetch/navigation cancelled by the next navigation (benign).
page.on('requestfailed', (r) => { if (!/ERR_ABORTED/.test(r.failure()?.errorText ?? '')) problems.push(`requestfailed: ${r.url()} ${r.failure()?.errorText}`); });
page.on('response', (r) => { if (r.status() >= 500) problems.push(`HTTP ${r.status()} ${r.url()}`); });
const shot = (n) => page.screenshot({ path: path.join(shots, `${n}.png`), fullPage: true });
const step = async (name, fn) => {
  try { await fn(); check(name, true); } catch (e) { check(name, false, e.message.split('\n')[0]); await shot(`fail-${name.replace(/\W+/g, '-')}`).catch(() => {}); }
};

const rnd = Math.random().toString(36).slice(2, 8);
const sheet = () => page.getByRole('dialog');

await step('sign up + workspace', async () => {
  await page.goto(`${APP}/signup`);
  await page.getByLabel('Name').fill('Crm Tester');
  await page.getByLabel('Email').fill(`crm-${rnd}@example.com`);
  await page.getByLabel('Password').fill(`Ev0lve-${rnd}-Crm-${rnd}!`);
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.waitForURL('**/onboarding');
  await page.getByLabel('Workspace name').fill(`Crm Co ${rnd}`);
  await page.getByRole('button', { name: 'Create workspace' }).click();
  await page.waitForURL('**/dashboard', { timeout: 30000 });
  await page.getByText('Pipeline by stage').waitFor();
  await shot('10-dashboard');
});

await step('create contact via side panel', async () => {
  await page.goto(`${APP}/contacts`);
  await page.getByRole('button', { name: 'New contact' }).click();
  await sheet().getByLabel('First name *').fill('Lakshmi');
  await sheet().getByLabel('Last name').fill(`Pillai ${rnd}`);
  await sheet().getByLabel('Email').fill(`lakshmi-${rnd}@example.com`);
  await sheet().getByLabel('Company').selectOption({ label: 'Menon Traders' });
  await shot('11-contact-form');
  await sheet().getByRole('button', { name: 'Create contact' }).click();
  await page.waitForURL(/\/contacts\/\d+$/);
  await page.getByRole('heading', { level: 1, name: `Lakshmi Pillai ${rnd}` }).waitFor();
});

await step('add note to contact timeline', async () => {
  await page.getByPlaceholder('Note title').fill('Prefers WhatsApp');
  await page.getByRole('button', { name: 'Add note' }).click();
  await page.getByText('Prefers WhatsApp').first().waitFor();
  await shot('12-contact-detail');
});

await step('validation error shown for bad email', async () => {
  await page.goto(`${APP}/contacts`);
  await page.getByRole('button', { name: 'New contact' }).click();
  await sheet().getByLabel('First name *').fill('Bad');
  // Bypass browser validation to exercise the SERVER-side validation.
  await sheet().getByTestId('record-form').evaluate((f) => { f.noValidate = true; });
  await sheet().getByLabel('Email').fill('not-an-email');
  await sheet().getByRole('button', { name: 'Create contact' }).click();
  await sheet().getByRole('alert').waitFor();
  await page.keyboard.press('Escape');
});

await step('search contacts', async () => {
  await page.goto(`${APP}/contacts?q=${rnd}`);
  await page.getByRole('link', { name: `Lakshmi Pillai ${rnd}` }).waitFor();
  if (await page.getByRole('link', { name: 'Asha Menon' }).count()) throw new Error('search did not filter');
});

await step('deals board: drag deal to Won', async () => {
  await page.goto(`${APP}/deals`);
  const card = page.getByRole('article', { name: /Annual supply contract/ });
  const target = page.getByRole('region', { name: 'Won' });
  await target.scrollIntoViewIfNeeded();
  const a = await card.boundingBox();
  const b = await target.boundingBox();
  await page.mouse.move(a.x + 12, a.y + a.height - 10);
  await page.mouse.down();
  await page.mouse.move(a.x + 40, a.y + a.height, { steps: 4 });
  await page.mouse.move(b.x + b.width / 2, b.y + 60, { steps: 12 });
  await page.mouse.up();
  await page.getByRole('region', { name: 'Won' }).getByText('Annual supply contract').waitFor();
  await page.waitForTimeout(800);
  await page.reload();
  await page.getByRole('region', { name: 'Won' }).getByText('Annual supply contract').waitFor();
  await shot('13-deals-board');
});

await step('deal keyboard move (accessibility)', async () => {
  const card = page.getByRole('article', { name: /Fleet tracking rollout/ });
  await card.focus();
  await page.keyboard.press('ArrowRight');
  await page.getByRole('region', { name: 'Proposal' }).getByText('Fleet tracking rollout').waitFor();
});

await step('convert lead into contact + deal', async () => {
  await page.goto(`${APP}/leads`);
  await page.getByRole('row', { name: /Karthik Rao/ }).getByRole('button', { name: 'Convert' }).click();
  await sheet().getByLabel('Deal value').fill('550000');
  await sheet().getByRole('button', { name: 'Convert lead' }).click();
  await page.waitForURL(/\/deals\/\d+$/);
  await page.getByText('Converted from lead').waitFor();
});

await step('complete an activity', async () => {
  await page.goto(`${APP}/activities?view=overdue`);
  const row = page.getByRole('listitem').filter({ hasText: 'Send revised fabric pricing' });
  await row.getByRole('button', { name: 'Mark as done' }).click();
  await page.waitForTimeout(800);
  await page.goto(`${APP}/activities?view=done`);
  await page.getByText('Send revised fabric pricing').waitFor();
});

await step('activities calendar renders', async () => {
  await page.goto(`${APP}/activities?view=calendar`);
  await page.getByText('Mon', { exact: true }).waitFor();
  await shot('14-calendar');
});

await step('ticket gets SLA from priority', async () => {
  await page.goto(`${APP}/tickets`);
  await page.getByRole('button', { name: 'New ticket' }).click();
  await sheet().getByLabel('Subject *').fill(`Login broken ${rnd}`);
  await sheet().getByLabel('Priority').selectOption('urgent');
  await sheet().getByRole('button', { name: 'Create ticket' }).click();
  await page.waitForURL(/\/tickets\/\d+$/);
  const sla = await page.locator('dt', { hasText: 'SLA due' }).locator('xpath=following-sibling::dd[1]').textContent();
  if (!sla || sla.includes('—')) throw new Error('no SLA set');
});

await step('delete contact', async () => {
  await page.goto(`${APP}/contacts?q=${rnd}`);
  await page.getByRole('link', { name: `Lakshmi Pillai ${rnd}` }).click();
  await page.waitForURL(/\/contacts\/\d+$/);
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Delete Contact' }).click();
  await page.getByRole('button', { name: 'Confirm delete' }).click();
  await page.waitForURL('**/contacts');
});

await step('dashboard reflects changes', async () => {
  await page.goto(`${APP}/dashboard`);
  await page.getByText('Recent changes').waitFor();
  await shot('15-dashboard-after');
});

check('no page errors, failed requests or 5xx', problems.length === 0, problems.slice(0, 4).join(' | '));
await browser.close();
const failed = results.filter((r) => !r.pass).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
