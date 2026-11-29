import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(' ');
}

type Variant = 'primary' | 'chip' | 'outline' | 'ghost' | 'danger';
const VARIANTS: Record<Variant, string> = {
  primary: 'bg-ink text-paper hover:opacity-90',
  chip: 'bg-hover text-ink hover:bg-press',
  outline: 'border border-line bg-raised text-ink hover:bg-hover',
  ghost: 'text-ink-2 hover:bg-hover hover:text-ink',
  danger: 'text-critical hover:bg-critical-wash',
};

export function Button({ variant = 'primary', className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      {...p}
      className={cx(
        'inline-flex h-8 items-center justify-center gap-1.5 rounded-ctl px-3 text-[13px] font-medium whitespace-nowrap',
        'transition-colors duration-150 disabled:pointer-events-none disabled:opacity-50',
        VARIANTS[variant], className,
      )}
    />
  );
}

export function Input({ className, ...p }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...p}
      className={cx(
        'h-9 w-full rounded-ctl border border-line bg-raised px-3 text-sm text-ink placeholder:text-ink-4',
        'focus:border-line-3 focus:outline-none', className,
      )}
    />
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="text-[13px] font-medium text-ink-2">{label}</span>
      {children}
      {hint && <span className="block text-xs text-ink-4">{hint}</span>}
    </label>
  );
}

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cx('rounded-card border border-line bg-raised p-5', className)}>{children}</div>;
}

export function PageHeader({ icon: Icon, title, subtitle, actions }: { icon?: LucideIcon; title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div>
        {Icon && (
          <div className="mb-4 flex size-14 items-center justify-center rounded-hero border border-line bg-side">
            <Icon className="size-6 text-ink-2" strokeWidth={1.5} />
          </div>
        )}
        <h1 className="text-[30px] leading-tight font-semibold tracking-[-0.022em]">{title}</h1>
        {subtitle && <p className="mt-1 text-base text-ink-3">{subtitle}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}

export function EmptyState({ icon: Icon, title, hint, children }: { icon: LucideIcon; title: string; hint: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-card border border-dashed border-line-2 px-6 py-20 text-center">
      <Icon className="mb-5 size-12 text-ink-4" strokeWidth={1} />
      <h2 className="text-xl font-semibold">{title}</h2>
      <p className="mt-1 max-w-md text-sm text-ink-3">{hint}</p>
      {children && <div className="mt-5">{children}</div>}
    </div>
  );
}

export function Badge({ tone = 'neutral', children }: { tone?: 'neutral' | 'success' | 'coral' | 'critical'; children: ReactNode }) {
  const tones = {
    neutral: 'bg-hover text-ink-2',
    success: 'bg-[color-mix(in_srgb,var(--success)_14%,transparent)] text-success',
    coral: 'bg-coral-wash text-coral',
    critical: 'bg-critical-wash text-critical',
  };
  return <span className={cx('inline-flex h-5 items-center rounded-full px-2 text-xs font-medium', tones[tone])}>{children}</span>;
}
