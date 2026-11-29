// UI gate: renders an AI-generated add-on UI in headless Chromium against the STAGING
// copy of the tenant's data, fills inputs, clicks every button, and reports problems.
//
// Isolation: this container has no secrets and sits on the internal-only network.
// Every browser network request is aborted (the page can only call its own backend
// through an exposed function, which forwards to the sandbox service).
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const PORT = 4200;
const SANDBOX_URL = process.env.SANDBOX_URL || 'http://sandbox:4100';
const MAX_CLICKS = Number(process.env.UICHECK_MAX_CLICKS || 20);
const REACT = ['react.production.min.js', 'react-dom.production.min.js']
  .map((f) => fs.readFileSync(path.join(__dirname, 'vendor', f), 'utf8')).join('\n;\n');

const esc = (s) => s.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');

const CSS = `:root{--paper:#fff;--side:#f7f7f7;--raised:#fff;--ink:#242424;--ink-2:#5c5c5c;--ink-3:#707070;--ink-4:#8f8f8f;--line:#ebebeb;--hover:#2424240d;--critical:#bc2a41;--critical-wash:#bc2a411a;--coral:#dd7b5e;--coral-wash:#dd7b5e17;--success:#2d8659;--font:system-ui}
body{margin:0;font:14px system-ui;color:var(--ink)}`;

function page(compiled, context) {
  return `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; form-action 'none'">
<style>${CSS}</style></head><body><div id="root"></div>
<script>${esc(REACT)}</script>
<script>window.api=function(method,opts){opts=opts||{};return window.__invoke({method:String(method||'GET').toUpperCase(),query:opts.query||{},body:opts.body===undefined?null:opts.body});};</script>
<script>
try {
${esc(compiled)}
  ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(App, { context: ${JSON.stringify(context).replace(/</g, '\\u003c')} }));
} catch (e) { window.__loadError = String(e && e.message || e); }
</script></body></html>`;
}

/** Plausible value for an input, based on its type/name. */
function sample(type, name) {
  const n = (name || '').toLowerCase();
  if (type === 'email' || n.includes('email')) return 'uicheck@example.com';
  if (type === 'number' || /amount|qty|quantity|price|value|count|score|age|hours|minutes|percent/.test(n)) return '42';
  if (type === 'date') return new Date().toISOString().slice(0, 10);
  if (type === 'datetime-local') return new Date().toISOString().slice(0, 16);
  if (type === 'time') return '10:30';
  if (type === 'tel' || n.includes('phone') || n.includes('whatsapp')) return '+91 98765 43210';
  if (type === 'url' || n.includes('url') || n.includes('website')) return 'https://example.com';
  return 'UI check';
}

let browserP = null;
const browser = () => (browserP ??= chromium.launch({ args: ['--no-sandbox', '--disable-dev-shm-usage'] }));

