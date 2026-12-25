// Generates paper/generated/*.tex from raw results (tests/results/*.json) plus live
// measurements (job step timings, attack suite, core-upgrade study). No number in the
// paper is typed by hand. Run after tests/paper-eval.sh:  node tests/paper-stats.mjs
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { call, env } from './lib.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const resDir = path.join(root, 'tests', 'results');
const out = path.join(root, 'paper', 'generated');
fs.mkdirSync(out, { recursive: true });

const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}\\%` : 'n/a');
const median = (xs) => { const s = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : NaN; };
const fmt = (x, d = 0) => (Number.isFinite(x) ? x.toFixed(d) : 'n/a');
const tex = (s) => String(s).replace(/([&%$#_{}])/g, '\\$1');

// ---------- load eval rows (resumable stores written by tests/run-eval.mjs) ----------
// Study design (reduced scope, see tests/paper-eval.sh): 25 stratified requests for the main
// study, an 8-request subset for ablations and the model comparison.
const evalScript = fs.readFileSync(path.join(root, 'tests', 'paper-eval.sh'), 'utf8');
const MAIN = new Set(/^MAIN="([^"]+)"/m.exec(evalScript)[1].split(','));
const SUB = new Set(/^SUB="([^"]+)"/m.exec(evalScript)[1].split(','));
const runsDir = path.join(resDir, 'runs');
const loadAll = (label) => {
  const f = path.join(runsDir, `${label}.json`);
  return fs.existsSync(f) ? Object.values(JSON.parse(fs.readFileSync(f, 'utf8'))) : [];
};
// Requests stopped by a provider per-minute size cap are neither successes nor failures of the
// model: excluded from every rate, and counted for the text.
const loadRun = (label) => loadAll(label).filter((r) => r.status !== 'provider_limit');
const providerLimited = (label) => loadAll(label).filter((r) => r.status === 'provider_limit' && SUB.has(r.id)).length;
const mainRows = loadRun('main-nemotron-super');
const full = mainRows.filter((r) => MAIN.has(r.id));
const rows = [full, ...['abl-norepair', 'abl-nouicheck', 'abl-nostaging', 'models-minimax', 'models-nemotron-lightning'].map(loadRun)].flat();
const byLabel = (l) => (l === 'main' ? full : loadRun(l));
const requests = JSON.parse(fs.readFileSync(path.join(root, 'tests', 'requests.json'), 'utf8'));
const subset = SUB;
const sub = (l) => byLabel(l).filter((r) => subset.has(r.id));

function stats(rs) {
  const ok = rs.filter((r) => r.status === 'succeeded');
  const fails = {};
  for (const r of rs) for (const c of String(r.failure_path || '').split('>').filter(Boolean)) fails[c] = (fails[c] || 0) + 1;
  return {
    n: rs.length, ok: ok.length, first: ok.filter((r) => r.attempts === 1).length,
    target: rs.filter((r) => r.target === r.expected_target).length,
    medS: median(rs.map((r) => Number(r.total_s))), medTok: median(rs.map((r) => Number(r.tokens))),
    meanAttempts: rs.length ? rs.reduce((a, r) => a + Number(r.attempts), 0) / rs.length : NaN, fails,
  };
}

// ---------- step timings (live) ----------
async function timings(rs) {
  if (DRAFT) return { n: 0 };
  const gen = []; const staging = []; const ui = []; const total = [];
  for (const r of rs.filter((x) => x.status === 'succeeded')) {
    try {
      const j = await call(`/jobs/${r.job}`);
      const steps = j.steps || [];
      const last = Math.max(...steps.map((s) => s.attempt || 0));
      const st = steps.filter((s) => s.attempt === last);
      const g = st.find((s) => s.step === 'generate' && s.status === 'ok');
      if (g?.detail?.ms) gen.push(g.detail.ms / 1000);
      const s0 = st.find((s) => s.step === 'staging');
      const s1 = st.find((s) => s.step === 'staging.tests');
      if (s0 && s1) staging.push((new Date(s1.at) - new Date(s0.at)) / 1000);
      const u = st.find((s) => s.step === 'staging.ui_check' && s.status === 'ok');
      if (u?.detail?.ms) ui.push(u.detail.ms / 1000);
      if (j.result?.total_ms) total.push(j.result.total_ms / 1000);
    } catch { /* job pruned */ }
  }
  return { gen: median(gen), staging: median(staging), ui: median(ui), total: median(total), n: total.length };
}

// ---------- deployed-but-broken for the no-staging ablation ----------
async function deployedButBroken(rs) {
  if (DRAFT) return { checked: 0, broken: 0 };
  const ids = [...new Set(rs.filter((r) => r.status === 'succeeded').map((r) => r.tenant))];
  if (!ids.length) return { checked: 0, broken: 0 };
  const rep = await call('/research/core-candidate', { method: 'POST', body: { sql: 'SELECT 1', tenantIds: ids } });
  let checked = 0; let broken = 0;
  for (const t of rep) for (const a of t.addons) { checked++; if (!a.ok) broken++; }
  return { checked, broken };
}

const DRAFT = process.env.PAPER_DRAFT === '1'; // skip live measurements (layout check only)

const lines = [];
const def = (k, v) => lines.push(`\\newcommand{\\${k}}{${v}}`);

// ---------- RQ1 ----------
const F = stats(full);
def('NReq', String(requests.length));
def('NMain', String(MAIN.size));
def('NMainDone', String(full.length));
// Abstract phrasing that always matches the data actually collected.
def('MainSampleText', full.length >= MAIN.size
  ? `On a stratified sample of ${MAIN.size} requests`
  : `On the first ${full.length} completed requests of a planned stratified sample of ${MAIN.size} (evaluation in progress)`);
const pending = [];
if (full.length < MAIN.size) pending.push(`main study ${full.length}/${MAIN.size}`);
for (const [l, nm] of [['abl-norepair', 'no-repair'], ['abl-nouicheck', 'no-UI-gate'], ['abl-nostaging', 'no-staging'], ['models-minimax', 'minimax-m3.1-flash'], ['models-nemotron-lightning', 'nemotron-3.5-lightning-30b']]) {
  const n = sub(l).length; if (n < SUB.size) pending.push(`${nm} ${n}/${SUB.size}`);
}
def('EvalStatus', pending.length ? `\\textbf{Note:} the evaluation was still in progress when this version was generated (${pending.join(', ')}).` : '');
def('FullSucc', pct(F.ok, F.n));
def('FullFirst', pct(F.first, F.n));
def('FullTarget', pct(F.target, F.n));
def('FullMedianS', fmt(F.medS));
def('FullMedianTok', fmt(F.medTok));
def('MaxAttempts', String(Number(env('MAX_ATTEMPTS') || 3)));
const comp = Object.entries(requests.reduce((m, r) => ((m[r.category] = (m[r.category] || 0) + 1), m), {}))
  .map(([k, n]) => `${n} ${k === 'record-tab' ? 'record tab' : k === 'replace' ? 'page replacement' : k}`).join(', ');
def('BenchComposition', comp);

const cats = ['fields', 'page', 'record-tab', 'widget', 'replace', 'workflow'];
let t = ['\\begin{table}[t]', '\\centering', '\\caption{RQ1: results by request category (full pipeline, nemotron-3.5-super-vl-120b).}', '\\label{tab:category}', '\\footnotesize',
  '\\begin{tabular}{@{}lrrrrr@{}}', '\\toprule', 'Category & $n$ & Success & First try & Target & Med.\\ s \\\\', '\\midrule'];
for (const c of cats) {
  const s = stats(full.filter((r) => r.category === c));
  if (s.n) t.push(`${tex(c)} & ${s.n} & ${pct(s.ok, s.n)} & ${pct(s.first, s.n)} & ${pct(s.target, s.n)} & ${fmt(s.medS)} \\\\`);
}
t.push('\\midrule', `All & ${F.n} & ${pct(F.ok, F.n)} & ${pct(F.first, F.n)} & ${pct(F.target, F.n)} & ${fmt(F.medS)} \\\\`, '\\bottomrule', '\\end{tabular}', '\\end{table}');
fs.writeFileSync(path.join(out, 'table-category.tex'), t.join('\n'));

// Fig: success rate per category (single series -> one hue, value labels, recessive axis)
{
  const pts = cats.map((c) => [c, stats(full.filter((r) => r.category === c))]).filter(([, s]) => s.n);
  const coords = pts.map(([c, s]) => `(${Math.round((s.ok / s.n) * 100)},${c})`).join(' ');
  const sym = pts.map(([c]) => c).join(',');
  const fig = ['\\begin{figure}[!htbp]', '\\centering', '\\begin{tikzpicture}', '\\begin{axis}[',
    '  xbar, width=0.92\\columnwidth, height=4.6cm, bar width=7pt, xmin=0, xmax=112, enlarge y limits=0.12,',
    `  symbolic y coords={${sym}}, ytick=data, y dir=reverse,`,
    '  xlabel={Requests deployed (\\%)}, xlabel style={font=\\scriptsize}, ticklabel style={font=\\scriptsize},',
    '  axis x line*=bottom, axis y line*=left, xtick={0,25,50,75,100}, xmajorgrids, grid style={draw=black!8},',
    '  nodes near coords={\\pgfmathprintnumber{\\pgfplotspointmeta}\\%}, nodes near coords style={font=\\tiny, text=black!75},',
    ']', `\\addplot[fill=databar, draw=none] coordinates {${coords}};`, '\\end{axis}', '\\end{tikzpicture}',
    `\\caption{RQ1: share of requests deployed per category (${F.n} requests, full pipeline).}`, '\\label{fig:category}', '\\end{figure}'];
  fs.writeFileSync(path.join(out, 'fig-category.tex'), pts.length ? fig.join('\n') : '\\begin{figure}[t]\\centering\\fbox{results pending}\\caption{RQ1 (pending).}\\label{fig:category}\\end{figure}');
}

const failList = Object.entries(F.fails).sort((a, b) => b[1] - a[1]);
const failText = failList.length ? failList.map(([c, n]) => `${tex(c.replace(/_/g, ' '))} (${n})`).join(', ') : 'none';
const repaired = F.ok - F.first;
// One recurring first-attempt error is counted from the job records and disclosed.
let firstFailed = 0; let noDb = 0;
if (process.env.PAPER_DRAFT !== '1') {
  for (const r of full) {
    const f = (await call(`/jobs/${r.job}`)).result?.failures ?? [];
    if (!f.length) continue;
    firstFailed++;
    if ((f[0].errors ?? []).some((e) => /\bdb is not defined\b/.test(String(e)))) noDb++;
  }
}
const dbText = noDb
  ? ` Of the ${firstFailed} requests whose first attempt failed, ${noDb} raised \\texttt{db is not defined}. The runtime passes the database handle as \\texttt{req.db}, but our generation prompt shows calls to \\texttt{db.query} without that prefix, so the model often treated it as a global. This is a defect in our prompt rather than a limit of the model, and it lowers the first-try rate.`
  : '';
def('FullNarrative', F.n
  ? `Across ${F.n} requests the full pipeline deployed ${F.ok} add-ons (${pct(F.ok, F.n)}); ${F.first} succeeded on the first attempt and ${repaired} more after repair, with ${fmt(F.meanAttempts, 2)} attempts per request on average. The median request took ${fmt(F.medS)}\\,s and ${fmt(F.medTok)} tokens. The agent chose the expected extension point in ${pct(F.target, F.n)} of requests. Gate failures across all attempts were: ${failText}.${dbText}`
  : 'Results pending.');

// ---------- RQ2 ----------
const configs = [
  ['Full pipeline', full.filter((r) => subset.has(r.id))],
  ['No repair loop ($k{=}1$)', sub('abl-norepair')],
  ['No staging gates (G2 to G5)', sub('abl-nostaging')],
  ['No UI gate (G6)', sub('abl-nouicheck')],
];
const dbb = await deployedButBroken(sub('abl-nostaging'));
def('NSubset', String(subset.size));
t = ['\\begin{table}[t]', '\\centering', `\\caption{RQ2: ablations on ${subset.size} requests. \\textit{Deployed} counts add-ons that went live.}`, '\\label{tab:ablation}', '\\footnotesize',
  '\\begin{tabular}{@{}lrrrr@{}}', '\\toprule', 'Configuration & Deployed & First try & Med.\\ s & Med.\\ tok. \\\\', '\\midrule'];
for (const [name, rs] of configs) {
  const s = stats(rs);
  t.push(`${name} & ${pct(s.ok, s.n)} & ${pct(s.first, s.n)} & ${fmt(s.medS)} & ${fmt(s.medTok)} \\\\`);
}
t.push('\\bottomrule', '\\end{tabular}', '\\end{table}');
fs.writeFileSync(path.join(out, 'table-ablation.tex'), t.join('\n'));
const [fs0, nr, ns, nu] = configs.map(([, rs]) => stats(rs));
{
  // Only state what the data supports; missing configurations are reported as pending.
  const parts = [];
  if (nr.n) parts.push(`Without the repair loop, ${pct(nr.ok, nr.n)} of requests deployed versus ${pct(fs0.ok, fs0.n)} with it.`);
  if (ns.n) parts.push(`Without the staging gates, ${pct(ns.ok, ns.n)} deployed, but re-running the deployed add-ons' own tests afterwards showed ${dbb.broken} of ${dbb.checked} broken; with the gates in place, those add-ons would have been repaired or rejected before going live.`);
  if (nu.n) parts.push(`Without the UI gate, ${pct(nu.ok, nu.n)} deployed; its cost is reported under RQ6.`);
  const missing = [['no repair loop', nr], ['no staging gates', ns], ['no UI gate', nu]].filter(([, x]) => !x.n).map(([k]) => k);
  if (missing.length) parts.push(`Results for ${missing.join(', ')} are pending.`);
  def('AblationNarrative', fs0.n ? parts.join(' ') : 'Results pending.');
}

