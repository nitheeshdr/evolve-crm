import 'server-only';
import { z } from 'zod';

// Validated server configuration. Read lazily (at request time, not build time) so
// images contain no secrets. Missing or weak values throw with a clear message.
const schema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('production'),
  APP_URL: z.url(),
  PGHOST: z.string().min(1),
  PGPORT: z.coerce.number().int().positive().default(5432),
  PGDATABASE: z.string().regex(/^[a-z_][a-z0-9_]*$/),
  WEB_DB_USER: z.string().regex(/^[a-z_][a-z0-9_]*$/),
  WEB_DB_PASSWORD: z.string().min(16, 'WEB_DB_PASSWORD must be at least 16 characters'),
  ENGINE_URL: z.url(),
  ENGINE_API_TOKEN: z.string().min(32, 'ENGINE_API_TOKEN must be at least 32 characters'),
  BETTER_AUTH_SECRET: z.string().min(32, 'BETTER_AUTH_SECRET must be at least 32 characters'),
  GITHUB_CLIENT_ID: z.string().optional().default(''),
  GITHUB_CLIENT_SECRET: z.string().optional().default(''),
  AUTH_RATE_LIMIT_WINDOW_S: z.coerce.number().int().positive().default(60),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(30),
  AUTH_SIGNIN_MAX_PER_MIN: z.coerce.number().int().positive().default(5),
  AUTH_SIGNUP_MAX_PER_MIN: z.coerce.number().int().positive().default(3),
  PAGE_SIZE: z.coerce.number().int().min(5).max(200).default(25),
  INVITE_EXPIRES_HOURS: z.coerce.number().int().min(1).max(720).default(72),
  IMPORT_MAX_ROWS: z.coerce.number().int().min(1).max(20000).default(1000),
  EVOLVE_ALLOW_MEMBERS: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  DEMO_EXPIRE_HOURS: z.coerce.number().int().min(0).max(8760).default(0),
  MAX_ORGS_PER_USER: z.coerce.number().int().positive().default(5),
});

export type Env = z.infer<typeof schema>;

let cached: Env | undefined;

export function env(): Env {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid web configuration: ${msg}`);
  }
  cached = Object.freeze(parsed.data);
  return cached;
}
