import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Read settings from the project .env (never hardcoded). Real env vars take precedence.
const envFile = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.env');
const fileEnv = {};
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split('\n')) {
    const m = /^([A-Z_][A-Z0-9_]*)=(.*)$/.exec(line.trim());
    if (m) fileEnv[m[1]] = m[2];
  }
}
export const env = (k) => process.env[k] ?? fileEnv[k];

export const ENGINE = env('ENGINE_URL') || `http://localhost:${env('ENGINE_PORT')}`;
const TOKEN = env('ENGINE_API_TOKEN');
if (!TOKEN || !env('ENGINE_PORT')) {
  console.error('ENGINE_API_TOKEN / ENGINE_PORT missing: run ./scripts/setup-env.sh');
  process.exit(1);
}

export async function call(path, { method = 'GET', body } = {}) {
  const r = await fetch(`${ENGINE}${path}`, {
    method,
    headers: { 'content-type': 'application/json', 'x-engine-token': TOKEN },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${method} ${path} -> ${r.status} ${data.error || ''}`);
  return data;
}

export async function waitJob(jobId, timeoutMs = 300000) {
  const t0 = Date.now();
  for (;;) {
    const j = await call(`/jobs/${jobId}`);
    if (j.status !== 'running' && j.status !== 'queued') return j;
    if (Date.now() - t0 > timeoutMs) throw new Error(`job ${jobId} timed out`);
    await new Promise((r) => setTimeout(r, 1000));
  }
}

export async function freshTenant(prefix) {
  const id = `${prefix}${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`.slice(0, 30);
  await call('/tenants', { method: 'POST', body: { id, name: id } });
  return id;
}

export async function runManual(tenant, spec) {
  const { jobId } = await call(`/t/${tenant}/features/manual`, { method: 'POST', body: { spec } });
  return waitJob(jobId);
}

export async function invoke(tenant, slug, request) {
  return call(`/t/${tenant}/ext/${slug}/invoke`, { method: 'POST', body: request });
}
