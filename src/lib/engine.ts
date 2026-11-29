import 'server-only';
import { env } from '@/env';

/** Server-only client for the Evolve engine. The token never reaches the browser. */
export async function engine<T>(path: string, init: { method?: string; body?: unknown; actor?: string } = {}): Promise<T> {
  const e = env();
  const r = await fetch(`${e.ENGINE_URL}${path}`, {
    method: init.method ?? 'GET',
    headers: {
      'content-type': 'application/json',
      'x-engine-token': e.ENGINE_API_TOKEN,
      ...(init.actor ? { 'x-actor': init.actor } : {}),
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    cache: 'no-store',
    signal: AbortSignal.timeout(30000),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`engine ${r.status}: ${(data as { error?: string }).error ?? 'error'}`);
  return data as T;
}
