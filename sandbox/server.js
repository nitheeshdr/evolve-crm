// Sandbox service: every request runs tenant code in a FRESH child process that
// only knows that one tenant's DB credentials. This container has no secrets and
// sits on an internal-only Docker network (no internet).
const http = require('node:http');
const fs = require('node:fs');
const { spawn, execFileSync } = require('node:child_process');
const path = require('node:path');

const PORT = 4100;
const MAX_OUTPUT = 2 * 1024 * 1024;
// Noisy-neighbour caps: child processes alive at once, overall and per workspace.
const MAX_CHILDREN = Number(process.env.SANDBOX_MAX_CHILDREN || 8);
const MAX_CHILDREN_PER_TENANT = Number(process.env.SANDBOX_MAX_CHILDREN_PER_TENANT || 2);
let running = 0;
const perTenant = new Map();

// Which kernel does generated code run against? gVisor reports itself in /proc/version or in
// its emulated kernel log. Anything else is reported as the host kernel.
function detectRuntime() {
  try { if (/gvisor/i.test(fs.readFileSync('/proc/version', 'utf8'))) return 'gvisor'; } catch { /* ignore */ }
  try {
    const log = execFileSync('dmesg', { timeout: 2000, stdio: ['ignore', 'pipe', 'ignore'] }).toString();
    if (/gvisor/i.test(log)) return 'gvisor';
  } catch { /* not permitted outside gVisor (no CAP_SYSLOG) */ }
  return 'host-kernel';
}
const RUNTIME = detectRuntime();

function runChild(payload, timeoutMs) {
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(process.execPath, ['--max-old-space-size=128', path.join(__dirname, 'child.js')], {
      // Minimal env: no inherited variables.
      env: {
        PATH: '/usr/local/bin:/usr/bin:/bin',
        PGHOST: process.env.PGHOST,
        PGPORT: process.env.PGPORT,
        PGDATABASE: process.env.PGDATABASE,
      },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    let killed = false;
    const timer = setTimeout(() => { killed = true; child.kill('SIGKILL'); }, timeoutMs);
    child.stdout.on('data', (d) => { if (out.length < MAX_OUTPUT) out += d; });
    child.stderr.on('data', (d) => { if (err.length < 20000) err += d; });
    child.on('close', (code) => {
      clearTimeout(timer);
      const ms = Date.now() - started;
      if (killed) return resolve({ ok: false, error: `Timed out after ${timeoutMs}ms`, ms });
      try {
        const res = JSON.parse(out);
        res.ms = ms;
        resolve(res);
      } catch {
        resolve({ ok: false, error: `Sandbox child crashed (exit ${code}): ${err.slice(0, 2000) || out.slice(0, 2000)}`, ms });
      }
    });
    child.stdin.end(JSON.stringify(payload));
  });
}

const server = http.createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/health') {
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ ok: true, runtime: RUNTIME, running }));
  }
  if (req.method !== 'POST' || req.url !== '/run') {
    res.writeHead(404);
    return res.end();
  }
  let body = '';
  req.on('data', (d) => { body += d; if (body.length > 4 * 1024 * 1024) req.destroy(); });
  req.on('end', async () => {
    let payload;
    try { payload = JSON.parse(body); } catch {
      res.writeHead(400, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ ok: false, error: 'bad json' }));
    }
    const timeoutMs = Math.min(Number(payload.timeoutMs) || 8000, 30000);
    const tenant = String(payload.db?.tenant || payload.mode || 'other');
    const mine = perTenant.get(tenant) || 0;
    if (running >= MAX_CHILDREN || mine >= MAX_CHILDREN_PER_TENANT) {
      res.writeHead(429, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ ok: false, error: 'sandbox busy' }));
    }
    running += 1;
    perTenant.set(tenant, mine + 1);
    let result;
    try {
      result = await runChild(payload, timeoutMs);
    } finally {
      running -= 1;
      const left = (perTenant.get(tenant) || 1) - 1;
      if (left > 0) perTenant.set(tenant, left); else perTenant.delete(tenant);
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(result));
  });
});

server.listen(PORT, () => console.log(`sandbox listening on :${PORT} (runtime: ${RUNTIME}, max children ${MAX_CHILDREN}, per workspace ${MAX_CHILDREN_PER_TENANT})`));
