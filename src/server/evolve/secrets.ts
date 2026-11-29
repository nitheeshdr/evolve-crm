// AES-256-GCM for secrets at rest (tenant DB passwords) + constant-time compare.
import crypto from 'node:crypto';
import { config } from './config';

const KEY = Buffer.from(config.TENANT_CRED_KEY, 'base64');

export function encrypt(plain: string): string {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', KEY, iv);
  const ct = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return `v1:${iv.toString('base64')}:${c.getAuthTag().toString('base64')}:${ct.toString('base64')}`;
}

export function decrypt(blob: string): string {
  const [v, iv, tag, ct] = String(blob).split(':');
  if (v !== 'v1') throw new Error('unknown secret format');
  const d = crypto.createDecipheriv('aes-256-gcm', KEY, Buffer.from(iv, 'base64'));
  d.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([d.update(Buffer.from(ct, 'base64')), d.final()]).toString('utf8');
}

/**
 * Password for a role the engine creates but never needs to store (add-on runtime roles):
 * derived from the credential key, so it is as protected as the stored tenant passwords.
 */
export function derivePassword(roleName: string): string {
  return crypto.createHmac('sha256', KEY).update(`runtime-role:${roleName}`).digest('hex');
}

export function safeEqual(a: unknown, b: unknown): boolean {
  const ha = crypto.createHash('sha256').update(String(a ?? '')).digest();
  const hb = crypto.createHash('sha256').update(String(b ?? '')).digest();
  return crypto.timingSafeEqual(ha, hb);
}
