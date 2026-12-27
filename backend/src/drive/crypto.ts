import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

// AES-256-GCM: a stolen database copy without DRIVE_TOKEN_KEY reveals no Drive access, and a changed value fails to open.
const VERSION = 'v1';

export function encrypt(plain: string, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return `${VERSION}:${Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64')}`;
}

export function decrypt(box: string, key: Buffer): string {
  const [version, body] = box.split(':');
  if (version !== VERSION || !body) throw new Error('Unknown token format');
  const raw = Buffer.from(body, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
}

/** DRIVE_TOKEN_KEY: 32 random bytes, base64 (`openssl rand -base64 32`). */
export function parseKey(value: string | undefined): Buffer | null {
  if (!value) return null;
  const key = Buffer.from(value, 'base64');
  if (key.length !== 32) throw new Error('DRIVE_TOKEN_KEY must be 32 bytes, base64');
  return key;
}
