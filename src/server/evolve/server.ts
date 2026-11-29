import express, { type NextFunction, type Request, type Response } from 'express';
import { config } from './config';
import { admin, audit, tenantPool } from './db';
import { safeEqual } from './secrets';
import { HttpError, createTenant, deleteTenant, describeSchema, getTenant, listTenants } from './tenants';
import { activeExtensions, checkCoreCandidate, getJob, startJob } from './pipeline';
import { dbCfg, runSandbox } from './sandbox-client';
import { aiEnabled, model, providerHost } from './llm';
import type { Spec } from './types';

type Handler = (req: Request, res: Response, next: NextFunction) => Promise<unknown>;
const h = (fn: Handler) => (req: Request, res: Response, next: NextFunction) => fn(req, res, next).catch(next);
const SLUG = /^[a-z][a-z0-9-]{1,39}$/;
const param = (req: Request, k: string) => String(req.params[k] ?? '');

// Noisy-neighbour limits on add-on calls, per workspace (per engine process): a request rate
// over a sliding minute and a cap on calls running at once. The sandbox adds its own caps.
const invokeState = new Map<string, { stamps: number[]; running: number }>();
function admitInvoke(tenant: string): (() => void) | string {
  const now = Date.now();
  const s = invokeState.get(tenant) ?? { stamps: [], running: 0 };
  s.stamps = s.stamps.filter((t) => now - t < 60000);
  if (s.stamps.length >= config.INVOKE_PER_MINUTE_PER_TENANT) return `rate limit: at most ${config.INVOKE_PER_MINUTE_PER_TENANT} add-on calls per minute per workspace`;
  if (s.running >= config.INVOKE_CONCURRENT_PER_TENANT) return `too many add-on calls running for this workspace (max ${config.INVOKE_CONCURRENT_PER_TENANT})`;
  s.stamps.push(now);
  s.running += 1;
  invokeState.set(tenant, s);
  return () => { s.running -= 1; };
}

let sandboxRuntime = 'unknown';
export function setSandboxRuntime(r: string) { sandboxRuntime = r; }

