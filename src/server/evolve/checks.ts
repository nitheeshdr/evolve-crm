// Static policy checks on a generated add-on, before anything is executed.
// A first filter only; real enforcement is the runtime DB role + sandbox.
// This process only inspects the code as text: parsing and compiling it (syntax check, JSX
// transform) happens in the sandbox (compileInSandbox), so untrusted output never reaches a
// parser in the privileged worker.
import { CORE_TABLES, EXTENSIBLE_ENTITIES, RECORD_ENTITIES, REPLACEABLE_MODULES } from '@/shared/core-schema';
import type { Spec, SpecTest } from './types';

const SLUG_RE = /^[a-z][a-z0-9-]{1,39}$/;

export function isValidTarget(t: string): boolean {
  if (t === 'page' || t === 'widget:dashboard') return true;
  const [kind, arg] = t.split(':');
  if (kind === 'replace') return (REPLACEABLE_MODULES as readonly string[]).includes(arg);
  if (kind === 'record-tab') return (RECORD_ENTITIES as readonly string[]).includes(arg);
  if (kind === 'fields') return (EXTENSIBLE_ENTITIES as readonly string[]).includes(arg);
  return false;
}

const BACKEND_FORBIDDEN: [RegExp, string][] = [
  [/\brequire\s*\(/, 'require() is not allowed'],
  [/^\s*import\b|\bimport\s*\(/m, 'import is not allowed'],
  [/\bprocess\b/, '`process` is not allowed'],
  [/\beval\s*\(/, 'eval() is not allowed'],
  [/\bFunction\s*\(/, 'Function() is not allowed'],
  [/\bglobalThis\b/, 'globalThis is not allowed'],
  [/constructor\s*\.\s*constructor|\[\s*['"]constructor['"]\s*\]/, 'constructor access is not allowed'],
];

const core = CORE_TABLES.join('|');
const SQL_FORBIDDEN: [RegExp, string][] = [
  [/\b(GRANT|REVOKE)\b/i, 'GRANT/REVOKE is not allowed'],
  [/\b(CREATE|ALTER|DROP|SET|RESET)\s+ROLE\b|\bSESSION\s+AUTHORIZATION\b/i, 'role changes are not allowed'],
  [/search_path/i, 'changing search_path is not allowed'],
  [/\b(platform|public|auth|app|pg_catalog|information_schema|t_[a-z0-9_]+|stg_[a-z0-9_]+)\s*\./i, 'schema-qualified names are not allowed; use unqualified names'],
  [/\bCREATE\s+EXTENSION\b/i, 'CREATE EXTENSION is not allowed'],
  [/\b(CREATE|DROP|ALTER)\s+SCHEMA\b/i, 'schema DDL is not allowed'],
  [/\bCOPY\b/i, 'COPY is not allowed'],
  [/\bSECURITY\s+DEFINER\b/i, 'SECURITY DEFINER is not allowed'],
  [/\bCREATE\s+(OR\s+REPLACE\s+)?(TRIGGER|RULE|POLICY|EVENT\s+TRIGGER)\b/i, 'triggers/rules/policies are not allowed'],
  [new RegExp(`\\bDROP\\s+(TABLE|VIEW)\\s+(IF\\s+EXISTS\\s+)?[^;]*\\b(${core})\\b`, 'i'), 'core tables cannot be dropped'],
  [new RegExp(`\\bALTER\\s+TABLE\\s+(IF\\s+EXISTS\\s+)?(ONLY\\s+)?(${core})\\b[^;]*\\b(DROP|RENAME|ALTER\\s+COLUMN|DISABLE|OWNER|SET\\s+SCHEMA|ATTACH|DETACH)\\b`, 'i'), 'core tables may only get new columns (ADD COLUMN)'],
  [new RegExp(`\\bTRUNCATE\\b[^;]*\\b(${core})\\b`, 'i'), 'core tables cannot be truncated'],
  [new RegExp(`\\bDELETE\\s+FROM\\s+(${core})\\b|\\bUPDATE\\s+(${core})\\b`, 'i'), 'migrations may not modify or delete core data'],
];

const FRONTEND_FORBIDDEN: [RegExp, string][] = [
  [/^\s*import\b/m, 'import is not allowed in frontend code'],
  [/\brequire\s*\(/, 'require() is not allowed in frontend code'],
  [/\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon/, 'use api() instead of fetch/XHR/WebSocket'],
  [/\b(window\.)?(parent|top|opener)\s*\.|document\.cookie|localStorage|sessionStorage|indexedDB/, 'access to parent window, cookies or storage is not allowed'],
  [/\b(alert|prompt|confirm)\s*\(/, 'alert/prompt/confirm are blocked in the sandbox; use inline UI'],
];

// LLMs often flatten the test shape. Accept common variants and normalise.
function normalizeTest(input: unknown): SpecTest | unknown {
  let t = input;
  if (typeof t === 'string') { try { t = JSON.parse(t); } catch { return t; } }
  if (!t || typeof t !== 'object') return t;
  const o = t as Record<string, any>;
  const req = o.request || o.req || {};
  const exp = o.expect || o.expected || o.expectation || o.response || {};
  const out: SpecTest = {
    name: String(o.name || o.description || 'test'),
    request: {
      method: String(req.method || o.method || 'GET').toUpperCase(),
      query: req.query || o.query || {},
      body: req.body !== undefined ? req.body : (o.body !== undefined ? o.body : null),
    },
    expect: {},
  };
  const status = exp.status ?? o.status ?? o.expectStatus ?? o.expected_status;
  if (status !== undefined) out.expect!.status = Number(status);
  const asrt = exp.assert ?? o.assert ?? o.assertion;
  if (asrt) out.expect!.assert = String(asrt);
  if (!o.request && !o.method && !o.req) out.request = null;
  if (out.expect!.status === undefined && !out.expect!.assert) out.expect = null;
  return out;
}

export function checkSpec(spec: Spec): { errors: string[] } {
  const errors: string[] = [];
  if (!spec || typeof spec !== 'object') return { errors: ['response is not a JSON object'] };
  for (const k of ['slug', 'title', 'target', 'backend_code', 'frontend_code'] as const) {
    if (typeof spec[k] !== 'string' || !spec[k].trim()) errors.push(`missing field "${k}"`);
  }
  if (typeof spec.migration_sql !== 'string') spec.migration_sql = spec.migration_sql ? String(spec.migration_sql) : '';
  if (typeof spec.tests === 'string') { try { spec.tests = JSON.parse(spec.tests); } catch { /* reported below */ } }
  if (!Array.isArray(spec.tests) || spec.tests.length === 0) errors.push('"tests" must be a non-empty array');
  if (errors.length) return { errors };

  if (!SLUG_RE.test(spec.slug)) errors.push(`slug "${spec.slug}" must match ${SLUG_RE}`);
  if (!isValidTarget(spec.target)) {
    errors.push(`invalid target "${spec.target}". Use page | widget:dashboard | replace:<${REPLACEABLE_MODULES.join('|')}> | record-tab:<${RECORD_ENTITIES.join('|')}> | fields:<${EXTENSIBLE_ENTITIES.join('|')}>`);
  }
  if (spec.tests.length > 12) errors.push('at most 12 tests');

  for (const [re, msg] of BACKEND_FORBIDDEN) if (re.test(spec.backend_code)) errors.push(`backend_code: ${msg}`);
  for (const [re, msg] of SQL_FORBIDDEN) if (re.test(spec.migration_sql)) errors.push(`migration_sql: ${msg}`);
  for (const [re, msg] of FRONTEND_FORBIDDEN) if (re.test(spec.frontend_code)) errors.push(`frontend_code: ${msg}`);

  if (!/\bfunction\s+handler\s*\(/.test(spec.backend_code)) errors.push('backend_code must define `async function handler(req)`');
  if (!/\bfunction\s+App\s*\(/.test(spec.frontend_code)) errors.push('frontend_code must define `function App(props)`');
  if (spec.backend_code.length > 60000 || spec.frontend_code.length > 80000 || spec.migration_sql.length > 20000) errors.push('generated code is too large');

  // Models sometimes emit a broken array (a valid test followed by its pieces as loose strings).
  // Keep the well-formed tests; fail only if none are usable.
  const normalized = spec.tests.map(normalizeTest) as SpecTest[];
  const valid = normalized.filter((t) => t && typeof t === 'object' && t.request && t.expect);
  if (!valid.length) {
    errors.push('No usable tests. "tests" must be a JSON array of 2-6 OBJECTS like {"name","request":{"method","query","body"},"expect":{"status","assert"}} (not strings).');
    return { errors };
  }
  spec.tests = valid;
  return { errors };
}
