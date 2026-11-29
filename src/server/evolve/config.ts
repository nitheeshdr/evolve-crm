// Evolve worker configuration. Validated once at startup; exits with a clear
// message if anything required is missing or weak. No secret defaults.
import { z } from 'zod';

const bool = z.enum(['true', 'false']).default('false').transform((v) => v === 'true');
const boolOn = z.enum(['true', 'false']).default('true').transform((v) => v === 'true');
const ident = z.string().regex(/^[a-z_][a-z0-9_]*$/);
const secret = (name: string, min: number) => z.string({ error: `${name} is required` }).min(min, `${name} must be at least ${min} characters`);

const schema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('production'),
  PORT: z.coerce.number().int().positive().default(4000),

  PGHOST: z.string().min(1),
  PGPORT: z.coerce.number().int().positive().default(5432),
  PGDATABASE: ident,
  ENGINE_DB_USER: ident,
  ENGINE_DB_PASSWORD: secret('ENGINE_DB_PASSWORD', 16),
  WEB_DB_USER: ident,

  ENGINE_API_TOKEN: secret('ENGINE_API_TOKEN', 32),
  TENANT_CRED_KEY: z.string().refine((v) => Buffer.from(v, 'base64').length === 32, 'TENANT_CRED_KEY must be 32 bytes, base64-encoded'),
  SANDBOX_URL: z.url(),
  // Refuse to start unless the sandbox reports it runs under gVisor (production hardening).
  SANDBOX_REQUIRE_GVISOR: bool,
  // Headless-browser UI gate (optional; skipped when unset).
  UICHECK_URL: z.url().optional(),

  EVOLVE_RESEARCH_MODE: bool,
  EVOLVE_SEED_DEMO: bool,
  // Ablation switches for the evaluation (Phase 6). Only honoured in research mode.
  EVOLVE_ABLATE_REPAIR: bool,
  EVOLVE_ABLATE_STAGING: bool,
  EVOLVE_ABLATE_UICHECK: bool,

  // Any OpenAI-compatible chat endpoint. Default: Groq. Point it at a self-hosted server
  // (vLLM, Ollama, LM Studio) to keep tenant schemas and requests inside your network.
  LLM_BASE_URL: z.url().default('https://api.groq.com/openai/v1'),
  // Replace e-mail addresses, phone numbers, long digit runs and secret-looking tokens in the
  // request text and error feedback before they leave for the LLM provider.
  LLM_REDACT: boolOn,
  GROQ_API_KEY: z.string().optional().default(''),
  GROQ_MODEL: z.string().min(1),
  // Comma-separated models tried when GROQ_MODEL hits its DAILY quota. tests/paper-eval.sh sets
  // this empty so evaluation data never silently switches models.
  GROQ_FALLBACK_MODELS: z.string().optional().default(''),
  GROQ_MAX_TOKENS: z.coerce.number().int().min(1000).max(64000).default(6000),
  MAX_ATTEMPTS: z.coerce.number().int().min(1).max(6).default(3),

  JOBS_PER_TENANT_PER_DAY: z.coerce.number().int().min(1).default(20),
  CONCURRENT_JOBS_PER_TENANT: z.coerce.number().int().min(1).max(5).default(1),
  FEATURE_WORKERS: z.coerce.number().int().min(1).max(20).default(2),
  JOB_TIMEOUT_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
  SANDBOX_TIMEOUT_MS: z.coerce.number().int().min(1000).max(30000).default(8000),
  // Noisy-neighbour limits for add-on code at runtime.
  RUNTIME_DB_CONNECTIONS: z.coerce.number().int().min(1).max(50).default(5),
  INVOKE_PER_MINUTE_PER_TENANT: z.coerce.number().int().min(1).default(120),
  INVOKE_CONCURRENT_PER_TENANT: z.coerce.number().int().min(1).max(50).default(4),
}).superRefine((c, ctx) => {
  if (c.NODE_ENV === 'production' && c.EVOLVE_RESEARCH_MODE) {
    ctx.addIssue({ code: 'custom', path: ['EVOLVE_RESEARCH_MODE'], message: 'must be false in production' });
  }
});

export type Config = z.infer<typeof schema>;

function load(): Config {
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    console.error('✖ Invalid evolve worker configuration:');
    for (const i of parsed.error.issues) console.error(`  - ${i.path.join('.')}: ${i.message}`);
    process.exit(1);
  }
  return Object.freeze(parsed.data);
}

export const config = load();
