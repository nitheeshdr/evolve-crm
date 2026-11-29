import { notFound } from 'next/navigation';
import { isAdmin, requireCrm } from '@/lib/crm/context';
import { auditLog } from '@/lib/crm/settings';
import { Card } from '@/components/ui';
import { dateTime, humanize } from '@/components/crm/format';

export const metadata = { title: 'Audit log' };

export default async function AuditPage() {
  const crm = await requireCrm();
  if (!isAdmin(crm)) notFound();
  const rows = await auditLog(crm);
  const name = (id: string | null) => crm.members.find((m) => m.id === id)?.name ?? (id ? 'Former member' : 'System');
  return (
    <Card className="p-0">
      <table className="w-full text-sm">
        <thead><tr className="border-b border-line text-left text-xs text-ink-3">
          <th className="px-4 py-2.5 font-medium">When</th><th className="px-4 py-2.5 font-medium">Who</th><th className="px-4 py-2.5 font-medium">Action</th><th className="px-4 py-2.5 font-medium">Record</th><th className="px-4 py-2.5 font-medium">Details</th>
        </tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-b border-line align-top last:border-0">
              <td className="px-4 py-2 whitespace-nowrap text-ink-3">{dateTime(r.at)}</td>
              <td className="px-4 py-2 whitespace-nowrap">{name(r.actor_id)}</td>
              <td className="px-4 py-2">{humanize(r.action)}</td>
              <td className="px-4 py-2 whitespace-nowrap">{humanize(r.entity)}{r.entity_id ? ` #${r.entity_id}` : ''}</td>
              <td className="max-w-[360px] px-4 py-2"><code className="line-clamp-2 text-xs break-all text-ink-3">{r.changes ? JSON.stringify(r.changes) : ''}</code></td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}
