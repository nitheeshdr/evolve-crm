// Evolve worker entry point: platform migrations, core upgrades for all tenants,
// then the internal HTTP API. Built with esbuild into dist/worker.cjs.
import { config } from './server/evolve/config';
import { waitForDb } from './server/evolve/db';
import { migratePlatform } from './server/evolve/migrations';
import { ensureDemoTenants, upgradeAllTenants } from './server/evolve/tenants';
import { processFeatureJob } from './server/evolve/pipeline';
import { startQueue, stopQueue } from './server/evolve/queue';
import { createServer, setSandboxRuntime } from './server/evolve/server';
import { model, providerHost } from './server/evolve/llm';

/** Ask the sandbox which kernel it runs on; optionally refuse to run without gVisor. */
async function checkSandboxRuntime() {
  let runtime = 'unreachable';
  for (let i = 0; i < 30; i++) {
    try {
      const r = await fetch(`${config.SANDBOX_URL}/health`, { signal: AbortSignal.timeout(3000) });
      runtime = String(((await r.json()) as { runtime?: string }).runtime ?? 'unknown');
      break;
    } catch { await new Promise((res) => setTimeout(res, 1000)); }
  }
  setSandboxRuntime(runtime);
  if (runtime === 'gvisor') console.log('sandbox runtime: gVisor');
  else if (config.SANDBOX_REQUIRE_GVISOR) throw new Error(`SANDBOX_REQUIRE_GVISOR=true but the sandbox reports runtime "${runtime}"`);
  else console.warn(`sandbox runtime: ${runtime} (not gVisor; generated code shares the host kernel)`);
}

async function main() {
  await waitForDb();
  await checkSandboxRuntime();
  await migratePlatform();
  await upgradeAllTenants();
  if (config.EVOLVE_SEED_DEMO) await ensureDemoTenants();
  await startQueue(processFeatureJob);
  const server = createServer().listen(config.PORT, () => console.log(
    `evolve worker on :${config.PORT} (env=${config.NODE_ENV}, model=${model()}, llm=${providerHost()}, ai=${Boolean(config.GROQ_API_KEY)}, research=${config.EVOLVE_RESEARCH_MODE})`,
  ));
  // Graceful shutdown: stop taking jobs, let running builds finish (pg-boss retries the rest).
  for (const sig of ['SIGTERM', 'SIGINT'] as const) {
    process.once(sig, async () => { console.log(`${sig}: draining`); server.close(); await stopQueue(); process.exit(0); });
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
