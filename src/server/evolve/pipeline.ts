// The feature pipeline:
//   prompt -> LLM generate -> static checks -> compile UI -> STAGING (replay tenant
//   migrations into a throwaway schema, apply new migration, core regression,
//   regression of the tenant's other add-ons, new add-on tests in sandbox)
//   -> deploy to this tenant only. Failures are fed back to the LLM (repair loop).
import crypto from 'node:crypto';
import type { Client } from 'pg';
import { admin, audit, dropStaging, tenantClient, tenantPool, type TenantRow } from './db';
import { describeChecks, describeSchema, getTenant } from './tenants';
import { checkSpec } from './checks';
import { chatJSON, model, providerHost, type ChatMessage, type Usage } from './llm';
import { SYSTEM_PROMPT, buildRepairMessage, buildUserMessage } from './prompt';
import { compileInSandbox, dbCfg, runSandbox } from './sandbox-client';
import { syncTenantRuntime } from './access';
import { coreContractCheck } from './contract';
import { redact } from './redact';
import { config } from './config';
import type { FailureCategory, Job, Outcome, Spec } from './types';
import { enqueue, type FeatureJobData } from './queue';

const jobs = new Map<string, Job>();

export type ExtensionRow = {
  id: string; tenant_id: string; slug: string; version: number; title: string; description: string | null;
  target: string; prompt: string | null; migration_sql: string; backend_code: string; frontend_code: string;
  frontend_compiled: string; tests: Spec['tests']; status: 'active' | 'inactive'; created_at: Date;
};

export async function activeExtensions(tenantId: string): Promise<ExtensionRow[]> {
  const r = await admin.query<ExtensionRow>(
    "SELECT * FROM platform.extensions WHERE tenant_id = $1 AND status = 'active' ORDER BY created_at", [tenantId],
  );
  return r.rows;
}

// Saves for one job are chained so they commit in order (a late "running" write
// can never overwrite the final status).
const saveChains = new Map<string, Promise<void>>();

function saveJob(job: Job): Promise<void> {
  const snapshot = { ...job, steps: [...job.steps] };
  const prev = saveChains.get(job.id) ?? Promise.resolve();
  const next = prev.catch(() => {}).then(() => writeJob(snapshot));
  saveChains.set(job.id, next);
  return next;
}

async function writeJob(job: Job) {
  await admin.query(
    `INSERT INTO platform.jobs (id, tenant_id, prompt, mode, model, status, attempts, steps, result, created_by, finished_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
     ON CONFLICT (id) DO UPDATE SET status=$6, attempts=$7, steps=$8, result=$9, finished_at=$11`,
    [job.id, job.tenant, job.prompt, job.mode, job.model, job.status, job.attempts,
      JSON.stringify(job.steps), job.result ? JSON.stringify(job.result) : null, job.createdBy, job.finishedAt ?? null],
  );
}

function step(job: Job, name: string, status: 'ok' | 'error' | 'running', detail?: unknown) {
  job.steps.push({ at: new Date().toISOString(), attempt: job.attempts, step: name, status, detail });
  saveJob(job).catch((e) => console.error('saveJob', e.message));
}

/** Renders the generated UI in headless Chromium on the staging data and clicks through it. */
async function uiCheck(job: Job, tenant: TenantRow, schema: string, spec: Spec, compiled: string, client: Client): Promise<Outcome> {
  if (!config.UICHECK_URL || (config.EVOLVE_RESEARCH_MODE && (config.EVOLVE_ABLATE_UICHECK || spec.__skipUiCheck))) {
    step(job, 'staging.ui_check', 'ok', { skipped: true });
    return { ok: true };
  }
  const [kind, entity] = spec.target.split(':');
  const context: { entity?: string; recordId?: string } = {};
  if (kind === 'record-tab') {
    const r = await client.query(`SELECT min(id)::text AS id FROM ${entity}`).catch(() => ({ rows: [{ id: null }] }));
    context.entity = entity;
    context.recordId = r.rows[0]?.id ?? '1';
  }
  try {
    const r = await fetch(`${config.UICHECK_URL}/check`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ compiled, backendCode: spec.backend_code, context, db: dbCfg(tenant, schema, spec.target), allowEmpty: kind === 'fields' }),
      signal: AbortSignal.timeout(90000),
    });
    const out = await r.json() as { ok: boolean; failures: string[]; stats: Record<string, unknown> };
    if (!out.ok) return { ok: false, category: 'ui', errors: out.failures.map((f) => `UI check: ${f}`) };
    step(job, 'staging.ui_check', 'ok', out.stats);
    return { ok: true };
  } catch (e) {
    // Fail closed: if the UI gate is configured but unavailable, do not deploy.
    return { ok: false, category: 'ui', errors: [`UI check unavailable: ${(e as Error).message}`] };
  }
}