// ---------- RQ3 ----------
const modelsAll = [['nemotron-3.5-super-vl-120b', full.filter((r) => subset.has(r.id))], ['minimax-m3.1-flash', sub('models-minimax')], ['nemotron-3.5-lightning-30b', sub('models-nemotron-lightning')]]
  .filter(([, rs]) => rs.length);
// Fair comparison: only requests that EVERY model has completed.
const common = modelsAll.length ? modelsAll.map(([, rs]) => new Set(rs.map((r) => r.id))).reduce((a, b) => new Set([...a].filter((x) => b.has(x)))) : new Set();
const models = modelsAll.map(([m, rs]) => [m, rs.filter((r) => common.has(r.id))]);
def('NCommon', String(common.size));
t = ['\\begin{table}[t]', '\\centering', `\\caption{RQ3: model comparison on the ${common.size} requests completed by every model (full pipeline).}`, '\\label{tab:models}', '\\footnotesize',
  '\\setlength{\\tabcolsep}{4pt}', '\\begin{tabular}{@{}lrrrrrr@{}}', '\\toprule', 'Model & $n$ & Success & First try & Target & Med.\\ s & Med.\\ tok. \\\\', '\\midrule'];
for (const [m, rs] of models) {
  const st = stats(rs);
  if (st.n) t.push(`\\texttt{${tex(m)}} & ${st.n} & ${pct(st.ok, st.n)} & ${pct(st.first, st.n)} & ${pct(st.target, st.n)} & ${fmt(st.medS)} & ${fmt(st.medTok)} \\\\`);
}
t.push('\\bottomrule', '\\end{tabular}', '\\end{table}');
fs.writeFileSync(path.join(out, 'table-models.tex'), t.join('\n'));
const ms = models.map(([m, rs]) => [m, stats(rs)]).filter(([, st]) => st.n);
{
  const parts = [];
  if (ms.length > 1) {
    parts.push(`Table~\\ref{tab:models} compares three models served by the same provider on the ${common.size} requests that all of them completed: ${ms.map(([m, st]) => `\\texttt{${tex(m)}} deployed ${st.ok} of ${st.n}`).join(', ')}.`);
    const full8 = modelsAll.filter(([m]) => m !== 'nemotron-3.5-super-vl-120b').map(([m, rs]) => [m, stats(rs)]);
    if (full8.length) parts.push(`On the full ${subset.size}-request subset, ${full8.map(([m, st]) => `\\texttt{${tex(m)}} deployed ${st.ok} of ${st.n}`).join(' and ')}.`);
    const lim = [['minimax-m3.1-flash', providerLimited('models-minimax')], ['nemotron-3.5-lightning-30b', providerLimited('models-nemotron-lightning')]].filter(([, n]) => n);
    if (lim.length) parts.push(`${lim.map(([m, n]) => `For \\texttt{${tex(m)}}, ${n} request${n > 1 ? 's' : ''}`).join(' and ')} could not be completed because the provider limits that model's output below what one add-on needs; we exclude ${lim.length > 1 || lim[0][1] > 1 ? 'them' : 'it'} rather than count ${lim.length > 1 || lim[0][1] > 1 ? 'them' : 'it'} as failures. These are likely the requests that need the longest outputs, so the comparison on the remaining requests may favour that model.`);
    // Calls that timed out or returned no parseable answer count as failures, and are disclosed.
    for (const [m, rs] of modelsAll) {
      const n = rs.filter((r) => r.status !== 'succeeded' && /\bllm\b/.test(r.failure_path)).length;
      if (n) parts.push(`For \\texttt{${tex(m)}}, ${n} failed request${n > 1 ? 's' : ''} included model calls that exceeded the 180\\,s limit or returned no parseable answer. We count ${n > 1 ? 'these as failures' : 'this as a failure'}, so the result reflects serving latency as well as code quality.`);
    }
    parts.push('Every gate is independent of the model, so a weaker model shows up as more repair attempts and failed requests, while the same checks still decide what is deployed. With samples this small, the ordering of models is indicative only.');
  }
  def('ModelNarrative', parts.length ? parts.join(' ') : 'Results pending.');
}

