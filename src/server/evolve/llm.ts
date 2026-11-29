import { config } from './config';

// Any OpenAI-compatible endpoint (Groq by default; a self-hosted server keeps data in-house).
const CHAT_URL = `${config.LLM_BASE_URL.replace(/\/+$/, '')}/chat/completions`;

/** Where tenant schemas and requests are sent (shown in the Studio and written to the audit log). */
export function providerHost(): string {
  return new URL(config.LLM_BASE_URL).host;
}

export type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string };
export type Usage = { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };

/** A key is required for the hosted default; a self-hosted endpoint may not need one. */
export function aiEnabled(): boolean {
  return Boolean(config.GROQ_API_KEY) || providerHost() !== 'api.groq.com';
}

export function model(): string {
  return config.GROQ_MODEL;
}

function extractJSON(text: string): unknown {
  try { return JSON.parse(text); } catch { /* fall through */ }
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenced) { try { return JSON.parse(fenced[1]); } catch { /* fall through */ } }
  const a = text.indexOf('{');
  const b = text.lastIndexOf('}');
  if (a >= 0 && b > a) return JSON.parse(text.slice(a, b + 1));
  throw new Error('model did not return JSON');
}

// Groq says e.g. "Please try again in 12.345s" or "in 1m2.5s".
function retryDelayMs(r: Response, text: string, i: number): number {
  const m = /try again in (?:(\d+)m)?([\d.]+)s/i.exec(text);
  if (m) return ((Number(m[1] || 0) * 60) + Number(m[2])) * 1000 + 500;
  const ra = Number(r.headers.get('retry-after'));
  if (ra) return ra * 1000 + 500;
  return 3000 * (i + 1);
}

/** The model's DAILY token quota is used up (not a short per-minute limit). */
export class QuotaError extends Error {
  constructor(public model: string, public minutes: number) {
    super(`daily quota: the AI provider's daily limit for ${model} is used up; it resets in about ${minutes} min`);
  }
}

class GroqError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

async function callGroq(body: Record<string, unknown>) {
  let lastErr = '';
  for (let i = 0; i < 6; i++) {
    const r = await fetch(CHAT_URL, {
      method: 'POST',
      headers: { ...(config.GROQ_API_KEY ? { authorization: `Bearer ${config.GROQ_API_KEY}` } : {}), 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(180000),
    });
    const text = await r.text();
    if (r.status === 429 || r.status >= 500) {
      lastErr = text.slice(0, 300);
      const wait = retryDelayMs(r, text, i);
      if (wait > 90000) throw new QuotaError(String(body.model), Math.round(wait / 60000));
      console.log(`groq ${r.status}, retrying in ${Math.round(wait / 1000)}s`);
      await new Promise((res) => setTimeout(res, wait));
      continue;
    }
    // 413 "Request too large ... TPM: Limit 8000, Requested 8617": Groq counts the reserved
    // output budget, so shrink max_completion_tokens to fit and retry.
    const tpm = r.status === 413 && /Limit (\d+), Requested (\d+)/.exec(text);
    if (tpm) {
      const next = Number(body.max_completion_tokens) - (Number(tpm[2]) - Number(tpm[1])) - 300;
      if (next >= 2000) {
        console.log(`groq 413 TPM: max_completion_tokens ${body.max_completion_tokens} -> ${next}`);
        body.max_completion_tokens = next;
        await new Promise((res) => setTimeout(res, 15000));
        continue;
      }
    }
    if (r.status === 413) throw new GroqError(413, 'The request was too large for the AI service limit. Try a shorter, more specific request.');
    if (r.status === 401) throw new GroqError(401, 'The AI service rejected the API key (check GROQ_API_KEY).');
    if (!r.ok) throw new GroqError(r.status, `AI service error (HTTP ${r.status}): ${text.slice(0, 200)}`);
    return JSON.parse(text);
  }
  throw new Error(`Groq: too many retries (rate limited): ${lastErr}`);
}

/** Models to try in order: the configured model, then GROQ_FALLBACK_MODELS (the evaluation sets it empty). */
function modelChain(): string[] {
  const fallbacks = config.GROQ_FALLBACK_MODELS.split(',').map((m) => m.trim()).filter(Boolean);
  return [model(), ...fallbacks.filter((m) => m !== model())];
}

export async function chatJSON(messages: ChatMessage[]): Promise<{ json: unknown; usage: Usage; raw: string; model: string }> {
  if (!aiEnabled()) throw new Error('GROQ_API_KEY is not set (add it to .env and restart)');
  const chain = modelChain();
  for (let i = 0; i < chain.length; i++) {
    try {
      return await chatOnce(messages, chain[i]);
    } catch (e) {
      if (e instanceof QuotaError && i < chain.length - 1) {
        console.log(`${chain[i]} daily quota reached; falling back to ${chain[i + 1]}`);
        continue;
      }
      throw e;
    }
  }
  throw new Error('no model available');
}

async function chatOnce(messages: ChatMessage[], modelId: string): Promise<{ json: unknown; usage: Usage; raw: string; model: string }> {
  const body: Record<string, unknown> = {
    model: modelId,
    messages,
    temperature: 0.2,
    max_completion_tokens: config.GROQ_MAX_TOKENS,
    response_format: { type: 'json_object' },
  };
  if (modelId.startsWith('openai/gpt-oss')) body.reasoning_effort = 'medium';

  let data;
  try {
    data = await callGroq(body);
  } catch (e) {
    // Some models reject JSON mode or fail its validation server-side: retry without it.
    if (e instanceof GroqError && e.status === 400) {
      delete body.response_format;
      data = await callGroq(body);
    } else throw e;
  }
  const raw: string = data.choices?.[0]?.message?.content || '';
  return { json: extractJSON(raw), usage: data.usage || {}, raw, model: modelId };
}
