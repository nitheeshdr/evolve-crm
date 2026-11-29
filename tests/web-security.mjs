// Phase 1 security gate: end-to-end checks against the running web app.
// Run: node eval/web-security.mjs
import { execSync } from 'node:child_process';
import { call, env } from './lib.mjs';

const APP = env('APP_URL');
const results = [];
const check = (name, cond, detail = '') => {
  results.push({ name, pass: Boolean(cond) });
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
};

const rnd = () => Math.random().toString(36).slice(2, 8);
// A random strong password (not in breach lists).
const strongPw = () => `Ev0lve-${rnd()}-${rnd()}-${rnd()}!`;

function session() {
  const jar = new Map();
  return {
    async req(path, { method = 'GET', body, origin = APP, redirect = 'manual' } = {}) {
      const headers = { origin, 'content-type': 'application/json' };
      if (jar.size) headers.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
      const r = await fetch(`${APP}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined, redirect });
      for (const c of r.headers.getSetCookie?.() ?? []) {
        const [kv] = c.split(';');
        const i = kv.indexOf('=');
        jar.set(kv.slice(0, i), kv.slice(i + 1));
      }
      let data = null;
      try { data = await r.clone().json(); } catch { /* not json */ }
      return { status: r.status, headers: r.headers, data };
    },
  };
}

// Sign-up respecting the (intentionally strict) sign-up rate limit: wait and retry on 429.
async function signUp(sess, body) {
  for (let i = 0; i < 3; i++) {
    const r = await sess.req('/api/auth/sign-up/email', { method: 'POST', body });
    if (r.status !== 429) return r;
    const wait = Number(r.headers.get('x-retry-after')) || 60;
    console.log(`      (sign-up rate limit hit as designed; waiting ${wait}s)`);
    await new Promise((res) => setTimeout(res, (wait + 1) * 1000));
  }
  throw new Error('sign-up still rate limited');
}

// ---- 1. Security headers ----
{
  const r = await fetch(`${APP}/login`);
  const h = r.headers;
  check('CSP header present', /default-src 'self'/.test(h.get('content-security-policy') ?? ''));
  check("CSP blocks framing (frame-ancestors 'none')", /frame-ancestors 'none'/.test(h.get('content-security-policy') ?? ''));
  check('X-Frame-Options DENY', h.get('x-frame-options') === 'DENY');
  check('X-Content-Type-Options nosniff', h.get('x-content-type-options') === 'nosniff');
  check('Referrer-Policy set', Boolean(h.get('referrer-policy')));
  check('X-Powered-By hidden', !h.get('x-powered-by'));
}

// ---- 2. Unauthenticated access ----
{
  const r = await fetch(`${APP}/dashboard`, { redirect: 'manual' });
  check('unauthenticated /dashboard redirects to /login', r.status >= 300 && r.status < 400 && /\/login/.test(r.headers.get('location') ?? ''), `${r.status}`);
  const w = await fetch(`${APP}/api/workspace`);
  check('unauthenticated API returns 401', w.status === 401, `${w.status}`);
}

// ---- 3. Password policy ----
{
  const s = session();
  const short = await signUp(s, { name: 'Weak', email: `weak-${rnd()}@example.com`, password: 'short1' });
  check('short password rejected', short.status === 400, `${short.status}`);
  const breached = await signUp(session(), { name: 'Pwned', email: `pwned-${rnd()}@example.com`, password: 'password123456' });
  check('breached password rejected (HaveIBeenPwned)', breached.data?.code === 'PASSWORD_COMPROMISED', `${breached.status} ${breached.data?.code ?? breached.data?.message ?? ''}`);
}

// ---- 4. CSRF: foreign origin ----
{
  const r = await session().req('/api/auth/sign-in/email', { method: 'POST', origin: 'https://evil.example', body: { email: 'x@example.com', password: 'whatever-password' } });
  check('request from untrusted origin rejected (CSRF)', r.status === 403, `${r.status}`);
}

// ---- 5. Two users, two orgs: no cross-org access ----
const A = session();
const B = session();
const emailA = `alice-${rnd()}@example.com`;
const emailB = `bob-${rnd()}@example.com`;
const su1 = await signUp(A, { name: 'Alice', email: emailA, password: strongPw() });
const su2 = await signUp(B, { name: 'Bob', email: emailB, password: strongPw() });
check('sign-up works for strong passwords', su1.status === 200 && su2.status === 200, `${su1.status}/${su2.status} ${su1.data?.message ?? ''}`);

const orgA = await A.req('/api/auth/organization/create', { method: 'POST', body: { name: 'Alice Co', slug: `alice-${rnd()}` } });
const orgB = await B.req('/api/auth/organization/create', { method: 'POST', body: { name: 'Bob Co', slug: `bob-${rnd()}` } });
check('each user creates an org', orgA.status === 200 && orgB.status === 200, `${orgA.status}/${orgB.status}`);

// Plant a private row in each tenant via the engine (research API).
const tenants = await call('/tenants');
const tA = tenants.find((t) => t.externalId === orgA.data?.id);
const tB = tenants.find((t) => t.externalId === orgB.data?.id);
check('each org was provisioned its own tenant', tA && tB && tA.id !== tB.id && tA.role !== tB.role);
await call(`/t/${tA.id}/research/contacts`, { method: 'POST', body: { first_name: 'ALICE-PRIVATE' } });
await call(`/t/${tB.id}/research/contacts`, { method: 'POST', body: { first_name: 'BOB-PRIVATE' } });

const wA = await A.req('/api/workspace');
const wB = await B.req('/api/workspace');
check('Alice sees her own data', wA.data?.contacts?.includes('ALICE-PRIVATE'));
check("Alice does NOT see Bob's data", !wA.data?.contacts?.includes('BOB-PRIVATE'));
check("Bob does NOT see Alice's data", !wB.data?.contacts?.includes('ALICE-PRIVATE'));

const hijack = await A.req('/api/auth/organization/set-active', { method: 'POST', body: { organizationId: orgB.data?.id } });
check("Alice cannot switch into Bob's org", hijack.status >= 400, `${hijack.status}`);
const wA2 = await A.req('/api/workspace');
check('after the attempt Alice still only sees her org', wA2.data?.org?.id === orgA.data?.id && !wA2.data?.contacts?.includes('BOB-PRIVATE'));

const readB = await A.req('/api/auth/organization/get-full-organization?organizationId=' + encodeURIComponent(orgB.data?.id ?? ''));
check("Alice cannot read Bob's org details", readB.status >= 400 || !readB.data, `${readB.status}`);

// ---- 6. Brute-force rate limiting, even with spoofed client-IP headers ----
{
  const s = session();
  let limited = false;
  for (let i = 0; i < 10; i++) {
    const headers = { origin: APP, 'content-type': 'application/json', 'x-forwarded-for': `10.66.${i}.7`, 'x-real-ip': `10.77.${i}.9` };
    const r = await fetch(`${APP}/api/auth/sign-in/email`, { method: 'POST', headers, body: JSON.stringify({ email: emailA, password: `wrong-password-${i}` }) });
    if (r.status === 429) { limited = true; break; }
  }
  check('failed logins rate limited even with spoofed X-Forwarded-For / X-Real-IP', limited);
}

// ---- 7. Web container is not directly reachable ----
{
  // `docker compose port` prints a host binding only if the port is published.
  let published = '';
  try { published = execSync('docker compose port web 3000', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { /* not published */ }
  check('web container has no published host port (proxy is the only entry)', !published || published.endsWith(':0'), published || 'not published');
}

const failed = results.filter((r) => !r.pass).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
(await import('node:fs')).writeFileSync(`${process.env.RESULTS_DIR || 'tests/results'}/web-security.json`, JSON.stringify({ at: new Date().toISOString(), passed: results.length - failed, total: results.length, results }, null, 2));
process.exit(failed ? 1 : 0);