async function stagingTest(job: Job, tenant: TenantRow, spec: Spec, compiled: string): Promise<Outcome> {
  const schema = `stg_${tenant.id}_${crypto.randomBytes(3).toString('hex')}`;
  await admin.query(`CREATE SCHEMA ${schema} AUTHORIZATION ${tenant.db_role}`);
  const client = tenantClient(tenant, schema);
  await client.connect();
  try {
    const migs = await admin.query('SELECT seq, sql FROM platform.migrations WHERE tenant_id = $1 ORDER BY seq', [tenant.id]);
    for (const m of migs.rows) {
      try { await client.query(m.sql); } catch (e) {
        return { ok: false, category: 'replay', errors: [`replaying existing migration #${m.seq} failed: ${(e as Error).message}`] };
      }
    }
    if (spec.migration_sql.trim()) {
      try { await client.query(spec.migration_sql); } catch (e) {
        return { ok: false, category: 'migration', errors: [`migration_sql failed: ${(e as Error).message}`] };
      }
    }
    step(job, 'staging.migrate', 'ok', { replayed: migs.rowCount });

    const coreErrs = await coreContractCheck(client, schema);
    if (coreErrs.length) return { ok: false, category: 'core_regression', errors: coreErrs };
    step(job, 'staging.core_regression', 'ok', { check: 'core contract (catalog diff + probes on every core table)' });

    // Add-on code runs as the tenant's restricted runtime role(s), exactly as in production.
    const others = (await activeExtensions(tenant.id)).filter((e) => e.slug !== spec.slug);
    await syncTenantRuntime(client, tenant, schema, [spec.target, ...others.map((e) => e.target)]);
    for (const ext of others) {
      const r = await runSandbox({ mode: 'test', code: ext.backend_code, tests: ext.tests, db: dbCfg(tenant, schema, ext.target), timeoutMs: 15000 });
      if (!r.ok) {
        const fails = (r.results || []).filter((x) => !x.pass).map((x) => `"${x.name}": ${x.reasons.join('; ')}`);
        return { ok: false, category: 'addon_regression', errors: [`this change breaks existing add-on "${ext.slug}": ${r.error || fails.join(' | ')}`] };
      }
    }
    if (others.length) step(job, 'staging.addon_regression', 'ok', { checked: others.map((e) => e.slug) });

    const r = await runSandbox({ mode: 'test', code: spec.backend_code, tests: spec.tests, db: dbCfg(tenant, schema, spec.target), timeoutMs: 15000 });
    if (!r.ok) {
      const errors = r.error
        ? [`backend error: ${r.error}`]
        : (r.results || []).filter((x) => !x.pass).map((x) => `test "${x.name}" failed: ${x.reasons.join('; ')}. Response: status=${x.status} body=${JSON.stringify(x.body).slice(0, 600)}`);
      return { ok: false, category: 'tests', errors };
    }
    step(job, 'staging.tests', 'ok', { passed: r.results?.length ?? 0, results: r.results?.map((x) => x.name) });
    return await uiCheck(job, tenant, schema, spec, compiled, client);
  } finally {
    await client.end().catch(() => {});
    await dropStaging(tenant.db_role, schema).catch((e) => console.error('drop staging', e.message));
  }
}

