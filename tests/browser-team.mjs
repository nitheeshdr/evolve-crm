// Team + roles: invite flow and member permission boundaries. Run: node tests/browser-team.mjs
import { chromium } from 'playwright';
import { env } from './lib.mjs';

const APP = env('APP_URL');
const results = [];
const check = (name, cond, detail = '') => { results.push({ name, pass: Boolean(cond) }); console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`); };
const step = async (name, fn) => { try { await fn(); check(name, true); } catch (e) { check(name, false, e.message.split('\n')[0]); for (const [n, p] of [['owner', owner], ['member', member]]) await p.screenshot({ path: `tests/results/screens/team-fail-${n}.png` }).catch(() => {}); } };
const rnd = Math.random().toString(36).slice(2, 8);
const browser = await chromium.launch();
const owner = await (await browser.newContext()).newPage();
const member = await (await browser.newContext()).newPage();
const memberEmail = `member-${rnd}@example.com`;
const pw = `Ev0lve-${rnd}-Team-${rnd}!`;
let link = '';

async function signup(p, name, email, next) {
  await p.goto(`${APP}/signup${next ? `?next=${encodeURIComponent(next)}` : ''}`);
  await p.getByLabel('Name').fill(name);
  await p.getByLabel('Email').fill(email);
  await p.getByLabel('Password').fill(pw);
  await p.getByRole('button', { name: 'Create account' }).click();
}

await step('owner creates workspace and invites a member', async () => {
  await signup(owner, 'Owner One', `owner-${rnd}@example.com`);
  await owner.waitForURL('**/onboarding');
  await owner.getByLabel('Workspace name').fill(`Team Co ${rnd}`);
  await owner.getByRole('button', { name: 'Create workspace' }).click();
  await owner.waitForURL('**/dashboard', { timeout: 30000 });
  await owner.goto(`${APP}/settings/team`);
  await owner.getByLabel('Email').fill(memberEmail);
  await owner.getByRole('button', { name: 'Invite' }).click();
  link = (await owner.getByTestId('invite-link').textContent({ timeout: 15000 })) ?? '';
  if (!link.includes('/invite/')) throw new Error('no link');
});

await step('wrong account cannot accept the invitation', async () => {
  const intruder = await (await browser.newContext()).newPage();
  await signup(intruder, 'Intruder', `intruder-${rnd}@example.com`, new URL(link).pathname);
  await intruder.waitForURL('**/invite/**', { timeout: 20000 });
  await intruder.getByText(/invalid, expired, or was sent to a different email/).waitFor();
  await intruder.context().close();
});

await step('invited member signs up via the link and joins', async () => {
  await signup(member, 'Mem Ber', memberEmail, new URL(link).pathname);
  await member.waitForURL('**/invite/**', { timeout: 20000 });
  await member.getByRole('button', { name: 'Accept invitation' }).click();
  await member.waitForURL('**/dashboard', { timeout: 20000 });
  await member.locator('main').getByText(`Team Co ${rnd}`).waitFor();
});

await step('member cannot delete a record they do not own', async () => {
  await owner.goto(`${APP}/companies`);
  await owner.getByRole('button', { name: 'New company' }).click();
  await owner.getByRole('dialog').getByLabel('Name *').fill(`Owned by owner ${rnd}`);
  await owner.getByRole('dialog').getByRole('button', { name: 'Create company' }).click();
  await owner.waitForURL(/\/companies\/\d+$/);
  await member.goto(owner.url());
  await member.getByRole('button', { name: 'Delete Company' }).click();
  await member.getByRole('button', { name: 'Confirm delete' }).click();
  await member.getByText('You do not have permission to delete this record').waitFor();
});

await step('member cannot edit a record they do not own', async () => {
  await member.getByRole('button', { name: 'Edit Company' }).click();
  await member.getByRole('dialog').getByLabel('Industry').fill('Hacked');
  await member.getByRole('dialog').getByRole('button', { name: 'Save changes' }).click();
  await member.getByText('You can only edit records you own').waitFor();
});

await step('member cannot see the audit log or change pipeline/settings', async () => {
  const r = await member.goto(`${APP}/settings/audit`);
  if (r.status() !== 404) throw new Error(`audit status ${r.status()}`);
  await member.goto(`${APP}/settings/pipeline`);
  if (await member.getByRole('button', { name: 'Save pipeline' }).count()) throw new Error('member sees save pipeline');
});

await step('member cannot use Evolve Studio (admins only by default)', async () => {
  await member.goto(`${APP}/studio`);
  await member.getByText('Only workspace admins can change the product with AI.').waitFor();
});

await step('owner can promote member to admin; admin can then see audit log', async () => {
  await owner.goto(`${APP}/settings/team`);
  await owner.getByLabel('Role of Mem Ber').selectOption('admin');
  await owner.waitForTimeout(1500);
  const r = await member.goto(`${APP}/settings/audit`);
  if (r.status() !== 200) throw new Error(`audit status ${r.status()}`);
});

await browser.close();
const failed = results.filter((r) => !r.pass).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
