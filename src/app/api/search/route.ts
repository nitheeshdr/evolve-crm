import { NextResponse, type NextRequest } from 'next/server';
import { requireCrm } from '@/lib/crm/context';
import { tx } from '@/lib/crm/data';

export const dynamic = 'force-dynamic';

// Search across core records of the caller's workspace (tenant from session only).
export async function GET(req: NextRequest) {
  const raw = (req.nextUrl.searchParams.get('q') ?? '').trim().slice(0, 80);
  if (raw.length < 2) return NextResponse.json({ results: [] });
  const crm = await requireCrm();
  const like = `%${raw.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
  const results = await tx(crm, async (c) => (await c.query(
    `(SELECT 'contacts' AS type, id::text, first_name || COALESCE(' ' || last_name, '') AS title, email AS sub FROM contacts
       WHERE first_name ILIKE $1 OR last_name ILIKE $1 OR email ILIKE $1 OR phone ILIKE $1 LIMIT 5)
     UNION ALL
     (SELECT 'companies', id::text, name, domain FROM companies WHERE name ILIKE $1 OR domain ILIKE $1 LIMIT 5)
     UNION ALL
     (SELECT 'deals', id::text, title, NULL FROM deals WHERE title ILIKE $1 LIMIT 5)
     UNION ALL
     (SELECT 'leads', id::text, name, company_name FROM leads WHERE name ILIKE $1 OR company_name ILIKE $1 OR email ILIKE $1 LIMIT 5)
     UNION ALL
     (SELECT 'tickets', id::text, subject, status FROM tickets WHERE subject ILIKE $1 LIMIT 5)
     UNION ALL
     (SELECT 'quotes', id::text, number || ' · ' || title, status FROM quotes WHERE number ILIKE $1 OR title ILIKE $1 LIMIT 5)`,
    [like])).rows);
  return NextResponse.json({ results });
}
