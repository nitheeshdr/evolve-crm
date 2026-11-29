'use client';

import { useEffect, useMemo, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { cx } from '@/components/ui';

// Minimal, safe syntax highlighter: tokens become React text nodes (never innerHTML).
const RULES: [RegExp, string][] = [
  [/^(\/\/[^\n]*|--[^\n]*|\/\*[\s\S]*?\*\/)/, 'tok-com'],
  [/^("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)/, 'tok-str'],
  [/^\b\d+(\.\d+)?\b/, 'tok-num'],
  [/^\b(async|await|function|return|const|let|var|if|else|for|of|in|new|try|catch|throw|true|false|null|undefined|CREATE|TABLE|ALTER|ADD|COLUMN|IF|NOT|EXISTS|PRIMARY|KEY|REFERENCES|SELECT|FROM|WHERE|INSERT|INTO|VALUES|UPDATE|SET|DELETE|ORDER|BY|GROUP|JOIN|LEFT|ON|AS|AND|OR|DEFAULT|GENERATED|ALWAYS|IDENTITY|bigint|text|int|numeric|date|timestamptz|boolean|RETURNING|LIMIT)\b/, 'tok-kw'],
  [/^<\/?[A-Za-z][\w.]*/, 'tok-tag'],
];

function highlight(code: string) {
  const out: { t: string; c?: string }[] = [];
  let i = 0;
  let plain = '';
  while (i < code.length) {
    const rest = code.slice(i);
    let hit = false;
    if (/[\w<\/'"`\-]/.test(code[i]) && (i === 0 || !/\w/.test(code[i - 1]) || /['"`]/.test(code[i]))) {
      for (const [re, c] of RULES) {
        const m = re.exec(rest);
        if (m) { if (plain) { out.push({ t: plain }); plain = ''; } out.push({ t: m[0], c }); i += m[0].length; hit = true; break; }
      }
    }
    if (!hit) { plain += code[i]; i++; }
  }
  if (plain) out.push({ t: plain });
  return out;
}

/** Types the code out progressively (fast), then shows it fully highlighted. */
export function CodeStream({ files, animate }: { files: { name: string; code: string }[]; animate: boolean }) {
  const [tab, setTab] = useState(0);
  const [shown, setShown] = useState(animate ? 0 : Infinity);
  const [copied, setCopied] = useState(false);
  const code = files[tab]?.code || '(no changes)';

  useEffect(() => { setShown(animate ? 0 : Infinity); }, [tab, animate, code]);
  useEffect(() => {
    if (!animate || shown >= code.length) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) { setShown(Infinity); return; }
    const id = setTimeout(() => setShown((n) => n + Math.max(12, Math.ceil(code.length / 90))), 16);
    return () => clearTimeout(id);
  }, [shown, code, animate]);

  const visible = code.slice(0, shown);
  const tokens = useMemo(() => highlight(visible), [visible]);
  const done = shown >= code.length;

  return (
    <div className="overflow-hidden rounded-card border border-line bg-side">
      <div className="flex items-center justify-between border-b border-line px-2">
        <div className="flex">
          {files.map((f, i) => (
            <button key={f.name} onClick={() => setTab(i)}
              className={cx('-mb-px border-b-2 px-3 py-2 font-mono text-xs', i === tab ? 'border-ink text-ink' : 'border-transparent text-ink-3 hover:text-ink')}>{f.name}</button>
          ))}
        </div>
        <button onClick={() => { navigator.clipboard.writeText(code); setCopied(true); setTimeout(() => setCopied(false), 1200); }}
          className="flex h-7 items-center gap-1 rounded-ctl px-2 text-xs text-ink-3 hover:bg-hover" aria-label="Copy code">
          {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}{copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="max-h-[340px] overflow-auto p-4 font-mono text-[12px] leading-[1.6] break-words whitespace-pre-wrap">
        <code className={cx(!done && 'caret')}>{tokens.map((t, i) => (t.c ? <span key={i} className={t.c}>{t.t}</span> : t.t))}</code>
      </pre>
    </div>
  );
}