async function check({ compiled, backendCode, context = {}, db, allowEmpty = false, timeoutMs = 45000 }) {
  const started = Date.now();
  const b = await browser();
  const ctx = await b.newContext({ viewport: { width: 1100, height: 900 } });
  await ctx.route('**/*', (r) => r.abort()); // no network from the page, ever
  const p = await ctx.newPage();
  const errors = [];
  const apiCalls = [];
  let dialogs = 0;
  let navigations = 0;
  let pending = 0;

  p.on('pageerror', (e) => errors.push(`uncaught error: ${e.message}`));
  p.on('console', (m) => { if (m.type() === 'error') errors.push(`console error: ${m.text().slice(0, 300)}`); });
  p.on('dialog', async (d) => { dialogs++; await d.dismiss().catch(() => {}); });
  p.on('framenavigated', (f) => { if (f === p.mainFrame() && f.url() !== 'about:blank') navigations++; });

  await p.exposeFunction('__invoke', async (request) => {
    pending++;
    try {
      const body = JSON.stringify({ mode: 'invoke', code: backendCode, request: { ...request, query: { ...request.query, ...(context.recordId ? { record_id: context.recordId } : {}) } }, db, timeoutMs: 8000 });
      let r;
      // The sandbox caps concurrent calls per workspace (429): wait for a slot, it is not a UI failure.
      for (let i = 0; i < 20; i++) {
        r = await fetch(`${SANDBOX_URL}/run`, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
        if (r.status !== 429) break;
        await new Promise((res) => setTimeout(res, 300 * (i + 1)));
      }
      const out = await r.json();
      const res = out.ok ? { status: out.status, body: out.body } : { status: 500, body: { error: out.error } };
      apiCalls.push({ method: request.method, status: res.status, error: res.status >= 500 ? JSON.stringify(res.body).slice(0, 300) : undefined });
      return res;
    } finally { pending--; }
  });

  const settle = async () => {
    const t0 = Date.now();
    await p.waitForTimeout(150);
    while (pending > 0 && Date.now() - t0 < 8000) await p.waitForTimeout(100);
    await p.waitForTimeout(150);
  };

  let clicked = 0;
  let filled = 0;
  let rendered = false;
  try {
    await p.setContent(page(compiled, context), { waitUntil: 'load', timeout: 15000 });
    const loadError = await p.evaluate(() => window.__loadError);
    if (loadError) errors.push(`failed to load: ${loadError}`);
    await settle();
    rendered = await p.evaluate(() => {
      const r = document.getElementById('root');
      return !!r && (r.innerText.trim().length > 0 || r.querySelectorAll('*').length > 0);
    });
    if (!rendered && !allowEmpty) errors.push('the UI rendered nothing');

    // Fill inputs, then click every visible button (re-querying after each click).
    const fillAll = async () => {
      for (const el of await p.locator('input:visible, textarea:visible, select:visible').all()) {
        if (Date.now() - started > timeoutMs) return;
        const info = await el.evaluate((e) => ({ tag: e.tagName, type: e.type, name: e.name || e.getAttribute('aria-label') || e.placeholder || '', disabled: e.disabled, readOnly: e.readOnly }));
        if (info.disabled || info.readOnly || ['hidden', 'file', 'submit', 'button'].includes(info.type)) continue;
        try {
          if (info.tag === 'SELECT') {
            const opts = await el.locator('option').evaluateAll((os) => os.map((o) => o.value).filter(Boolean));
            if (opts.length) await el.selectOption(opts[opts.length > 1 ? 1 : 0], { timeout: 1000 });
          } else if (info.type === 'checkbox' || info.type === 'radio') {
            await el.check({ timeout: 1000 });
          } else {
            await el.fill(sample(info.type, info.name), { timeout: 1000 });
          }
          filled++;
        } catch { /* element changed under us; ignore */ }
      }
    };
    await fillAll();
    const seen = new Set();
    for (let round = 0; round < MAX_CLICKS && Date.now() - started < timeoutMs; round++) {
      const buttons = await p.locator('button:visible:enabled, [role=button]:visible, input[type=submit]:visible').all();
      let target = null;
      for (const btn of buttons) {
        const key = `${await btn.evaluate((e) => e.outerHTML.slice(0, 120)).catch(() => '')}#${buttons.indexOf(btn)}`;
        if (!seen.has(key)) { seen.add(key); target = btn; break; }
      }
      if (!target) break;
      try {
        await target.click({ timeout: 2000 });
        clicked++;
      } catch (e) {
        errors.push(`button could not be clicked: ${String(e.message).split('\n')[0]}`);
      }
      await settle();
      if (navigations) break;
      await fillAll();
    }
  } catch (e) {
    errors.push(`ui check crashed: ${String(e.message).split('\n')[0]}`);
  } finally {
    await ctx.close().catch(() => {});
  }

  const failures = [...new Set(errors)].slice(0, 8);
  for (const c of apiCalls.filter((x) => x.status >= 500).slice(0, 4)) failures.push(`backend returned ${c.status} for ${c.method}: ${c.error}`);
  if (dialogs) failures.push(`the UI opened ${dialogs} browser dialog(s) (alert/prompt/confirm are not allowed)`);
  if (navigations) failures.push('a form submit reloaded the page: call e.preventDefault() in onSubmit');
  return { ok: failures.length === 0, failures, stats: { rendered, filled, clicked, apiCalls: apiCalls.length, ms: Date.now() - started } };
}

http.createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/health') { res.writeHead(200); return res.end('{"ok":true}'); }
  if (req.method !== 'POST' || req.url !== '/check') { res.writeHead(404); return res.end(); }
  let body = '';
  req.on('data', (d) => { body += d; if (body.length > 4 * 1024 * 1024) req.destroy(); });
  req.on('end', async () => {
    let result;
    try { result = await check(JSON.parse(body)); } catch (e) { result = { ok: false, failures: [`ui check error: ${e.message}`], stats: {} }; }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(result));
  });
}).listen(PORT, () => console.log(`uicheck listening on :${PORT}`));
