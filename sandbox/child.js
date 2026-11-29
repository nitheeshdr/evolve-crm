// Runs ONE tenant handler (invoke mode) or a list of API tests (test mode).
// Reads a JSON payload from stdin, writes a JSON result to stdout.
//
// Isolation layers:
//   1. Postgres: connects as the tenant's own role -> can only see its own schema.
//   2. Process: fresh process per call, minimal env, killed on timeout.
//   3. Network: container is on an internal Docker network (no internet).
//   4. vm context: generated code gets only `req`/`db`/`console` (NOT a security
//      boundary on its own; layers 1-3 are what actually contain it).
const vm = require('node:vm');
const { Client } = require('pg');

const logs = [];

function readStdin() {
  return new Promise((resolve) => {
    let data = '';
    process.stdin.on('data', (d) => { data += d; });
    process.stdin.on('end', () => resolve(data));
  });
}

function clip(v, n = 4000) {
  try {
    const s = JSON.stringify(v);
    if (s === undefined) return v;
    return s.length > n ? JSON.parse(JSON.stringify(s.slice(0, n) + '…[truncated]')) : v;
  } catch { return String(v); }
}

function normalise(ret) {
  if (ret && typeof ret === 'object' && 'status' in ret && Number.isInteger(ret.status)) {
    return { status: ret.status, body: ret.body === undefined ? null : ret.body };
  }
  return { status: 200, body: ret === undefined ? null : ret };
}

// Compile-only check of untrusted generated code (no DB, nothing executed): the privileged
// worker never parses this code itself.
function checkCode({ backendCode, frontendCode }) {
  const errors = [];
  if (backendCode) {
    try { new vm.Script(String(backendCode), { filename: 'backend.js' }); } catch (e) {
      errors.push(`backend_code syntax error: ${e.message}`);
    }
  }
  let compiled;
  try {
    compiled = require('sucrase').transform(String(frontendCode || ''), { transforms: ['jsx'], jsxRuntime: 'classic', production: true }).code;
  } catch (e) {
    errors.push(`frontend_code compile error: ${e.message}`);
  }
  return { ok: errors.length === 0, errors, compiled };
}

async function main() {
  const payload = JSON.parse(await readStdin());
  if (payload.mode === 'check') return checkCode(payload);
  const { code, mode, db: dbCfg } = payload;

  const client = new Client({
    host: process.env.PGHOST,
    port: Number(process.env.PGPORT || 5432),
    database: process.env.PGDATABASE,
    user: dbCfg.user,
    password: dbCfg.password,
    options: `-c search_path=${dbCfg.searchPath} -c statement_timeout=5000`,
  });
  await client.connect();

  const db = {
    query: async (sql, params = []) => {
      if (typeof sql !== 'string') throw new Error('db.query(sql, params): sql must be a string');
      const r = await client.query(sql, Array.isArray(params) ? params : []);
      return r.rows;
    },
  };

  const context = vm.createContext(
    {
      console: { log: (...a) => logs.push(a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ')) },
    },
    { codeGeneration: { strings: false, wasm: false } },
  );

  let handler;
  try {
    handler = new vm.Script(`${code}\n;typeof handler === 'function' ? handler : undefined`, { filename: 'extension.js' })
      .runInContext(context, { timeout: 1000 });
  } catch (e) {
    return { ok: false, error: `Backend code failed to load: ${e.message}`, logs };
  }
  if (typeof handler !== 'function') return { ok: false, error: 'Backend code must define `async function handler(req)`', logs };

  const call = async (request) => {
    const req = {
      method: String(request?.method || 'GET').toUpperCase(),
      query: request?.query && typeof request.query === 'object' ? request.query : {},
      body: request?.body ?? null,
      db,
    };
    try {
      return normalise(await handler(req));
    } catch (e) {
      return { status: 500, body: { error: String(e && e.message ? e.message : e) }, threw: true };
    }
  };

  try {
    if (mode === 'invoke') {
      const res = await call(payload.request);
      return { ok: true, ...res, body: clip(res.body, 200000), logs };
    }

    if (mode === 'test') {
      const results = [];
      for (const t of payload.tests || []) {
        const res = await call(t.request);
        const exp = t.expect || {};
        let pass = true;
        const reasons = [];
        if (exp.status !== undefined && res.status !== exp.status) {
          pass = false;
          reasons.push(`expected status ${exp.status}, got ${res.status}`);
        }
        if (exp.assert) {
          try {
            const fn = new vm.Script(`(function (res) { return (${exp.assert}); })`).runInContext(context, { timeout: 500 });
            const ok = fn(JSON.parse(JSON.stringify(res)));
            if (!ok) { pass = false; reasons.push(`assertion is false: ${exp.assert}`); }
          } catch (e) {
            pass = false;
            reasons.push(`assertion threw: ${e.message}`);
          }
        }
        results.push({ name: t.name, pass, reasons, status: res.status, body: clip(res.body, 1500) });
      }
      return { ok: results.every((r) => r.pass), results, logs };
    }

    return { ok: false, error: `unknown mode ${mode}` };
  } finally {
    await client.end().catch(() => {});
  }
}

main()
  .then((r) => { process.stdout.write(JSON.stringify(r)); process.exit(0); })
  .catch((e) => { process.stdout.write(JSON.stringify({ ok: false, error: String(e && e.message ? e.message : e), logs })); process.exit(0); });
