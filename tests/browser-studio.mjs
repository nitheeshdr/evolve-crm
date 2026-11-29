// Real AI run through the chat UI (needs GROQ_API_KEY). Run: node tests/browser-studio.mjs
import fs from 'node:fs';
import { chromium } from 'playwright';
import { env } from './lib.mjs';

const APP = env('APP_URL');
const dir = 'tests/results/screens';
fs.mkdirSync(dir, { recursive: true });
const rnd = Math.random().toString(36).slice(2, 8);
const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 1360, height: 900 } })).newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(`${APP}/signup`);
await page.getByLabel('Name').fill('Studio Tester');
await page.getByLabel('Email').fill(`studio-${rnd}@example.com`);
await page.getByLabel('Password').fill(`Ev0lve-${rnd}-Studio-${rnd}!`);
await page.getByRole('button', { name: 'Create account' }).click();
await page.waitForURL('**/onboarding');
await page.getByLabel('Workspace name').fill(`Studio Co ${rnd}`);
await page.getByRole('button', { name: 'Create workspace' }).click();
await page.waitForURL('**/dashboard', { timeout: 30000 });
await page.goto(`${APP}/studio`);
await page.screenshot({ path: `${dir}/30-studio-empty.png` });
await page.getByLabel('Describe a feature').fill(process.argv[2] ?? 'Add a WhatsApp number and preferred language field to contacts');
await page.getByRole('button', { name: 'Send' }).click();
await page.waitForTimeout(2500);
await page.screenshot({ path: `${dir}/31-studio-thinking.png` });
const t0 = Date.now();
let shotCode = false;
while (Date.now() - t0 < 360000) {
  if (!shotCode && await page.locator('pre code').count()) { await page.waitForTimeout(700); await page.screenshot({ path: `${dir}/32-studio-code.png` }); shotCode = true; }
  if (await page.getByText(/is live$/).count() || await page.getByText("couldn't build this safely").count()) break;
  await page.waitForTimeout(1000);
}
await page.waitForTimeout(1200);
await page.screenshot({ path: `${dir}/33-studio-done.png`, fullPage: true });
const live = await page.getByText(/is live$/).count();
console.log(live ? 'RESULT: deployed' : 'RESULT: not deployed', `in ${Math.round((Date.now() - t0) / 1000)}s`, errors.length ? `page errors: ${errors.join(' | ')}` : 'no page errors');
await browser.close();
