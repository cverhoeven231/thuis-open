import { createHash } from 'node:crypto';

export function sha256(value: string | Buffer): Buffer {
  return createHash('sha256').update(value).digest();
}

/** Short, URL-safe fingerprint used for cache busting and lookup keys. */
export function shortHash(value: string): string {
  return sha256(value).toString('base64url').slice(0, 12);
}