async function deploy(job: Job, tenant: TenantRow, spec: Spec, compiled: string): Promise<Outcome> {
  const c = await tenantPool(tenant).connect();
  try {
    await c.query('BEGIN');
    if (spec.migration_sql.trim()) await c.query(spec.migration_sql);
    // Same transaction: new tables/columns get the runtime-role policy before anything can call them.
    await syncTenantRuntime(c, tenant, tenant.schema_name, [spec.target]);
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    return { ok: false, category: 'deploy', errors: [`migration failed on live data: ${(e as Error).message}`] };
  } finally {
    c.release();
  }

  const a = await admin.connect();
  try {
    await a.query('BEGIN');
    if (spec.migration_sql.trim()) {
      await a.query(
        `INSERT INTO platform.migrations (tenant_id, seq, source, extension_slug, sql)
         SELECT $1, COALESCE(MAX(seq), 0) + 1, 'extension', $2, $3 FROM platform.migrations WHERE tenant_id = $1`,
        [tenant.id, spec.slug, spec.migration_sql],
      );
    }
    await a.query("UPDATE platform.extensions SET status = 'inactive' WHERE tenant_id = $1 AND slug = $2", [tenant.id, spec.slug]);
    // Only one add-on may override a given core page: the newest wins.
    if (spec.target.startsWith('replace:')) {
      await a.query("UPDATE platform.extensions SET status = 'inactive' WHERE tenant_id = $1 AND target = $2", [tenant.id, spec.target]);
    }
    const ins = await a.query(
      `INSERT INTO platform.extensions
        (tenant_id, slug, version, title, description, target, prompt, migration_sql, backend_code, frontend_code, frontend_compiled, tests, job_id, created_by)
       SELECT $1, $2, COALESCE(MAX(version), 0) + 1, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13
         FROM platform.extensions WHERE tenant_id = $1 AND slug = $2
       RETURNING id, slug, version`,
      [tenant.id, spec.slug, spec.title, spec.description || '', spec.target, job.prompt || null,
        spec.migration_sql, spec.backend_code, spec.frontend_code, compiled, JSON.stringify(spec.tests), job.id, job.createdBy],
    );
    await a.query('COMMIT');
    return { ok: true, extension: ins.rows[0] };
  } catch (e) {
    await a.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    a.release();
  }
}

