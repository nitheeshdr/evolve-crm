import { env } from './env';
import { migrate } from './lib/migrate';
import { startDemoCleanup } from './lib/demo-cleanup';
import { assertCoreSchemaInSync } from './shared/db/sync-check';

/** Node-only startup: validate config and migrate, or exit (fail closed). */
export async function startup() {
  try {
    env();
    assertCoreSchemaInSync(); // typed Drizzle schema must match the SQL core migrations
    await migrate();
    startDemoCleanup();
  } catch (e) {
    console.error(`✖ web startup failed: ${e instanceof Error ? e.message : e}`);
    process.exit(1);
  }
}