export function createServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  // Liveness only: reveals nothing about configuration.
  app.get('/health', (_req, res) => { res.json({ ok: true }); });

  // Everything else requires the internal token (web + test scripts hold it; the sandbox never does).
  app.use((req, res, next) => {
    if (!safeEqual(req.get('x-engine-token'), config.ENGINE_API_TOKEN)) {
      console.warn(`auth: rejected ${req.method} ${req.path} from ${req.ip}`);
      res.status(401).json({ error: 'unauthorized' });
      return;
    }
    next();
  });

  const actor = (req: Request) => (req.get('x-actor') || 'system').slice(0, 100);

  app.get('/status', (_req, res) => {
    res.json({
      model: model(), aiEnabled: aiEnabled(), provider: providerHost(), redaction: config.LLM_REDACT,
      sandboxRuntime, researchMode: config.EVOLVE_RESEARCH_MODE,
      limits: {
        perDay: config.JOBS_PER_TENANT_PER_DAY, concurrent: config.CONCURRENT_JOBS_PER_TENANT,
        invokesPerMinute: config.INVOKE_PER_MINUTE_PER_TENANT, invokesConcurrent: config.INVOKE_CONCURRENT_PER_TENANT,
        runtimeDbConnections: config.RUNTIME_DB_CONNECTIONS,
      },
    });
  });

  // ---------- Tenants ----------
  app.get('/tenants', h(async (_req, res) => { res.json(await listTenants()); }));
  app.post('/tenants', h(async (req, res) => {
    const { externalId, name } = req.body || {};
    const id = config.EVOLVE_RESEARCH_MODE ? req.body?.id : undefined; // explicit ids: research only
    if (externalId !== undefined && (typeof externalId !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(externalId))) {
      throw new HttpError(400, 'invalid externalId');
    }
    res.status(201).json(await createTenant({ id, externalId, name }));
  }));
  app.delete('/tenants/:tenant', h(async (req, res) => {
    await deleteTenant(param(req, 'tenant'));
    res.json({ ok: true });
  }));
  app.get('/t/:tenant/schema', h(async (req, res) => {
    const t = await getTenant(param(req, 'tenant'));
    res.json(await describeSchema(t.schema_name));
  }));

  // ---------- Extensions ----------
  app.get('/t/:tenant/extensions', h(async (req, res) => {
    await getTenant(param(req, 'tenant'));
    const rows = await activeExtensions(param(req, 'tenant'));
    res.json(rows.map((e) => ({ slug: e.slug, version: e.version, title: e.title, description: e.description, target: e.target, frontend_compiled: e.frontend_compiled })));
  }));

  app.get('/t/:tenant/extensions/history', h(async (req, res) => {
    const r = await admin.query(
      `SELECT id, slug, version, title, description, target, status, prompt, migration_sql, backend_code, frontend_code, tests, created_by, created_at
         FROM platform.extensions WHERE tenant_id = $1 ORDER BY slug, version DESC`, [param(req, 'tenant')]);
    res.json(r.rows);
  }));

  app.post('/t/:tenant/extensions/:slug/deactivate', h(async (req, res) => {
    if (!SLUG.test(param(req, 'slug'))) throw new HttpError(400, 'invalid slug');
    await admin.query("UPDATE platform.extensions SET status='inactive' WHERE tenant_id=$1 AND slug=$2", [param(req, 'tenant'), param(req, 'slug')]);
    await audit(param(req, 'tenant'), actor(req), 'extension.deactivate', { slug: param(req, 'slug') });
    res.json({ ok: true });
  }));

  // Rollback / roll forward to a version (code only; schema changes are additive and stay).
  app.post('/t/:tenant/extensions/:slug/activate/:version', h(async (req, res) => {
    const tenant = param(req, 'tenant');
    const slug = param(req, 'slug');
    const version = Number(param(req, 'version'));
    const c = await admin.connect();
    try {
      await c.query('BEGIN');
      const target = await c.query('SELECT target FROM platform.extensions WHERE tenant_id=$1 AND slug=$2 AND version=$3', [tenant, slug, version]);
      if (!target.rowCount) { await c.query('ROLLBACK'); throw new HttpError(404, 'version not found'); }
      await c.query("UPDATE platform.extensions SET status='inactive' WHERE tenant_id=$1 AND slug=$2", [tenant, slug]);
      if (String(target.rows[0].target).startsWith('replace:')) {
        await c.query("UPDATE platform.extensions SET status='inactive' WHERE tenant_id=$1 AND target=$2", [tenant, target.rows[0].target]);
      }
      await c.query("UPDATE platform.extensions SET status='active' WHERE tenant_id=$1 AND slug=$2 AND version=$3", [tenant, slug, version]);
      await c.query('COMMIT');
    } finally { c.release(); }
    await audit(tenant, actor(req), 'extension.activate', { slug, version });
    res.json({ ok: true });
  }));

  // Runtime: the tenant's UI calls its add-on backend -> executed in the sandbox.
  app.post('/t/:tenant/ext/:slug/invoke', h(async (req, res) => {
    const t = await getTenant(param(req, 'tenant'));
    const r = await admin.query("SELECT backend_code, target FROM platform.extensions WHERE tenant_id=$1 AND slug=$2 AND status='active'", [t.id, param(req, 'slug')]);
    if (!r.rowCount) throw new HttpError(404, 'extension not active');
    const admitted = admitInvoke(t.id);
    if (typeof admitted === 'string') { res.json({ status: 429, body: { error: admitted } }); return; }
    try {
      const out = await runSandbox({
        mode: 'invoke',
        code: r.rows[0].backend_code,
        request: { method: req.body?.method, query: req.body?.query, body: req.body?.body },
        db: dbCfg(t, t.schema_name, r.rows[0].target),
        timeoutMs: config.SANDBOX_TIMEOUT_MS,
      });
      if (out.busy) { res.json({ status: 429, body: { error: out.error } }); return; }
      if (!out.ok) { res.json({ status: 500, body: { error: out.error } }); return; }
      res.json({ status: out.status, body: out.body });
    } finally {
      admitted();
    }
  }));

  // ---------- Feature requests (quota-limited) ----------
  app.post('/t/:tenant/features', h(async (req, res) => {
    const tenant = param(req, 'tenant');
    await getTenant(tenant);
    const prompt = String(req.body?.prompt || '').trim();
    if (prompt.length < 5) throw new HttpError(400, 'Describe the feature in a few more words.');
    if (prompt.length > 4000) throw new HttpError(400, 'Feature request is too long (max 4000 characters).');
    const q = await admin.query(
      `SELECT count(*) FILTER (WHERE created_at > now() - interval '1 day')::int AS today,
              count(*) FILTER (WHERE status IN ('queued', 'running'))::int AS running
         FROM platform.jobs WHERE tenant_id = $1 AND mode = 'llm'`, [tenant]);
    if (q.rows[0].running >= config.CONCURRENT_JOBS_PER_TENANT) throw new HttpError(429, 'A feature is already being built for this workspace. Please wait for it to finish.');
    if (q.rows[0].today >= config.JOBS_PER_TENANT_PER_DAY) throw new HttpError(429, `Daily limit of ${config.JOBS_PER_TENANT_PER_DAY} feature requests reached.`);
    const job = await startJob({ tenant, prompt, createdBy: actor(req) });
    await audit(tenant, actor(req), 'feature.request', { job: job.id });
    res.status(202).json({ jobId: job.id });
  }));

  // Research: run a hand-written spec through the same pipeline (no LLM). Off unless research mode.
  app.post('/t/:tenant/features/manual', h(async (req, res) => {
    if (!config.EVOLVE_RESEARCH_MODE) throw new HttpError(404, 'not found');
    await getTenant(param(req, 'tenant'));
    const job = await startJob({ tenant: param(req, 'tenant'), manualSpec: req.body?.spec as Spec, prompt: req.body?.prompt, createdBy: actor(req) });
    res.status(202).json({ jobId: job.id });
  }));

  app.get('/jobs/:id', h(async (req, res) => {
    const job = await getJob(param(req, 'id'));
    if (!job) throw new HttpError(404, 'job not found');
    res.json(job);
  }));
  app.get('/t/:tenant/jobs/:id', h(async (req, res) => {
    const job = await getJob(param(req, 'id'), param(req, 'tenant'));
    if (!job) throw new HttpError(404, 'job not found');
    res.json(job);
  }));
  app.get('/t/:tenant/jobs', h(async (req, res) => {
    const r = await admin.query(
      `SELECT id, prompt, mode, model, status, attempts, created_by, created_at, finished_at,
              result->'spec'->>'title' AS title, result->'spec'->>'target' AS target, result->'spec'->>'slug' AS slug,
              result->'spec'->>'description' AS description, (result->>'total_ms')::int AS total_ms,
              result->'failures'->-1 AS last_failure
         FROM platform.jobs WHERE tenant_id=$1 AND mode = 'llm' ORDER BY created_at DESC LIMIT 30`,
      [param(req, 'tenant')]);
    res.json(r.rows);
  }));

  // ---------- Research helpers (off unless research mode) ----------
  app.post('/t/:tenant/research/contacts', h(async (req, res) => {
    if (!config.EVOLVE_RESEARCH_MODE) throw new HttpError(404, 'not found');
    const t = await getTenant(param(req, 'tenant'));
    const r = await tenantPool(t).query('INSERT INTO contacts (first_name) VALUES ($1) RETURNING id', [String(req.body?.first_name || 'x').slice(0, 100)]);
    res.status(201).json(r.rows[0]);
  }));

  // Core-evolution experiment: would a candidate core change break tenants' add-ons?
  app.post('/research/core-candidate', h(async (req, res) => {
    if (!config.EVOLVE_RESEARCH_MODE) throw new HttpError(404, 'not found');
    const sql = String(req.body?.sql ?? '');
    if (!sql.trim() || sql.length > 20000) throw new HttpError(400, 'sql required (max 20000 chars)');
    const ids = Array.isArray(req.body?.tenantIds) ? req.body.tenantIds.map(String).slice(0, 500) : undefined;
    res.json(await checkCoreCandidate(sql, ids));
  }));

  // ---------- Research metrics ----------
  app.get('/metrics', h(async (_req, res) => {
    const r = await admin.query(`
      SELECT mode, model, count(*)::int AS jobs,
             count(*) FILTER (WHERE status='succeeded')::int AS succeeded,
             round(avg(attempts)::numeric, 2) AS avg_attempts,
             count(*) FILTER (WHERE status='succeeded' AND attempts=1)::int AS first_try_success,
             round(avg((result->>'total_ms')::numeric)/1000, 1) AS avg_seconds,
             sum(COALESCE((result->'usage'->>'total_tokens')::int, 0))::int AS total_tokens
        FROM platform.jobs WHERE status <> 'running'
       GROUP BY mode, model ORDER BY mode, model`);
    const f = await admin.query(`
      SELECT f->>'category' AS category, count(*)::int AS n
        FROM platform.jobs, jsonb_array_elements(COALESCE(result->'failures', '[]')) f
       GROUP BY 1 ORDER BY 2 DESC`);
    res.json({ summary: r.rows, failure_categories: f.rows });
  }));

  app.use((err: Error & { status?: number; type?: string }, _req: Request, res: Response, _next: NextFunction) => { // eslint-disable-line @typescript-eslint/no-unused-vars
    if (err.type === 'entity.too.large') { res.status(413).json({ error: 'payload too large' }); return; }
    if (err.type === 'entity.parse.failed') { res.status(400).json({ error: 'invalid JSON' }); return; }
    if (!err.status) console.error(err);
    res.status(err.status || 500).json({ error: err.status ? err.message : 'internal error' });
  });

  return app;
}
