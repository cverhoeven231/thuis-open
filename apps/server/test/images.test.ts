import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchImageUrl } from '../src/media/images';

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);

function answer(body: Buffer | string, contentType: string | null) {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(body, { status: 200, headers: contentType ? { 'content-type': contentType } : {} }));
}

describe('fetchImageUrl', () => {
  afterEach(() => vi.restoreAllMocks());

  it('takes images by their content type', async () => {
    answer(JPEG, 'image/jpeg');
    expect((await fetchImageUrl('https://x/a')).contentType).toBe('image/jpeg');
  });

  it('accepts untyped artwork (Sonos covers through Home Assistant) when its bytes are an image', async () => {
    answer(JPEG, 'application/octet-stream');
    expect(await fetchImageUrl('https://x/a')).toEqual({ contentType: 'image/jpeg', body: JPEG });
  });

  it('refuses untyped answers that aren’t a bitmap, and other types', async () => {
    answer('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', 'application/octet-stream');
    await expect(fetchImageUrl('https://x/a')).rejects.toMatchObject({ statusCode: 502 });
    answer(JPEG, 'text/html');
    await expect(fetchImageUrl('https://x/a')).rejects.toMatchObject({ statusCode: 502 });
  });
});
