import 'server-only';
import { authDb, db } from './db';
import { engine } from './engine';
import { env } from '@/env';

/**
 * Public-demo hygiene: delete workspaces (and their isolated tenants) older than
 * DEMO_EXPIRE_HOURS, plus users left without any workspace. Disabled when 0.
 */
export async function cleanupExpiredDemos() {
  const hours = env().DEMO_EXPIRE_HOURS;
  if (!hours) return { orgs: 0 };
  const old = (await authDb().query(
    `SELECT id FROM organization WHERE "createdAt" < now() - make_interval(hours => $1) LIMIT 200`, [hours])).rows;
  let n = 0;
  for (const { id } of old) {
    try {
      const t = (await db().query('SELECT tenant_id FROM app.org_tenant WHERE org_id = $1', [id])).rows[0];
      if (t) await engine(`/tenants/${t.tenant_id}`, { method: 'DELETE', actor: 'demo-cleanup' });
      await db().query('DELETE FROM app.org_tenant WHERE org_id = $1', [id]);
      const c = await authDb().connect();
      try {
        await c.query('BEGIN');
        await c.query('DELETE FROM invitation WHERE "organizationId" = $1', [id]);
        await c.query('DELETE FROM member WHERE "organizationId" = $1', [id]);
        await c.query('UPDATE session SET "activeOrganizationId" = NULL WHERE "activeOrganizationId" = $1', [id]);
        await c.query('DELETE FROM organization WHERE id = $1', [id]);
        await c.query('COMMIT');
      } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
      n++;
    } catch (e) {
      console.error(`demo cleanup failed for org ${id}: ${(e as Error).message}`);
    }
  }
  // Users with no remaining workspace and older than the window.
  await authDb().query(
    `DELETE FROM "user" u WHERE u."createdAt" < now() - make_interval(hours => $1)
       AND NOT EXISTS (SELECT 1 FROM member m WHERE m."userId" = u.id)`, [hours]);
  if (n) console.log(`demo cleanup: removed ${n} expired workspaces`);
  return { orgs: n };
}

let started = false;
export function startDemoCleanup() {
  if (started || !env().DEMO_EXPIRE_HOURS) return;
  started = true;
  const tick = () => cleanupExpiredDemos().catch((e) => console.error('demo cleanup', e.message));
  setTimeout(tick, 30_000);
  setInterval(tick, 15 * 60_000).unref();
}
