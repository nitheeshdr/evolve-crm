'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Search } from 'lucide-react';
import { ALL_NAV } from '@/lib/nav';
import { cx } from '@/components/ui';

type Result = { type: string; id: string; title: string; sub: string | null };
type Item = { key: string; label: string; hint: string; href: string };

const HREF: Record<string, (id: string) => string> = {
  contacts: (id) => `/contacts/${id}`, companies: (id) => `/companies/${id}`, deals: (id) => `/deals/${id}`,
  tickets: (id) => `/tickets/${id}`, quotes: (id) => `/quotes/${id}`, leads: () => '/leads',
};

export function CommandPalette({ extraPages = [] }: { extraPages?: { label: string; href: string }[] }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Result[]>([]);
  const [active, setActive] = useState(0);
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setOpen((v) => !v); }
      if (e.key === 'Escape') setOpen(false);
    };
    const onOpen = () => setOpen(true);
    window.addEventListener('keydown', onKey);
    window.addEventListener('open-command-palette', onOpen);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('open-command-palette', onOpen); };
  }, []);

  useEffect(() => { if (open) { setQ(''); setResults([]); setActive(0); setTimeout(() => inputRef.current?.focus(), 0); } }, [open]);

  useEffect(() => {
    if (q.trim().length < 2) { setResults([]); return; }
    const ctl = new AbortController();
    const t = setTimeout(async () => {
      try {
        const r = await fetch(`/api/search?q=${encodeURIComponent(q)}`, { signal: ctl.signal });
        if (r.ok) setResults((await r.json()).results);
      } catch { /* aborted */ }
    }, 150);
    return () => { clearTimeout(t); ctl.abort(); };
  }, [q]);

  const items: Item[] = useMemo(() => {
    const needle = q.toLowerCase();
    const pages = [...ALL_NAV.map((n) => ({ label: n.label, href: n.href })), ...extraPages,
      { label: 'Products', href: '/products' }, { label: 'Team', href: '/settings/team' }]
      .filter((p) => !needle || p.label.toLowerCase().includes(needle))
      .map((p) => ({ key: `nav:${p.href}`, label: p.label, hint: 'Go to', href: p.href }));
    const recs = results.map((r) => ({ key: `${r.type}:${r.id}`, label: r.title, hint: `${r.type.replace(/s$/, '')}${r.sub ? ` · ${r.sub}` : ''}`, href: HREF[r.type]?.(r.id) ?? '/' }));
    return [...recs, ...pages].slice(0, 14);
  }, [q, results, extraPages]);

  function go(i: number) {
    const it = items[i];
    if (!it) return;
    setOpen(false);
    router.push(it.href);
  }

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center px-4 pt-[12vh]" role="dialog" aria-modal="true" aria-label="Search">
      <div className="absolute inset-0 bg-black/25" onClick={() => setOpen(false)} />
      <div className="relative w-full max-w-[560px] overflow-hidden rounded-dlg border border-line bg-raised shadow-pop">
        <div className="flex items-center gap-2 border-b border-line px-4">
          <Search className="size-4 text-ink-4" />
          <input ref={inputRef} value={q} onChange={(e) => { setQ(e.target.value); setActive(0); }} maxLength={80}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, items.length - 1)); }
              if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
              if (e.key === 'Enter') { e.preventDefault(); go(active); }
            }}
            placeholder="Search contacts, deals, tickets… or jump to a page" aria-label="Search"
            className="h-12 flex-1 bg-transparent text-[15px] focus:outline-none" />
          <kbd className="rounded border border-line px-1.5 text-[11px] text-ink-4">esc</kbd>
        </div>
        <ul className="max-h-[50vh] overflow-y-auto p-1.5" role="listbox">
          {items.length === 0 && <li className="px-3 py-6 text-center text-sm text-ink-4">No results</li>}
          {items.map((it, i) => (
            <li key={it.key} role="option" aria-selected={i === active}>
              <button onMouseEnter={() => setActive(i)} onClick={() => go(i)}
                className={cx('flex h-10 w-full items-center justify-between gap-3 rounded-ctl px-3 text-left text-sm', i === active && 'bg-hover')}>
                <span className="truncate">{it.label}</span>
                <span className="shrink-0 text-xs text-ink-4 capitalize">{it.hint}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
