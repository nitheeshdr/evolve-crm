import { config } from './config';
import type { TenantRow } from './db';
import { runtimeCreds } from './access';
import type { SpecTest } from './types';

export type SandboxTestResult = { name: string; pass: boolean; reasons: string[]; status: number; body: unknown };
export type SandboxResult = {
  ok: boolean;
  error?: string;
  busy?: boolean;
  status?: number;
  body?: unknown;
  results?: SandboxTestResult[];
  logs?: string[];
  ms?: number;
  // mode "check"
  errors?: string[];
  compiled?: string;
};

export type SandboxPayload =
  | { mode: 'invoke'; code: string; request: { method?: string; query?: unknown; body?: unknown }; db: ReturnType<typeof dbCfg>; timeoutMs: number }
  | { mode: 'test'; code: string; tests: SpecTest[]; db: ReturnType<typeof dbCfg>; timeoutMs: number }
  | { mode: 'check'; backendCode: string; frontendCode: string; timeoutMs: number };

async function post(payload: SandboxPayload): Promise<SandboxResult> {
  const r = await fetch(`${config.SANDBOX_URL}/run`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (r.status === 429) return { ok: false, busy: true, error: 'sandbox busy: too many add-on calls running for this workspace' };
  if (!r.ok) return { ok: false, error: `sandbox HTTP ${r.status}` };
  return (await r.json()) as SandboxResult;
}

/**
 * Runtime calls (invoke) fail fast when the sandbox is at its limit; build-time calls
 * (tests, compile checks) wait for a free slot so a busy neighbour cannot fail a build.
 */
export async function runSandbox(payload: SandboxPayload): Promise<SandboxResult> {
  for (let i = 0; ; i++) {
    const out = await post(payload);
    if (!out.busy || payload.mode === 'invoke' || i >= 20) return out;
    await new Promise((res) => setTimeout(res, Math.min(500 * (i + 1), 5000)));
  }
}

/** Untrusted generated code is parsed and compiled in the sandbox, never in this process. */
export async function compileInSandbox(backendCode: string, frontendCode: string): Promise<{ errors: string[]; compiled?: string }> {
  const r = await runSandbox({ mode: 'check', backendCode, frontendCode, timeoutMs: 10000 });
  if (r.errors) return { errors: r.errors, compiled: r.compiled };
  return { errors: [`compile check failed: ${r.error || 'no result'}`] };
}

/**
 * Only one tenant's RUNTIME role is ever sent to the sandbox, per call (never the tenant's owner
 * role): see access.ts for what that role may do.
 */
export function dbCfg(tenant: TenantRow, schema: string, target: string) {
  return { ...runtimeCreds(tenant, target), searchPath: schema, tenant: tenant.id };
}
