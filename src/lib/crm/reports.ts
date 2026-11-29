import 'server-only';
import type { Crm } from './context';
import { tx } from './data';

export async function reports(crm: Crm, days: number) {
  const d = Math.max(7, Math.min(days, 730));
  return tx(crm, async (c) => {
    const q = async (sql: string, p: unknown[] = []) => (await c.query(sql, p)).rows;
    const funnel = await q(`SELECT s.name, s.kind, count(d.id)::int AS n, COALESCE(sum(d.value),0)::float AS value
      FROM pipeline_stages s LEFT JOIN deals d ON d.stage_id = s.id GROUP BY s.id ORDER BY s.position`);
    const win = (await q(`SELECT
        count(*) FILTER (WHERE s.kind='won')::int AS won, count(*) FILTER (WHERE s.kind='lost')::int AS lost,
        COALESCE(avg(d.value) FILTER (WHERE s.kind='won'),0)::float AS avg_won,
        COALESCE(avg(EXTRACT(EPOCH FROM (d.closed_at - d.created_at))/86400) FILTER (WHERE s.kind='won'),0)::float AS cycle_days
      FROM deals d JOIN pipeline_stages s ON s.id = d.stage_id WHERE d.closed_at > now() - make_interval(days => $1)`, [d]))[0];
    const revenue = await q(`SELECT to_char(m, 'Mon YY') AS label,
        COALESCE((SELECT sum(d.value) FROM deals d JOIN pipeline_stages s ON s.id=d.stage_id
                   WHERE s.kind='won' AND date_trunc('month', d.closed_at) = m),0)::float AS value
      FROM generate_series(date_trunc('month', now()) - interval '11 months', date_trunc('month', now()), interval '1 month') m ORDER BY m`);
    const byOwner = await q(`SELECT d.owner_id, count(*)::int AS n,
        COALESCE(sum(d.value) FILTER (WHERE s.kind='won'),0)::float AS won,
        COALESCE(sum(d.value) FILTER (WHERE s.kind='open'),0)::float AS open
      FROM deals d JOIN pipeline_stages s ON s.id=d.stage_id GROUP BY d.owner_id ORDER BY won DESC, open DESC`);
    const sources = await q(`SELECT source, count(*)::int AS n,
        count(*) FILTER (WHERE status='converted')::int AS converted, COALESCE(avg(score),0)::float AS score
      FROM leads WHERE created_at > now() - make_interval(days => $1) GROUP BY source ORDER BY n DESC`, [d]);
    const activity = await q(`SELECT owner_id, count(*)::int AS n FROM activities
      WHERE done_at > now() - make_interval(days => $1) GROUP BY owner_id ORDER BY n DESC`, [d]);
    const tickets = await q(`SELECT priority, count(*) FILTER (WHERE status IN ('open','pending'))::int AS open,
        count(*) FILTER (WHERE status IN ('open','pending') AND sla_due_at < now())::int AS breached,
        COALESCE(avg(EXTRACT(EPOCH FROM (resolved_at - created_at))/3600) FILTER (WHERE resolved_at IS NOT NULL),0)::float AS hours
      FROM tickets GROUP BY priority ORDER BY array_position(ARRAY['urgent','high','medium','low'], priority)`);
    return { funnel, win, revenue, byOwner, sources, activity, tickets, days: d };
  });
}
