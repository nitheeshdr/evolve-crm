export type SpecTest = {
  name: string;
  request: { method: string; query: Record<string, unknown>; body: unknown } | null;
  expect: { status?: number; assert?: string } | null;
};

/** An add-on as produced by the LLM (or supplied manually in research mode). */
export type Spec = {
  slug: string;
  title: string;
  description?: string;
  target: string;
  migration_sql: string;
  backend_code: string;
  frontend_code: string;
  tests: SpecTest[];
  __skipStaticChecks?: boolean;  // research-mode only
  __skipUiCheck?: boolean;       // research-mode only
};

export type FailureCategory =
  | 'llm' | 'static' | 'replay' | 'migration' | 'core_regression'
  | 'addon_regression' | 'tests' | 'ui' | 'deploy' | 'internal';

export type Outcome =
  | { ok: true; extension?: { id: string; slug: string; version: number }; ms?: number }
  | { ok: false; category: FailureCategory; errors: string[] };

export type JobStep = { at: string; attempt: number; step: string; status: 'ok' | 'error' | 'running'; detail?: unknown };

export type Job = {
  id: string;
  tenant: string;
  prompt: string;
  mode: 'llm' | 'manual';
  model: string | null;
  status: 'queued' | 'running' | 'succeeded' | 'failed';
  attempts: number;
  steps: JobStep[];
  result: Record<string, unknown> | null;
  createdBy: string | null;
  createdAt: string;
  finishedAt?: string;
};
