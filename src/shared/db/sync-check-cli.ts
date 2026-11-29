import { assertCoreSchemaInSync } from './sync-check';

try {
  assertCoreSchemaInSync();
  console.log('✔ Drizzle schema matches the core SQL migrations');
} catch (e) {
  console.error(`✖ ${(e as Error).message}`);
  process.exit(1);
}
