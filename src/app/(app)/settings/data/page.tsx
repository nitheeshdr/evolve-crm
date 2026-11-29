import { Download } from 'lucide-react';
import { env } from '@/env';
import { Card } from '@/components/ui';
import { ImportForm } from '../SettingsForms';

export const metadata = { title: 'Import & export' };
const EXPORTS = ['contacts', 'companies', 'leads', 'deals', 'activities', 'tickets', 'products'];

export default function DataPage() {
  return (
    <div className="space-y-4">
      <ImportForm maxRows={env().IMPORT_MAX_ROWS} />
      <Card>
        <h2 className="text-[15px] font-semibold">Export to CSV</h2>
        <p className="mb-4 text-sm text-ink-3">Includes fields added by your AI add-ons. Cells are escaped so spreadsheets will not run formulas from your data.</p>
        <div className="flex flex-wrap gap-2">
          {EXPORTS.map((e) => (
            <a key={e} href={`/api/export/${e}`} className="inline-flex h-8 items-center gap-1.5 rounded-ctl border border-line px-3 text-[13px] font-medium capitalize hover:bg-hover">
              <Download className="size-3.5" />{e}
            </a>
          ))}
        </div>
      </Card>
    </div>
  );
}
