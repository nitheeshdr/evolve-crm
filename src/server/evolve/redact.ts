// Data minimisation for text that leaves for the LLM provider: the tenant's request and the
// error feedback of the repair loop. (The schema description contains table/column names and
// defaults only, never rows; staging replicas hold seed data, not tenant data.)
const RULES: [RegExp, string][] = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[private-key]'],
  [/\b(?:sk|gsk|pk|rk|ghp|gho|xox[abp]|AKIA)[-_A-Za-z0-9]{12,}\b/g, '[secret]'],
  [/\bBearer\s+[A-Za-z0-9._~+/-]{16,}=*/gi, 'Bearer [secret]'],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]'],
  [/\+\d[\d ()-]{7,}\d/g, '[phone]'],
  [/\b\d{10,}\b/g, '[number]'],
];

export function redact(text: string): { text: string; count: number } {
  let count = 0;
  let out = text;
  for (const [re, by] of RULES) out = out.replace(re, () => { count++; return by; });
  return { text: out, count };
}
