// Aggregates tests/results/*.json into a paper-ready table (markdown + CSV).
// Run: node tests/analyze-results.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'results');
if (!fs.existsSync(dir)) { console.log('no results yet'); process.exit(0); }
const rows = fs.readdirSync(dir).filter((f) => f.endsWith('.json') && !f.startsWith('summary')).flatMap((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))).filter((r) => r && r.label);
if (!rows.length) { console.log('no results yet'); process.exit(0); }

const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '—');
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0; };
const group = (key) => Object.entries(rows.reduce((m, r) => ((m[r[key]] ||= []).push(r), m), {}));

function table(title, key) {
  const lines = [`### ${title}`, '', '| ' + key + ' | n | success | first-try | target match | median s | median tokens | failure categories |', '|---|---|---|---|---|---|---|---|'];
  for (const [k, rs] of group(key)) {
    const ok = rs.filter((r) => r.status === 'succeeded');
    const fails = {};
    for (const r of rs) for (const c of String(r.failure_path || '').split('>').filter(Boolean)) fails[c] = (fails[c] || 0) + 1;
    lines.push(`| ${k} | ${rs.length} | ${pct(ok.length, rs.length)} | ${pct(ok.filter((r) => r.attempts === 1).length, rs.length)} | ${pct(rs.filter((r) => r.target_match).length, rs.length)} | ${median(rs.map((r) => Number(r.total_s)))} | ${median(rs.map((r) => Number(r.tokens)))} | ${Object.entries(fails).map(([c, n]) => `${c}:${n}`).join(' ') || '—'} |`);
  }
  return lines.join('\n');
}

const md = [`# Evaluation summary (${rows.length} runs)`, '', table('By configuration', 'label'), '', table('By request category', 'category')].join('\n');
fs.writeFileSync(path.join(dir, 'summary.md'), md);
console.log(md);
