// Minimal, dependency-free charts following the dataviz rules:
// single series -> one hue (--data), thin marks, 4px rounded data-ends anchored at the
// baseline, recessive axes, hover tooltip on every mark, values available as text.

type Datum = { label: string; value: number; display?: string; note?: string };

/** Horizontal bar list: magnitude comparison across categories (each row is also a table row). */
export function BarList({ data, ariaLabel }: { data: Datum[]; ariaLabel: string }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <table className="w-full border-separate border-spacing-y-1.5 text-sm" aria-label={ariaLabel}>
      <tbody>
        {data.map((d) => (
          <tr key={d.label} className="group">
            <th scope="row" className="w-[34%] max-w-[160px] truncate pr-3 text-left font-normal text-ink-2">{d.label}</th>
            <td className="relative">
              <div className="h-3.5 w-full rounded-r-[4px] bg-transparent">
                <div className="h-3.5 rounded-r-[4px] bg-data transition-opacity group-hover:opacity-80"
                  style={{ width: `${Math.max(d.value > 0 ? 1.5 : 0, (d.value / max) * 100)}%` }} />
              </div>
              <span role="tooltip" className="pointer-events-none absolute -top-8 left-0 z-10 hidden rounded-ctl bg-ink px-2 py-1 text-xs whitespace-nowrap text-paper shadow-pop group-hover:block">
                {d.label}: {d.display ?? d.value}{d.note ? ` · ${d.note}` : ''}
              </span>
            </td>
            <td className="w-[1%] pl-3 text-right whitespace-nowrap text-ink tabular-nums">{d.display ?? d.value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Vertical columns over time (e.g. revenue by month). */
export function ColumnChart({ data, ariaLabel, height = 180 }: { data: Datum[]; ariaLabel: string; height?: number }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <figure aria-label={ariaLabel}>
      <div className="flex items-end gap-1.5 border-b border-line" style={{ height }}>
        {data.map((d) => (
          <div key={d.label} className="group relative flex h-full flex-1 items-end justify-center">
            <div className="w-full max-w-[28px] rounded-t-[4px] bg-data transition-opacity group-hover:opacity-80"
              style={{ height: `${Math.max(d.value > 0 ? 2 : 0, (d.value / max) * 100)}%` }} />
            <span role="tooltip" className="pointer-events-none absolute bottom-full z-10 mb-1 hidden rounded-ctl bg-ink px-2 py-1 text-xs whitespace-nowrap text-paper shadow-pop group-hover:block">
              {d.label}: {d.display ?? d.value}
            </span>
          </div>
        ))}
      </div>
      <div className="mt-1.5 flex gap-1.5">
        {data.map((d, i) => (
          <span key={d.label} className="flex-1 truncate text-center text-[11px] text-ink-4">{i % Math.ceil(data.length / 8) === 0 ? d.label : ''}</span>
        ))}
      </div>
      <table className="sr-only">
        <caption>{ariaLabel}</caption>
        <tbody>{data.map((d) => <tr key={d.label}><th>{d.label}</th><td>{d.display ?? d.value}</td></tr>)}</tbody>
      </table>
    </figure>
  );
}

/** Stat tile: a single headline number (no chart needed). */
export function Stat({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: 'critical' | 'success' }) {
  return (
    <div className="rounded-card border border-line bg-raised p-4">
      <p className="text-[13px] text-ink-3">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
      {hint && <p className={`mt-1 text-xs ${tone === 'critical' ? 'text-critical' : tone === 'success' ? 'text-success' : 'text-ink-4'}`}>{hint}</p>}
    </div>
  );
}
