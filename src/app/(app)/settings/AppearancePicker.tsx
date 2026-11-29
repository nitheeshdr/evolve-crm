'use client';

import { useState } from 'react';
import { Check } from 'lucide-react';
import { ACCENTS, THEMES, type Accent, type Theme } from '@/lib/theme';
import { cx } from '@/components/ui';

const SWATCH: Record<Accent, string> = {
  default: '#242424', ocean: '#2f6fd0', grove: '#2e7d4f', iris: '#6a4fd6', rose: '#c0396f', teal: '#0f7c78', slate: '#4f6077',
};
const PREVIEW: Record<Theme, { bg: string; side: string; ink: string }> = {
  light: { bg: '#ffffff', side: '#f7f7f7', ink: '#242424' },
  cream: { bg: '#f5f4eb', side: '#efeee5', ink: '#23221e' },
  dark: { bg: '#191919', side: '#202020', ink: '#ebebeb' },
};

function setCookie(k: string, v: string) {
  document.cookie = `${k}=${v}; path=/; max-age=31536000; samesite=lax${location.protocol === 'https:' ? '; secure' : ''}`;
}

export function AppearancePicker({ theme: t0, accent: a0 }: { theme: Theme; accent: Accent }) {
  const [theme, setTheme] = useState(t0);
  const [accent, setAccent] = useState(a0);

  function pickTheme(t: Theme) {
    const el = document.documentElement;
    el.classList.remove(...THEMES);
    el.classList.add(t);
    setCookie('theme', t);
    setTheme(t);
  }
  function pickAccent(a: Accent) {
    if (a === 'default') document.documentElement.removeAttribute('data-accent');
    else document.documentElement.setAttribute('data-accent', a);
    setCookie('accent', a);
    setAccent(a);
  }

  return (
    <div className="space-y-6">
      <div className="grid max-w-xl grid-cols-3 gap-3">
        {THEMES.map((t) => (
          <button key={t} onClick={() => pickTheme(t)} aria-pressed={theme === t}
            className={cx('rounded-card border p-2 text-left transition-colors', theme === t ? 'border-ink' : 'border-line hover:border-line-2')}>
            <div className="flex h-16 overflow-hidden rounded-md border border-line" style={{ background: PREVIEW[t].bg }}>
              <div className="w-1/4" style={{ background: PREVIEW[t].side }} />
              <div className="flex-1 space-y-1.5 p-2">
                <div className="h-1.5 w-3/4 rounded" style={{ background: PREVIEW[t].ink }} />
                <div className="h-1.5 w-1/2 rounded opacity-40" style={{ background: PREVIEW[t].ink }} />
              </div>
            </div>
            <p className="mt-2 text-[13px] font-medium capitalize">{t}</p>
          </button>
        ))}
      </div>
      <div>
        <p className="mb-2 text-[13px] font-medium text-ink-2">Accent</p>
        <div className="flex flex-wrap gap-2">
          {ACCENTS.map((a) => (
            <button key={a} onClick={() => pickAccent(a)} aria-pressed={accent === a} title={a}
              className="flex size-8 items-center justify-center rounded-full border border-line"
              style={{ background: SWATCH[a] }}>
              {accent === a && <Check className="size-4 text-white" />}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