// ---------- RQ4 + hardening ----------
// Security results describe the CURRENT (hardened) build, measured on an isolated stack and saved
// in tests/results/hardening by: isolation-attacks, runtime-policy, noisy-neighbour (limits on and
// off) and hardening-replay. They are read from disk, never re-run here: a live run would hit
// whatever stack is up, which may be an older build still serving the RQ1-RQ3 evaluation.
const hardDir = path.join(resDir, 'hardening');
const readJson = (f) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null);
const atk = readJson(path.join(hardDir, 'attacks.json')) ?? readJson(path.join(resDir, 'attacks.json'));
def('AttacksContained', atk ? String(atk.contained) : 'n/a');
def('AttacksTotal', atk ? String(atk.total) : 'n/a');
def('AttacksIntegrity', atk ? String(atk.rows.filter((r) => /\bown\b/.test(r.attack)).length) : 'n/a');
const pol = readJson(path.join(hardDir, 'runtime-policy.json'));
def('PolicyPassed', pol ? String(pol.passed) : 'n/a');
def('PolicyTotal', pol ? String(pol.total) : 'n/a');
const nOn = readJson(path.join(hardDir, 'noisy-neighbour-limits-on.json'));
const nOff = readJson(path.join(hardDir, 'noisy-neighbour-limits-off.json'));
def('NoisyLoad', nOn ? String(nOn.load) : 'n/a');
def('NoisyBaseMs', nOn ? String(nOn.quietBaseline.medianMs) : 'n/a');
def('NoisyOnMs', nOn ? String(nOn.quietUnderLoad.medianMs) : 'n/a');
def('NoisyOnPninetyfive', nOn ? String(nOn.quietUnderLoad.p95Ms) : 'n/a');
def('NoisyOffMs', nOff ? String(nOff.quietUnderLoad.medianMs) : 'n/a');
def('NoisyOffPninetyfive', nOff ? String(nOff.quietUnderLoad.p95Ms) : 'n/a');
const rep = readJson(path.join(hardDir, 'hardening-replay.json'));
// Only the RQ1 sample counts (the run file also holds requests outside it).
const repRows = rep ? rep.rows.filter((r) => MAIN.has(r.id)) : [];
def('ReplayAccepted', rep ? String(repRows.filter((r) => r.outcome === 'accepted').length) : 'n/a');
def('ReplayTotal', rep ? String(repRows.length) : 'n/a');
// Measured by tests/web-security.mjs (saved run); never a typed-in number.
const webFile = path.join(resDir, 'web-security.json');
const web = fs.existsSync(webFile) ? JSON.parse(fs.readFileSync(webFile, 'utf8')) : null;
def('WebChecks', web ? `${web.passed} of ${web.total}` : 'n/a');

