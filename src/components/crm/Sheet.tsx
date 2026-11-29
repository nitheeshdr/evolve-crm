'use client';

import { useEffect, type ReactNode } from 'react';
import { X } from 'lucide-react';

/** Right-side panel (design spec: ~620px, slides over content). */
export function Sheet({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0 bg-black/25" onClick={onClose} />
      <div className={`absolute inset-y-0 right-0 flex w-full flex-col border-l border-line bg-raised shadow-pop ${wide ? 'max-w-[860px]' : 'max-w-[560px]'}`}>
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-line px-5">
          <h2 className="text-base font-semibold">{title}</h2>
          <button onClick={onClose} className="flex size-8 items-center justify-center rounded-ctl text-ink-3 hover:bg-hover" aria-label="Close">
            <X className="size-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-5">{children}</div>
      </div>
    </div>
  );
}