async function runJob(job: Job, manualSpec?: Spec) {
  const started = Date.now();
  const research = config.EVOLVE_RESEARCH_MODE;
  const ablateRepair = research && config.EVOLVE_ABLATE_REPAIR;
  const ablateStaging = research && config.EVOLVE_ABLATE_STAGING;
  const maxAttempts = manualSpec || ablateRepair ? 1 : config.MAX_ATTEMPTS;
  const usage: Required<Usage> = { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 };
  const failures: { attempt: number; category: FailureCategory; errors: string[] }[] = [];
  let llmMs = 0;
  let redactions = 0;
  let spec: Spec | undefined;

  try {
    const tenant = await getTenant(job.tenant);
    const messages: ChatMessage[] = [];
    if (!manualSpec) {
      const exts = await activeExtensions(tenant.id);
      messages.push({ role: 'system', content: SYSTEM_PROMPT });
      const [schema, checks] = await Promise.all([describeSchema(tenant.schema_name), describeChecks(tenant.schema_name)]);
      const req = config.LLM_REDACT ? redact(job.prompt) : { text: job.prompt, count: 0 };
      redactions += req.count;
      messages.push({ role: 'user', content: buildUserMessage({ prompt: req.text, schema, checks, extensions: exts }) });
    }

    while (job.attempts < maxAttempts) {
      job.attempts += 1;
      if (manualSpec) {
        spec = JSON.parse(JSON.stringify(manualSpec)) as Spec;
        step(job, 'generate', 'ok', { source: 'manual' });
      } else {
        step(job, 'generate', 'running', { model: model() });
        const t = Date.now();
        try {
          // Bounded context: system + request + only the LATEST draft and its errors (keeps
          // repair attempts within the LLM's per-request token limit).
          if (messages.length > 4) messages.splice(2, messages.length - 4);
          const out = await chatJSON(messages);
          llmMs += Date.now() - t;
          // Record what left the platform (size, destination, redactions), never the content itself.
          await audit(tenant.id, 'system', 'llm.request', {
            job: job.id, provider: providerHost(), model: out.model, attempt: job.attempts,
            bytesSent: messages.reduce((n, m) => n + m.content.length, 0), redactions,
          });
          usage.prompt_tokens += out.usage.prompt_tokens || 0;
          usage.completion_tokens += out.usage.completion_tokens || 0;
          usage.total_tokens += out.usage.total_tokens || 0;
          spec = out.json as Spec;
          messages.push({ role: 'assistant', content: JSON.stringify(spec) });
          // Expose the current draft so the UI can show the code as it is being validated.
          job.result = { ...(job.result ?? {}), draft: spec, draftAttempt: job.attempts };
          step(job, 'generate', 'ok', { ms: Date.now() - t, slug: spec?.slug, title: spec?.title, target: spec?.target, usage: out.usage, model: out.model });
        } catch (e) {
          llmMs += Date.now() - t;
          const msg = (e as Error).message;
          failures.push({ attempt: job.attempts, category: 'llm', errors: [msg] });
          step(job, 'generate', 'error', { error: msg });
          if (/GROQ_API_KEY|daily quota|too large|rejected the API key/.test(msg)) break;
          messages.push({ role: 'user', content: 'Your previous reply was not a valid JSON object. Return ONLY the JSON object.' });
          continue;
        }
      }
      if (!spec || typeof spec !== 'object') spec = {} as Spec;
      if (typeof spec.migration_sql !== 'string') spec.migration_sql = '';

      const skip = Boolean(manualSpec?.__skipStaticChecks && research);
      let errors: string[];
      let compiled: string | undefined;
      if (skip) {
        errors = [];
        compiled = (await compileInSandbox('', spec.frontend_code || 'function App(){return null}')).compiled ?? '';
      } else {
        errors = checkSpec(spec).errors;
        if (!errors.length) ({ errors, compiled } = await compileInSandbox(spec.backend_code, spec.frontend_code));
      }

      let outcome: Outcome;
      if (errors.length) {
        outcome = { ok: false, category: 'static', errors };
      } else {
        step(job, 'static_checks', 'ok');
        if (ablateStaging) {
          step(job, 'staging', 'ok', { ablated: true });
          outcome = { ok: true };
        } else {
          step(job, 'staging', 'running');
          outcome = await stagingTest(job, tenant, spec, compiled!);
        }
        if (outcome.ok) {
          outcome = await deploy(job, tenant, spec, compiled!);
          if (outcome.ok) {
            step(job, 'deploy', 'ok', outcome.extension);
            await audit(tenant.id, job.createdBy || job.mode, 'extension.deploy', { ...outcome.extension, job: job.id, model: job.model });
          }
        }
      }

      if (outcome.ok) {
        job.status = 'succeeded';
        job.result = { extension: outcome.extension, failures, usage, llm_ms: llmMs, total_ms: Date.now() - started, spec, ablation: { repair: ablateRepair, staging: ablateStaging, ui: config.EVOLVE_ABLATE_UICHECK } };
        return;
      }
      failures.push({ attempt: job.attempts, category: outcome.category, errors: outcome.errors });
      step(job, outcome.category, 'error', { errors: outcome.errors });
      if (!manualSpec) {
        const errs = outcome.errors.map((e) => {
          if (!config.LLM_REDACT) return e;
          const r = redact(e);
          redactions += r.count;
          return r.text;
        });
        messages.push({ role: 'user', content: buildRepairMessage(errs) });
      }
    }

    job.status = 'failed';
    job.result = { failures, usage, llm_ms: llmMs, total_ms: Date.now() - started, spec, ablation: { repair: ablateRepair, staging: ablateStaging } };
  } catch (e) {
    console.error(e);
    job.status = 'failed';
    job.result = { failures: [...failures, { category: 'internal', errors: [(e as Error).message] }], usage, total_ms: Date.now() - started, spec };
    step(job, 'internal', 'error', { error: (e as Error).message });
  } finally {
    job.finishedAt = new Date().toISOString();
    await saveJob(job).catch((e) => console.error('saveJob', e.message));
    jobs.delete(job.id);
    saveChains.delete(job.id);
  }
}

/** Record the job and put it on the durable queue. */
export async function startJob({ tenant, prompt, manualSpec, createdBy }: { tenant: string; prompt?: string; manualSpec?: Spec; createdBy?: string }): Promise<Job> {
  const job: Job = {
    id: crypto.randomUUID(),
    tenant,
    prompt: prompt || (manualSpec ? `[manual] ${manualSpec.slug}` : ''),
    mode: manualSpec ? 'manual' : 'llm',
    model: manualSpec ? null : model(),
    status: 'queued',
    attempts: 0,
    steps: [],
    result: null,
    createdBy: createdBy ?? null,
    createdAt: new Date().toISOString(),
  };
  await saveJob(job);
  try {
    await enqueue({ jobId: job.id, manualSpec }, tenant);
  } catch (e) {
    job.status = 'failed';
    job.result = { failures: [{ category: 'internal', errors: [`could not queue the build: ${(e as Error).message}`] }] };
    job.finishedAt = new Date().toISOString();
    await saveJob(job);
  }
  return job;
}