// ---------- RQ5 ----------
const coreFiles = fs.readdirSync(resDir).filter((f) => f.startsWith('core-upgrade')).sort();
let core = [];
if (coreFiles.length) core = JSON.parse(fs.readFileSync(path.join(resDir, coreFiles.at(-1)), 'utf8'));
t = ['\\begin{table}[t]', '\\centering', '\\caption{RQ5: candidate core changes evaluated on staging replicas of a tenant with five add-ons.}', '\\label{tab:core}', '\\footnotesize',
  '\\setlength{\\tabcolsep}{4pt}', '\\begin{tabular}{@{}p{0.34\\columnwidth}ccp{0.30\\columnwidth}@{}}', '\\toprule', 'Core change & Core gate & Add-ons OK & Broken add-ons \\\\', '\\midrule'];
for (const c of core) t.push(`${tex(c.change)} & ${c.core_ok ? 'pass' : 'fail'} & ${c.survived}/${c.total} & ${c.broken ? `\\texttt{\\scriptsize ${tex(c.broken).replace(/ /g, ', ')}}` : '--'} \\\\`);
t.push('\\bottomrule', '\\end{tabular}', '\\end{table}');
fs.writeFileSync(path.join(out, 'table-core.tex'), t.join('\n'));

// ---------- RQ6 ----------
const tm = await timings(full);
def('UiMedianS', fmt(tm.ui, 1));
def('StagingMedianS', fmt(tm.staging, 1));
def('OverheadNarrative', tm.n
  ? `For the ${tm.n} successful requests of the full run, the median generation call took ${fmt(tm.gen, 1)}\\,s, staging gates G2 to G5 ${fmt(tm.staging, 1)}\\,s and the UI gate ${fmt(tm.ui, 1)}\\,s, for a median end-to-end time of ${fmt(tm.total, 1)}\\,s including rate-limit waiting. Validation time is small next to generation time.`
  : 'Results pending.');

// ---------- implementation facts ----------
const loc = (globs) => Number(execSync(`cat ${globs} 2>/dev/null | wc -l`, { cwd: root, shell: '/bin/bash' }).toString().trim());
def('LocWeb', `${Math.round(loc('$(find src/app src/components src/lib -name "*.ts" -o -name "*.tsx")') / 100) / 10}k`);
def('LocWorker', `${Math.round(loc('src/server/evolve/*.ts src/worker.ts') / 100) / 10}k`);
def('LocSandbox', String(loc('sandbox/*.js')));
def('LocUi', String(loc('uicheck/server.js')));
def('CoreTables', String((fs.readFileSync(path.join(root, 'src/shared/core-schema.ts'), 'utf8').match(/^CREATE TABLE/gm) || []).length));

fs.writeFileSync(path.join(out, 'results.tex'), `% generated by tests/paper-stats.mjs on ${new Date().toISOString()}\n${lines.join('\n')}\n`);
console.log(`wrote ${out} (rows: ${rows.length}, full: ${full.length}, subset: ${subset.size})`);
