'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { ArrowUp, Check, Layers, Loader2, RotateCcw, Sparkles, X } from 'lucide-react';
import { extensionAction, requestFeatureAction } from '@/app/(app)/studio/actions';
import { Badge, Button, cx } from '@/components/ui';
import { Sheet } from '@/components/crm/Sheet';
import { humanize, relative } from '@/components/crm/format';
import { CodeStream } from './CodeStream';

type Spec = { slug: string; title: string; description?: string; target: string; migration_sql: string; backend_code: string; frontend_code: string; tests: unknown };
type Step = { at: string; attempt: number; step: string; status: string; detail?: { errors?: string[]; error?: string; ms?: number } };
type Job = { id: string; status: 'queued' | 'running' | 'succeeded' | 'failed'; attempts: number; steps: Step[]; result?: { spec?: Spec; draft?: Spec; draftAttempt?: number; total_ms?: number; failures?: { category: string; errors: string[] }[] } | null };
export type PastJob = { id: string; prompt: string; status: string; created_at: string; title: string | null; target: string | null; slug: string | null; description: string | null; total_ms: number | null; last_failure: { category: string; errors: string[] } | null };
type Version = { id: string; slug: string; version: number; title: string; target: string; status: string; prompt: string | null; created_at: string };
type Turn = { key: string; prompt: string; jobId?: string; live: boolean; job?: Job; past?: PastJob };

const SUGGESTIONS = [
  'Add GST and PAN number fields to companies',
  'Add a tab on each contact for birthday and anniversary',
  'Create an expense approvals page with approve / reject',
  'Show a dashboard widget of tickets opened this week by priority',
];

const LABEL: Record<string, string> = {
  generate: 'Designing database, backend and interface', static_checks: 'Security policy checks passed', staging: 'Creating a private test copy of your data',
  'staging.migrate': 'Database changes applied to the test copy', 'staging.core_regression': 'Core CRM still works',
  'staging.addon_regression': 'Your other add-ons still work', 'staging.tests': 'Feature tests passed',
  'staging.ui_check': 'Clicked through the interface in a real browser', deploy: 'Deployed to your workspace only',
  ui: 'The interface failed the browser check', queued: 'Waiting in the build queue',
  static: 'Policy check found problems', migration: 'Database change failed', core_regression: 'Would break the core CRM',
  addon_regression: 'Would break another add-on', tests: 'Some feature tests failed', llm: 'AI service error', internal: 'Internal error', replay: 'Replay failed',
};

export function whereItAppears(target: string, slug: string): { label: string; href?: string } {
  const [k, arg] = target.split(':');
  if (k === 'page') return { label: 'a new page in your sidebar', href: `/x/${slug}` };
  if (k === 'widget') return { label: 'a widget on Home', href: '/dashboard' };
  if (k === 'replace') return { label: `your ${humanize(arg)} page (replaced)`, href: `/${arg}` };
  if (k === 'record-tab') return { label: `a tab on every ${humanize(arg).replace(/s$/, '').toLowerCase()}`, href: `/${arg}` };
  if (k === 'fields') return { label: `new fields on ${humanize(arg)}`, href: `/${arg}` };
  return { label: target };
}

/** Text that types itself out once. */
function TypeText({ text, animate, className }: { text: string; animate: boolean; className?: string }) {
  const [n, setN] = useState(animate ? 0 : text.length);
  useEffect(() => {
    if (!animate || n >= text.length) return;
    const id = setTimeout(() => setN((x) => x + 2), 14);
    return () => clearTimeout(id);
  }, [n, text, animate]);
  return <p className={cx(className, n < text.length && 'caret')}>{text.slice(0, n)}</p>;
}

function Avatar() {
  return <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-ink text-paper"><Sparkles className="size-3.5" /></span>;
}

