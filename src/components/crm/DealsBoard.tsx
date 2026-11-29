'use client';

import Link from 'next/link';
import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { moveDealAction } from '@/app/(app)/actions';
import { cx } from '@/components/ui';
import { compactMoney, date } from './format';

type Stage = { id: string; name: string; probability: number; kind: 'open' | 'won' | 'lost' };
type Deal = { id: string; title: string; value: number; stage_id: string; owner_id: string | null; expected_close: string | null; company: string | null; contact: string | null };
type Drag = { id: string; startX: number; startY: number; dx: number; dy: number; active: boolean };

/**
 * Kanban board. Pointer-event drag (mouse, touch and pen) plus keyboard moves
 * (focus a card, press left/right arrow).
 */
export function DealsBoard({ stages, deals: initial, members }: { stages: Stage[]; deals: Deal[]; members: Record<string, string> }) {
  const [deals, setDeals] = useState(initial);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const suppressClick = useRef(false);
  const router = useRouter();

  async function move(id: string, stageId: string) {
    const prev = deals;
    const deal = deals.find((d) => d.id === id);
    if (!deal || deal.stage_id === stageId) return;
    const position = deals.filter((d) => d.stage_id === stageId).length + 1;
    setDeals((ds) => ds.map((d) => (d.id === id ? { ...d, stage_id: stageId } : d)));
    const res = await moveDealAction({ id, stageId, position });
    if (!res.ok) { setDeals(prev); toast.error(res.error); return; }
    toast(`Moved to ${stages.find((s) => s.id === stageId)?.name}`);
    router.refresh();
  }

  // Look beneath the dragged card (which sits under the pointer) for the stage column.
  const stageAt = (x: number, y: number) => {
    for (const el of document.elementsFromPoint(x, y)) {
      if (el.closest('[data-dragging]')) continue;
      const st = (el.closest('[data-stage]') as HTMLElement | null)?.dataset.stage;
      if (st) return st;
    }
    return null;
  };

  function onPointerDown(e: PointerEvent, id: string) {
    if (e.button !== 0) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDrag({ id, startX: e.clientX, startY: e.clientY, dx: 0, dy: 0, active: false });
  }
  function onPointerMove(e: PointerEvent) {
    if (!drag) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    const active = drag.active || Math.hypot(dx, dy) > 6;
    setDrag({ ...drag, dx, dy, active });
    if (active) setOver(stageAt(e.clientX, e.clientY));
  }
  function onPointerUp(e: PointerEvent) {
    if (!drag) return;
    if (drag.active) {
      suppressClick.current = true;
      const target = stageAt(e.clientX, e.clientY);
      if (target) move(drag.id, target);
    }
    setDrag(null);
    setOver(null);
  }

  function onKey(e: KeyboardEvent, d: Deal) {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const i = stages.findIndex((s) => s.id === d.stage_id);
    const next = stages[i + (e.key === 'ArrowRight' ? 1 : -1)];
    if (next) { e.preventDefault(); move(d.id, next.id); }
  }

  return (
    <div className="overflow-x-auto pb-4">
      <div className="flex min-w-max gap-3">
        {stages.map((s) => {
          const list = deals.filter((d) => d.stage_id === s.id);
          const total = list.reduce((a, d) => a + Number(d.value), 0);
          return (
            <section key={s.id} aria-label={s.name} data-stage={s.id}
              className={cx('flex w-[230px] flex-col rounded-card border bg-side p-2 transition-colors', over === s.id ? 'border-line-3 bg-hover' : 'border-line')}>
              <header className="flex items-baseline justify-between px-1.5 pt-1 pb-2">
                <h3 className="text-[13px] font-semibold">{s.name} <span className="font-normal text-ink-4">{list.length}</span></h3>
                <span suppressHydrationWarning className="text-xs text-ink-3 tabular-nums">{compactMoney(total)}</span>
              </header>
              <div className="flex min-h-[120px] flex-col gap-2">
                {list.map((d) => {
                  const dragging = drag?.id === d.id && drag.active;
                  return (
                    <article key={d.id} tabIndex={0} onKeyDown={(e) => onKey(e, d)}
                      onPointerDown={(e) => onPointerDown(e, d.id)} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
                      onPointerCancel={() => { setDrag(null); setOver(null); }}
                      style={dragging ? { transform: `translate(${drag.dx}px, ${drag.dy}px) rotate(1.5deg)`, zIndex: 20, position: 'relative' } : undefined}
                      data-dragging={dragging || undefined}
                      className={cx('touch-none rounded-ctl border border-line bg-raised p-3 text-sm select-none',
                        dragging ? 'cursor-grabbing shadow-pop' : 'cursor-grab shadow-[0_1px_0_var(--line)]')}
                      aria-label={`${d.title}, ${s.name}. Use left and right arrows to move.`}>
                      <Link href={`/deals/${d.id}`} draggable={false} className="font-medium hover:underline underline-offset-4"
                        onClick={(e) => { if (suppressClick.current) { e.preventDefault(); suppressClick.current = false; } }}>{d.title}</Link>
                      <p className="mt-0.5 text-xs text-ink-3">{d.company ?? d.contact ?? '—'}</p>
                      <div className="mt-2 flex items-center justify-between text-xs">
                        <span suppressHydrationWarning className="font-medium tabular-nums">{compactMoney(d.value)}</span>
                        <span suppressHydrationWarning className="text-ink-4">{d.expected_close ? date(d.expected_close) : members[d.owner_id ?? ''] ?? ''}</span>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
