// Durable queue: a worker killed mid-build must not lose the job.
// Starts a REAL (LLM) build, SIGKILLs the worker, restarts it, and waits for the job to finish.
// Run: node tests/queue-recovery.mjs   (needs GROQ_API_KEY)
import { execSync } from 'node:child_process';
import { call, freshTenant, waitJob } from './lib.mjs';

const tenant = await freshTenant('qr');
const { jobId } = await call(`/t/${tenant}/features`, { method: 'POST', body: { prompt: 'Add a page to log field visits with date, company and outcome' } });
for (let i = 0; i < 60; i++) {           // wait until the job is actually being processed
  const j = await call(`/jobs/${jobId}`);
  if (j.status === 'running') break;
  await new Promise((r) => setTimeout(r, 250));
}
console.log('job running → killing the worker (SIGKILL)');
execSync('docker compose kill -s SIGKILL engine', { stdio: 'ignore' });
execSync('docker compose up -d engine', { stdio: 'ignore' });
for (let i = 0; i < 60; i++) { try { await call('/status'); break; } catch { await new Promise((r) => setTimeout(r, 1000)); } }
const t0 = Date.now();
const j = await waitJob(jobId, 400000);
const restarted = (j.steps || []).some((s) => s.step === 'restarted');
console.log(`${j.status === 'succeeded' && restarted ? 'PASS' : 'FAIL'}  job resumed after worker crash — status=${j.status}, restarted=${restarted}, recovered in ${Math.round((Date.now() - t0) / 1000)}s`);
process.exit(j.status === 'succeeded' && restarted ? 0 : 1);
