import { getTableColumns, getTableName } from 'drizzle-orm';
import { CORE_COLUMNS, CORE_MIGRATIONS } from '@/shared/core-schema';
import { coreTables } from './schema';

/**
 * Fail fast if the typed Drizzle schema and the SQL core migrations disagree.
 * Checks (1) the column lists in CORE_COLUMNS and (2) that every Drizzle column name
 * appears in the core migration SQL for its table.
 */
export function assertCoreSchemaInSync() {
  const problems: string[] = [];
  const sqlText = CORE_MIGRATIONS.map((m) => m.sql).join('\n');
  for (const table of Object.values(coreTables)) {
    const name = getTableName(table);
    const cols = Object.values(getTableColumns(table)).map((c) => c.name);
    const listed = CORE_COLUMNS[name];
    if (listed) {
      for (const c of listed) if (!cols.includes(c)) problems.push(`${name}.${c} is in CORE_COLUMNS but not in the Drizzle schema`);
      for (const c of cols) if (!listed.includes(c)) problems.push(`${name}.${c} is in the Drizzle schema but not in CORE_COLUMNS`);
    }
    const block = new RegExp(`CREATE TABLE ${name} \\(([\\s\\S]*?)\\n\\);`).exec(sqlText)?.[1] ?? '';
    if (!block) problems.push(`table ${name} not found in core migrations`);
    for (const c of cols) if (block && !new RegExp(`^\\s*${c}\\s`, 'm').test(block)) problems.push(`${name}.${c} not found in core migration SQL`);
  }
  if (problems.length) throw new Error(`Drizzle schema out of sync with core migrations:\n - ${problems.join('\n - ')}`);
}
