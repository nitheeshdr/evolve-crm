'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cx } from '@/components/ui';

export function SettingsTabs({ admin }: { admin: boolean }) {
  const path = usePathname();
  const tabs = [
    { href: '/settings', label: 'General' },
    { href: '/settings/team', label: 'Team' },
    { href: '/settings/pipeline', label: 'Pipeline' },
    { href: '/settings/data', label: 'Import & export' },
    ...(admin ? [{ href: '/settings/audit', label: 'Audit log' }] : []),
  ];
  return (
    <nav className="mb-6 flex gap-5 overflow-x-auto border-b border-line" aria-label="Settings">
      {tabs.map((t) => (
        <Link key={t.href} href={t.href} aria-current={path === t.href ? 'page' : undefined}
          className={cx('-mb-px shrink-0 border-b-2 pb-2.5 text-[13px] font-medium', path === t.href ? 'border-ink text-ink' : 'border-transparent text-ink-3 hover:text-ink')}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
