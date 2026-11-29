export function money(v: unknown, currency = 'INR') {
  const n = Number(v ?? 0);
  if (!Number.isFinite(n)) return '—';
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency, maximumFractionDigits: 0 }).format(n);
}

export function compactMoney(v: unknown, currency = 'INR') {
  const n = Number(v ?? 0);
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency, notation: 'compact', maximumFractionDigits: 1 }).format(n);
}

export function date(v: unknown) {
  if (!v) return '—';
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function dateTime(v: unknown) {
  if (!v) return '—';
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}

export function relative(v: unknown) {
  if (!v) return '';
  const ms = new Date(String(v)).getTime() - Date.now();
  const abs = Math.abs(ms);
  const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  if (abs < 3600_000) return rtf.format(Math.round(ms / 60_000), 'minute');
  if (abs < 86400_000) return rtf.format(Math.round(ms / 3600_000), 'hour');
  return rtf.format(Math.round(ms / 86400_000), 'day');
}

/** Value for <input type="datetime-local"> in the viewer's local time. */
export function toLocalInput(v: unknown) {
  if (!v) return '';
  const d = new Date(String(v));
  if (Number.isNaN(d.getTime())) return '';
  const off = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - off).toISOString().slice(0, 16);
}

export function toDateInput(v: unknown) {
  if (!v) return '';
  const d = new Date(String(v));
  if (Number.isNaN(d.getTime())) return '';
  const off = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - off).toISOString().slice(0, 10);
}

export function humanize(s: string) {
  return s.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
}
