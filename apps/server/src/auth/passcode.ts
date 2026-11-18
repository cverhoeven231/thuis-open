import { timingSafeEqual } from 'node:crypto';
import { sha256 } from '../util/hash';

/** Constant-time comparison; hashing first makes both buffers equally long. */
export function verifyPasscode(input: string, expected: string): boolean {
  return timingSafeEqual(sha256(input), sha256(expected));
}