function AssistantTurn({ turn, onUndo, canChange }: { turn: Turn; onUndo: (slug: string) => void; canChange: boolean }) {
  const job = turn.job;
  const spec = job?.result?.spec ?? job?.result?.draft;
  const done = job?.status === 'succeeded' || turn.past?.status === 'succeeded';
  const failed = job?.status === 'failed' || turn.past?.status === 'failed';

  // ---- history (no animation) ----
  if (turn.past && !turn.live) {
    const p = turn.past;
    const where = p.target && p.slug ? whereItAppears(p.target, p.slug) : null;
    return (
      <div className="flex gap-3">
        <Avatar />
        <div className="min-w-0 flex-1 pt-0.5 text-[15px] leading-relaxed">
          {p.status === 'succeeded' && where ? (
            <p>Built <b>{p.title}</b>{p.description ? ` (${p.description.replace(/\.$/, '')})` : ''}. It appears as {where.href ? <Link className="underline underline-offset-4" href={where.href}>{where.label}</Link> : where.label}.</p>
          ) : p.status === 'running' || p.status === 'queued' ? <p className="shimmer-text">Still building…</p> : (
            <p className="text-ink-2">I couldn&apos;t build this safely, so nothing changed. {p.last_failure ? <span className="text-ink-3">({LABEL[p.last_failure.category] ?? p.last_failure.category})</span> : null}</p>
          )}
          <p className="mt-1 text-xs text-ink-4">{relative(p.created_at)}{p.total_ms ? ` · ${(p.total_ms / 1000).toFixed(0)}s` : ''}</p>
        </div>
      </div>
    );
  }

  // ---- live turn ----
  const steps = (job?.steps ?? []).filter((s, i, all) => s.status !== 'running' || i === all.length - 1);
  const attempt = job?.attempts ?? 0;
  const files = spec ? [
    { name: 'migration.sql', code: spec.migration_sql },
    { name: 'backend.js', code: spec.backend_code },
    { name: 'frontend.jsx', code: spec.frontend_code },
    { name: 'tests.json', code: JSON.stringify(spec.tests, null, 2) },
  ].filter((f) => f.code && f.code.trim() && !/^function App\(\w*\)\s*\{\s*return null;?\s*\}$/.test(f.code.trim())) : [];
  const where = spec ? whereItAppears(spec.target, spec.slug) : null;

  return (
    <div className="flex gap-3">
      <span className={cx('inline-flex size-7 shrink-0 self-start rounded-full', !done && !failed && 'anim-breathe')}><Avatar /></span>
      <div className="min-w-0 flex-1 space-y-4 pt-0.5">
        {!spec && !failed && (
          <div className="flex items-center gap-3 text-[15px]">
            <span className="typing-dots" aria-hidden><span /><span /><span /></span>
            <span className="shimmer-text">{job?.status === 'queued' ? 'Waiting for a free builder…' : attempt > 1 ? `Fixing the problems (attempt ${attempt})…` : 'Understanding your request and designing the feature…'}</span>
          </div>
        )}

        {spec && (
          <div className="anim-fade-up">
            <TypeText animate className="text-[15px] leading-relaxed"
              text={`Here's my plan: "${spec.title}". ${spec.description ?? ''} It will show up as ${where?.label}. I'm writing the database change, the backend, the interface and tests, then checking everything on a private copy of your data.`} />
          </div>
        )}

        {spec && <div className="anim-fade-up"><CodeStream key={`${job?.result?.draftAttempt}-${spec.slug}`} files={files} animate={turn.live} /></div>}

        {steps.length > 0 && (
          <ol className="space-y-1.5" aria-live="polite">
            {steps.map((s, i) => (
              <li key={`${s.at}-${i}`} className="anim-fade-up flex items-start gap-2 text-sm" style={{ animationDelay: `${600 + i * 220}ms` }}>
                <span className="mt-0.5">
                  {s.status === 'ok' ? <span className="anim-pop flex size-4 items-center justify-center rounded-full bg-success text-white"><Check className="size-3" strokeWidth={3} /></span>
                    : s.status === 'error' ? <span className="anim-pop flex size-4 items-center justify-center rounded-full bg-critical text-white"><X className="size-3" strokeWidth={3} /></span>
                    : <Loader2 className="size-4 animate-spin text-ink-4" />}
                </span>
                <div className="min-w-0">
                  <span className={cx(s.status === 'running' && 'shimmer-text')}>{LABEL[s.step] ?? humanize(s.step)}</span>
                  {s.attempt > 1 && <span className="ml-1 text-xs text-ink-4">attempt {s.attempt}</span>}
                  {s.detail?.ms ? <span className="ml-1 text-xs text-ink-4">{(s.detail.ms / 1000).toFixed(1)}s</span> : null}
                  {s.detail?.errors?.slice(0, 3).map((e, k) => <p key={k} className="text-xs break-words text-critical">{e}</p>)}
                  {s.detail?.error && <p className="text-xs text-critical">{s.detail.error}</p>}
                </div>
              </li>
            ))}
          </ol>
        )}

        {done && spec && where && (
          <div className="anim-fade-up rounded-card border border-line bg-raised p-4" style={{ animationDelay: `${800 + steps.length * 220}ms` }}>
            <p className="flex items-center gap-2 text-[15px] font-medium"><span className="anim-pop flex size-5 items-center justify-center rounded-full bg-success text-white"><Check className="size-3.5" strokeWidth={3} /></span>{spec.title} is live</p>
            <p className="mt-1 text-sm text-ink-3">Only your workspace has it. Every other customer is unaffected.</p>
            <div className="mt-3 flex gap-2">
              {where.href && <Link href={where.href} className="inline-flex h-8 items-center rounded-ctl bg-ink px-3 text-[13px] font-medium text-paper">Open it</Link>}
              {canChange && <Button variant="outline" onClick={() => onUndo(spec.slug)}><RotateCcw className="size-3.5" />Undo</Button>}
            </div>
          </div>
        )}
        {failed && (
          <div className="anim-fade-up rounded-card border border-line bg-raised p-4 text-sm" style={{ animationDelay: `${800 + steps.length * 220}ms` }}>
            <p className="font-medium">I couldn&apos;t build this safely, so nothing in your workspace changed.</p>
            <p className="mt-1 text-ink-3">Try describing it with a bit more detail (which records, which fields, who uses it).</p>
          </div>
        )}
      </div>
    </div>
  );
}