/** Queue handler: (re)load the job record and run the pipeline. */
export async function processFeatureJob(data: FeatureJobData, retryCount: number) {
  const r = await admin.query('SELECT * FROM platform.jobs WHERE id = $1', [data.jobId]);
  const row = r.rows[0];
  if (!row || row.status === 'succeeded' || row.status === 'failed') return; // already finished
  const job: Job = {
    id: row.id, tenant: row.tenant_id, prompt: row.prompt ?? '', mode: row.mode, model: row.model,
    status: 'running', attempts: 0, steps: [], result: null, createdBy: row.created_by, createdAt: new Date(row.created_at).toISOString(),
  };
  if (retryCount > 0) job.steps.push({ at: new Date().toISOString(), attempt: 0, step: 'restarted', status: 'ok', detail: { reason: 'resumed after a worker restart' } });
  jobs.set(job.id, job);
  await saveJob(job);
  await runJob(job, data.manualSpec);
}

export async function getJob(id: string, tenantId?: string) {
  const live = jobs.get(id);
  if (live) return !tenantId || live.tenant === tenantId ? live : null;
  const r = await admin.query('SELECT * FROM platform.jobs WHERE id = $1 AND ($2::text IS NULL OR tenant_id = $2)', [id, tenantId ?? null]);
  return r.rows[0] || null;
}


/**
 * Core-evolution experiment (research). For each tenant with active add-ons: build a staging
 * replica, apply a CANDIDATE core change, then run core regression and every add-on's tests.
 * Nothing touches live schemas. Returns survival per add-on.
 */
export async function checkCoreCandidate(candidateSql: string, tenantIds?: string[]) {
  const tenants = (await admin.query<TenantRow>(
    `SELECT t.* FROM platform.tenants t WHERE EXISTS (SELECT 1 FROM platform.extensions e WHERE e.tenant_id = t.id AND e.status = 'active')
       AND ($1::text[] IS NULL OR t.id = ANY($1)) ORDER BY t.created_at`, [tenantIds?.length ? tenantIds : null])).rows;
  const report: { tenant: string; candidateApplied: boolean; error?: string; coreOk?: boolean; addons: { slug: string; target: string; ok: boolean; failures: string[] }[] }[] = [];
  for (const tenant of tenants) {
    const schema = `stg_${tenant.id}_${crypto.randomBytes(3).toString('hex')}`;
    await admin.query(`CREATE SCHEMA ${schema} AUTHORIZATION ${tenant.db_role}`);
    const client = tenantClient(tenant, schema);
    await client.connect();
    const entry: (typeof report)[number] = { tenant: tenant.id, candidateApplied: false, addons: [] };
    try {
      const migs = await admin.query('SELECT sql FROM platform.migrations WHERE tenant_id = $1 ORDER BY seq', [tenant.id]);
      for (const m of migs.rows) await client.query(m.sql);
      try { await client.query(candidateSql); entry.candidateApplied = true; } catch (e) { entry.error = `candidate failed: ${(e as Error).message}`; }
      if (entry.candidateApplied) {
        entry.coreOk = (await coreContractCheck(client, schema, candidateSql)).length === 0;
        const exts = await activeExtensions(tenant.id);
        await syncTenantRuntime(client, tenant, schema, exts.map((e) => e.target));
        for (const ext of exts) {
          const r = await runSandbox({ mode: 'test', code: ext.backend_code, tests: ext.tests, db: dbCfg(tenant, schema, ext.target), timeoutMs: 15000 });
          entry.addons.push({
            slug: ext.slug, target: ext.target, ok: r.ok,
            failures: r.ok ? [] : r.error ? [r.error] : (r.results ?? []).filter((x) => !x.pass).map((x) => `${x.name}: ${x.reasons.join('; ')}`),
          });
        }
      }
    } catch (e) {
      entry.error = (e as Error).message;
    } finally {
      await client.end().catch(() => {});
      await dropStaging(tenant.db_role, schema).catch(() => {});
    }
    report.push(entry);
  }
  return report;
}
