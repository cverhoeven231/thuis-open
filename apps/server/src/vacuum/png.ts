/**
 * A small PNG decoder for the robot's map image (8-bit RGB/RGBA/grey/palette,
 * not interlaced: what Home Assistant's Roborock integration draws with
 * Pillow). Enough to find the robot on the map without an image library.
 */
import { inflateSync } from 'node:zlib';

export interface RgbaImage {
  width: number;
  height: number;
  /** RGBA, 4 bytes per pixel, row by row. */
  data: Uint8Array;
}

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

export function isPng(bytes: Uint8Array): boolean {
  return bytes.length > 8 && SIGNATURE.every((b, i) => bytes[i] === b);
}

export function decodePng(bytes: Uint8Array): RgbaImage {
  if (!isPng(bytes)) throw new Error('Not a PNG');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 8;
  let width = 0;
  let height = 0;
  let colorType = -1;
  let palette: Uint8Array | null = null;
  let transparency: Uint8Array | null = null;
  const idat: Uint8Array[] = [];
  while (pos + 8 <= bytes.length) {
    const length = view.getUint32(pos);
    const type = String.fromCharCode(...bytes.subarray(pos + 4, pos + 8));
    const start = pos + 8;
    const body = bytes.subarray(start, start + length);
    pos = start + length + 4; // skip the CRC
    if (type === 'IHDR') {
      width = view.getUint32(start);
      height = view.getUint32(start + 4);
      const bitDepth = body[8];
      colorType = body[9]!;
      if (bitDepth !== 8 || !(colorType in CHANNELS) || body[12] !== 0) {
        throw new Error(`Unsupported PNG (bit depth ${bitDepth}, colour type ${colorType}, interlace ${body[12]})`);
      }
      if (width * height > 25_000_000) throw new Error('PNG too large');
    } else if (type === 'PLTE') palette = body;
    else if (type === 'tRNS') transparency = body;
    else if (type === 'IDAT') idat.push(body);
    else if (type === 'IEND') break;
  }
  if (!width || !height || !idat.length) throw new Error('Incomplete PNG');

  const channels = CHANNELS[colorType]!;
  const stride = width * channels;
  const raw = inflateSync(Buffer.concat(idat));
  if (raw.length < (stride + 1) * height) throw new Error('Truncated PNG');
  const pixels = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]!;
    const src = y * (stride + 1) + 1;
    const out = y * stride;
    for (let x = 0; x < stride; x++) {
      const value = raw[src + x]!;
      const left = x >= channels ? pixels[out + x - channels]! : 0;
      const up = y > 0 ? pixels[out - stride + x]! : 0;
      const upLeft = y > 0 && x >= channels ? pixels[out - stride + x - channels]! : 0;
      let predicted = 0;
      if (filter === 1) predicted = left;
      else if (filter === 2) predicted = up;
      else if (filter === 3) predicted = (left + up) >> 1;
      else if (filter === 4) {
        const p = left + up - upLeft;
        const pa = Math.abs(p - left);
        const pb = Math.abs(p - up);
        const pc = Math.abs(p - upLeft);
        predicted = pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
      } else if (filter !== 0) throw new Error(`Bad PNG filter ${filter}`);
      pixels[out + x] = (value + predicted) & 0xff;
    }
  }

  const data = new Uint8Array(width * height * 4);
  for (let i = 0, n = width * height; i < n; i++) {
    const o = i * 4;
    switch (colorType) {
      case 6:
        data.set(pixels.subarray(i * 4, i * 4 + 4), o);
        break;
      case 2:
        data[o] = pixels[i * 3]!;
        data[o + 1] = pixels[i * 3 + 1]!;
        data[o + 2] = pixels[i * 3 + 2]!;
        data[o + 3] = 255;
        break;
      case 0:
        data[o] = data[o + 1] = data[o + 2] = pixels[i]!;
        data[o + 3] = 255;
        break;
      case 4:
        data[o] = data[o + 1] = data[o + 2] = pixels[i * 2]!;
        data[o + 3] = pixels[i * 2 + 1]!;
        break;
      case 3: {
        const index = pixels[i]!;
        data[o] = palette?.[index * 3] ?? 0;
        data[o + 1] = palette?.[index * 3 + 1] ?? 0;
        data[o + 2] = palette?.[index * 3 + 2] ?? 0;
        data[o + 3] = transparency && index < transparency.length ? transparency[index]! : 255;
        break;
      }
    }
  }
  return { width, height, data };
}
