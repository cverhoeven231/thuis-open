import type { ImageData } from '../providers/types';

export const IMAGE_TIMEOUT_MS = 5_000;
export const IMAGE_MAX_BYTES = 5 * 1024 * 1024;

export class ImageFetchError extends Error {
  override name = 'ImageFetchError';
  constructor(
    message: string,
    /** HTTP status to answer the app with. */
    readonly statusCode: 404 | 502,
  ) {
    super(message);
  }
}

/** True for paths like `/api/media_player_proxy/...` that belong on the HA host. */
export function isRelativeHaPath(value: string): boolean {
  // Reject protocol-relative URLs (//host) and backslash tricks.
  return /^\/(?![/\\])/.test(value);
}

export function isAbsoluteHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Fetches an image with a timeout and a size cap. Only image/* responses are
 * accepted, so this cannot be abused to read arbitrary documents.
 */
export async function fetchImageUrl(
  url: string,
  init: { headers?: Record<string, string>; followRedirects?: boolean } = {},
): Promise<ImageData> {
  let response: Response;
  try {
    response = await fetch(url, {
      headers: init.headers,
      // With credentials attached, never follow a redirect to somewhere else.
      redirect: init.followRedirects === false ? 'error' : 'follow',
      signal: AbortSignal.timeout(IMAGE_TIMEOUT_MS),
    });
  } catch (error) {
    throw new ImageFetchError(`Image not reachable: ${(error as Error).message}`, 502);
  }
  if (response.status === 404) throw new ImageFetchError('Image not found', 404);
  if (!response.ok) throw new ImageFetchError(`Image not available (HTTP ${response.status})`, 502);

  const declaredType = (response.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
  // Home Assistant passes some artwork on untyped (Sonos covers of Spotify songs); those are
  // accepted only when their first bytes are a common bitmap format.
  const untyped = declaredType === '' || declaredType === 'application/octet-stream';
  if (!declaredType.startsWith('image/') && !untyped) {
    await response.body?.cancel();
    throw new ImageFetchError('Response is not an image', 502);
  }
  const declared = Number(response.headers.get('content-length') ?? 0);
  if (declared > IMAGE_MAX_BYTES) {
    await response.body?.cancel();
    throw new ImageFetchError('Image is too large', 502);
  }
  const body = await readCapped(response);
  const contentType = untyped ? sniffImageType(body) : declaredType;
  if (!contentType) throw new ImageFetchError('Response is not an image', 502);
  return { contentType, body };
}

/** JPEG, PNG, GIF or WebP by their magic bytes; never SVG, which could carry script. */
export function sniffImageType(body: Buffer): string | null {
  if (body.length >= 3 && body[0] === 0xff && body[1] === 0xd8 && body[2] === 0xff) return 'image/jpeg';
  if (body.length >= 8 && body.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (body.length >= 6 && /^GIF8[79]a$/.test(body.subarray(0, 6).toString('latin1'))) return 'image/gif';
  if (body.length >= 12 && body.subarray(0, 4).toString('latin1') === 'RIFF' && body.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}

async function readCapped(response: Response): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  if (!response.body) return Buffer.alloc(0);
  const reader = response.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > IMAGE_MAX_BYTES) {
      await reader.cancel();
      throw new ImageFetchError('Image is too large', 502);
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks);
}