function AddonsList({ versions, canChange, onChanged }: { versions: Version[]; canChange: boolean; onChanged: () => void }) {
  async function op(slug: string, o: 'activate' | 'deactivate', version?: number) {
    const r = await extensionAction({ slug, op: o, version });
    if (!r.ok) toast.error(r.error); else { toast(o === 'activate' ? `Version ${version} is now live` : 'Add-on disabled'); onChanged(); }
  }
  const grouped = Object.values(versions.reduce<Record<string, Version[]>>((a, v) => { (a[v.slug] ||= []).push(v); return a; }, {}));
  if (!grouped.length) return <p className="text-sm text-ink-4">No add-ons yet. Your workspace runs the standard CRM.</p>;
  return (
    <ul className="divide-y divide-line">
      {grouped.map((vs) => {
        const live = vs.find((v) => v.status === 'active');
        const head = live ?? vs[0];
        const where = whereItAppears(head.target, head.slug);
        return (
          <li key={head.slug} className="py-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-medium">{head.title} {live ? <Badge tone="success">v{live.version} live</Badge> : <Badge>disabled</Badge>}</p>
                <p className="text-xs text-ink-4">{where.href ? <Link href={where.href} className="hover:underline">{humanize(where.label)}</Link> : where.label} · {relative(head.created_at)}</p>
              </div>
              {canChange && live && <Button variant="ghost" className="h-7 text-critical" onClick={() => op(head.slug, 'deactivate')}>Disable</Button>}
            </div>
            {canChange && (
              <div className="mt-2 flex flex-wrap gap-1">
                {vs.map((v) => (
                  <button key={v.id} disabled={v.status === 'active'} onClick={() => op(v.slug, 'activate', v.version)}
                    className={cx('h-6 rounded-full px-2 text-[11px]', v.status === 'active' ? 'bg-ink text-paper' : 'border border-line text-ink-3 hover:bg-hover')}>v{v.version}</button>
                ))}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function StudioChat({ past, versions, canChange, aiEnabled, model, provider, redaction, userName }: {
  past: PastJob[]; versions: Version[]; canChange: boolean; aiEnabled: boolean; model: string; provider: string; redaction: boolean; userName: string;
}) {
  const router = useRouter();
  const [turns, setTurns] = useState<Turn[]>(() => [...past].reverse().map((p) => ({ key: p.id, prompt: p.prompt, past: p, live: false })));
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);

  useEffect(() => { bottom.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [turns]);
  useEffect(() => { const a = area.current; if (a) { a.style.height = 'auto'; a.style.height = `${Math.min(a.scrollHeight, 200)}px`; } }, [input]);

  function poll(key: string, jobId: string) {
    const id = setInterval(async () => {
      const r = await fetch(`/api/evolve/jobs/${jobId}`);
      if (!r.ok) return;
      const job: Job = await r.json();
      setTurns((ts) => ts.map((t) => (t.key === key ? { ...t, job } : t)));
      if (job.status === 'succeeded' || job.status === 'failed') {
        clearInterval(id);
        setBusy(false);
        if (job.status === 'succeeded') router.refresh();
      }
    }, 1200);
  }

  async function send(text?: string) {
    const prompt = (text ?? input).trim();
    if (prompt.length < 5 || busy) return;
    setInput('');
    setBusy(true);
    const key = `new-${Date.now()}`;
    setTurns((ts) => [...ts, { key, prompt, live: true }]);
    const r = await requestFeatureAction(prompt);
    if (!r.ok) {
      setBusy(false);
      setTurns((ts) => ts.filter((t) => t.key !== key));
      setInput(prompt);
      toast.error(r.error);
      return;
    }
    setTurns((ts) => ts.map((t) => (t.key === key ? { ...t, jobId: r.data!.jobId, job: { id: r.data!.jobId, status: 'running', attempts: 0, steps: [] } } : t)));
    poll(key, r.data!.jobId);
  }

  async function undo(slug: string) {
    const r = await extensionAction({ slug, op: 'deactivate' });
    if (!r.ok) toast.error(r.error); else { toast('Undone: add-on disabled'); router.refresh(); }
  }

  function onKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
  }

  const disabled = !canChange || !aiEnabled;
  return (
    <div className="flex h-[calc(100dvh-4rem)] flex-col md:h-[calc(100dvh-6rem)]">
      <header className="flex items-center justify-between pb-3">
        <div className="flex items-center gap-2"><Sparkles className="size-4 text-coral" /><h1 className="text-[15px] font-semibold">Evolve Studio</h1><span className="text-xs text-ink-4">{model}</span></div>
        <Button variant="outline" onClick={() => setDrawer(true)}><Layers className="size-3.5" />Add-ons {versions.filter((v) => v.status === 'active').length ? `(${versions.filter((v) => v.status === 'active').length})` : ''}</Button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[760px] space-y-8 px-1 pb-6">
          {turns.length === 0 && (
            <div className="anim-fade-up flex flex-col items-center pt-[10vh] text-center">
              <span className="anim-glow mb-5 flex size-12 items-center justify-center rounded-full bg-ink text-paper"><Sparkles className="size-5" /></span>
              <h2 className="text-[28px] font-semibold tracking-[-0.02em]">What should your CRM do, {userName.split(' ')[0]}?</h2>
              <p className="mt-2 max-w-md text-ink-3">Describe a feature. I&apos;ll design it, test it on a private copy of your data, and add it to this workspace only.</p>
            </div>
          )}
          {turns.map((t) => (
            <div key={t.key} className="space-y-5">
              <div className="anim-fade-up flex justify-end">
                <p className="max-w-[85%] rounded-[18px] bg-side px-4 py-2.5 text-[15px] whitespace-pre-wrap">{t.prompt}</p>
              </div>
              {(t.job || t.past) ? <AssistantTurn turn={t} onUndo={undo} canChange={canChange} /> : (
                <div className="flex gap-3"><Avatar /><span className="typing-dots pt-2" aria-label="Thinking"><span /><span /><span /></span></div>
              )}
            </div>
          ))}
          <div ref={bottom} />
        </div>
      </div>

      <div className="mx-auto w-full max-w-[760px] px-1 pt-2">
        {turns.length === 0 && !disabled && (
          <div className="mb-3 grid gap-2 sm:grid-cols-2">
            {SUGGESTIONS.map((s, i) => (
              <button key={s} onClick={() => send(s)} style={{ animationDelay: `${i * 60}ms` }}
                className="anim-fade-up rounded-card border border-line bg-raised px-4 py-3 text-left text-sm text-ink-2 transition-colors hover:bg-hover">{s}</button>
            ))}
          </div>
        )}
        {!canChange && <p className="mb-2 text-center text-sm text-ink-3">Only workspace admins can change the product with AI.</p>}
        {canChange && !aiEnabled && <p className="mb-2 text-center text-sm text-critical">The AI service is not configured.</p>}
        <div className="flex items-end gap-2 rounded-[22px] bg-side p-2 pl-4 focus-within:ring-1 focus-within:ring-line-3">
          <textarea ref={area} value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={onKey} rows={1} maxLength={4000}
            disabled={disabled || busy} aria-label="Describe a feature"
            placeholder={busy ? 'Building… you can watch the progress above' : 'Describe a feature for your CRM…'}
            className="max-h-[200px] min-h-[24px] flex-1 resize-none bg-transparent py-1.5 text-[15px] leading-6 focus:outline-none disabled:opacity-60" />
          <button onClick={() => send()} disabled={disabled || busy || input.trim().length < 5} aria-label="Send"
            className="flex size-8 shrink-0 items-center justify-center rounded-full bg-ink text-paper transition-opacity disabled:opacity-30">
            {busy ? <Loader2 className="size-4 animate-spin" /> : <ArrowUp className="size-4" />}
          </button>
        </div>
        <p className="py-2 text-center text-[11px] text-ink-4">
          Changes apply to this workspace only and can be undone anytime from Add-ons.
          {provider && <> Your request and this workspace&apos;s table and column names (no records) are sent to <span className="font-medium">{provider}</span>{redaction ? '; e-mail addresses, phone numbers and keys are removed first.' : '.'}</>}
        </p>
      </div>

      <Sheet open={drawer} onClose={() => setDrawer(false)} title="Your add-ons">
        <AddonsList versions={versions} canChange={canChange} onChanged={() => router.refresh()} />
      </Sheet>
    </div>
  );
}
