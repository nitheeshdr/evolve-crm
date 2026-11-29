// Durable feature-build queue (pg-boss, stored in Postgres schema "pgboss").
// - jobs survive worker restarts and are retried once if a worker dies mid-build
// - groupConcurrency enforces "N concurrent builds per workspace" across all workers
// - localConcurrency caps builds per worker process
import { PgBoss } from 'pg-boss';
import { config } from './config';
import type { Spec } from './types';

export const FEATURE_QUEUE = 'feature-build';
export type FeatureJobData = { jobId: string; manualSpec?: Spec };

let boss: PgBoss | null = null;

export async function startQueue(handler: (data: FeatureJobData, retryCount: number) => Promise<void>) {
  boss = new PgBoss({
    host: config.PGHOST,
    port: config.PGPORT,
    database: config.PGDATABASE,
    user: config.ENGINE_DB_USER,
    password: config.ENGINE_DB_PASSWORD,
    schema: 'pgboss',
    max: 4,
    application_name: 'evolve-worker',
    superviseIntervalSeconds: 15, // how often dead-worker (missed heartbeat) jobs are detected and retried
  });
  boss.on('error', (e: Error) => console.error('queue error:', e.message));
  await boss.start();
  const queueOptions = {
    retryLimit: 1,            // one retry if a worker crashes or the job expires
    retryDelay: 10,
    expireInSeconds: config.JOB_TIMEOUT_SECONDS,
    heartbeatSeconds: 30,     // a dead worker's job is retried after ~30s, not after the full timeout
    retentionSeconds: 7 * 86400,
    deleteAfterSeconds: 7 * 86400,
  };
  try {
    await boss.createQueue(FEATURE_QUEUE, queueOptions);
  } catch (e) {
    if (!/exist/i.test((e as Error).message)) throw e;
  }
  await boss.updateQueue(FEATURE_QUEUE, queueOptions); // apply option changes to an existing queue
  await boss.work<FeatureJobData>(FEATURE_QUEUE, {
    localConcurrency: config.FEATURE_WORKERS,
    groupConcurrency: config.CONCURRENT_JOBS_PER_TENANT,
    pollingIntervalSeconds: 1,
  }, async ([job]) => {
    await handler(job.data, job.retryCount);
  });
  console.log(`queue ready (${FEATURE_QUEUE}: ${config.FEATURE_WORKERS} per worker, ${config.CONCURRENT_JOBS_PER_TENANT} per workspace)`);
}

export async function enqueue(data: FeatureJobData, tenantId: string) {
  if (!boss) throw new Error('queue not started');
  const id = await boss.send(FEATURE_QUEUE, data, { group: { id: tenantId } });
  if (!id) throw new Error('could not enqueue job');
  return id;
}

export async function stopQueue() {
  await boss?.stop({ graceful: true, timeout: 30000 }).catch(() => {});
}
