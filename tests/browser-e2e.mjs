// Real-browser end-to-end test (Chromium via Playwright). Catches what HTTP-level
// tests cannot: blocked assets (CSP), hydration/JS errors, broken buttons.
// Run: node tests/browser-e2e.mjs   (screenshots -> tests/results/screens/)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { env } from './lib.mjs';

const APP = env('APP_URL');
const shots = path.join(path.dirname(fileURLToPath(import.meta.url)), 'results', 'screens');
fs.mkdirSync(shots, { recursive: true });

const results = [];
const check = (name, cond, detail = '') => {
  results.push({ name, pass: Boolean(cond) });
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
};

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const page = await ctx.newPage();
const problems = [];
page.on('console', (m) => { if (m.type() === 'error') problems.push(`console: ${m.text()}`); });
page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
page.on('requestfailed', (r) => { if (!/ERR_ABORTED/.test(r.failure()?.errorText ?? '')) problems.push(`requestfailed: ${r.url()} ${r.failure()?.errorText}`); });
page.on('response', (r) => { if (r.status() >= 500) problems.push(`HTTP ${r.status()} ${r.url()}`); });

export async function shot(name) { await page.screenshot({ path: path.join(shots, `${name}.png`), fullPage: true }); }

const rnd = Math.random().toString(36).slice(2, 8);
const email = `e2e-${rnd}@example.com`;
const password = `Ev0lve-${rnd}-Browser-${rnd}!`;

try {
  // Sign up
  await page.goto(`${APP}/signup`);
  await page.getByLabel('Name').fill('Esha Test');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await shot('01-signup');
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.waitForURL('**/onboarding', { timeout: 20000 });
  check('sign-up redirects to onboarding', true);

  // Create workspace
  await page.getByLabel('Workspace name').fill(`E2E Traders ${rnd}`);
  await shot('02-onboarding');
  await page.getByRole('button', { name: 'Create workspace' }).click();
  await page.waitForURL('**/dashboard', { timeout: 30000 });
  await page.getByRole('heading', { level: 1 }).waitFor();
  check('workspace created, dashboard renders', (await page.getByRole('heading', { level: 1 }).textContent())?.includes('Esha'));
  await shot('03-dashboard');

  // Navigation works (client-side JS is alive)
  await page.getByRole('link', { name: 'Settings' }).click();
  await page.waitForURL('**/settings');
  await page.getByRole('button', { name: /dark/i }).click();
  const dark = await page.evaluate(() => document.documentElement.classList.contains('dark'));
  check('theme switch applies (JS hydrated)', dark);
  await shot('04-settings-dark');
  await page.getByRole('button', { name: /light/i }).click();

  // Sign out and sign back in
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.waitForURL('**/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL('**/dashboard', { timeout: 20000 });
  check('sign out + sign in works', true);
} catch (e) {
  check('flow completed without error', false, e.message.split('\n')[0]);
  await shot('99-failure').catch(() => {});
}

check('no blocked requests, console errors or 5xx', problems.length === 0, problems.slice(0, 5).join(' | '));
await browser.close();

const failed = results.filter((r) => !r.pass).length;
console.log(`\n${results.length - failed}/${results.length} passed  (screenshots: tests/results/screens/)`);
process.exit(failed ? 1 : 0);
