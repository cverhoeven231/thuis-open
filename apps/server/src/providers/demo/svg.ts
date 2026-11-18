/** Generated demo images: abstract album artwork and the robot's map. */
import { labelAnchor, polygonBounds, wallOutline, wallStretches, type PlanFloor, type Point } from '@thuis/shared';
import { sha256 } from '../../util/hash';

const PALETTES: [string, string, string][] = [
  ['#f6a05a', '#c8553d', '#fde2c4'],
  ['#f2c14e', '#f78154', '#fff3d6'],
  ['#e76f51', '#7a3b52', '#ffd6c2'],
  ['#ffb4a2', '#6d597a', '#ffe5d9'],
  ['#e9c46a', '#d1495b', '#fff1cc'],
  ['#f4a261', '#9c6644', '#fde8d0'],
];

const escape = (text: string) =>
  text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Warm gradient "sunset" artwork, deterministic per seed (album or favorite). */
export function artworkSvg(seed: string): string {
  const bytes = sha256(seed);
  const [from, to, sun] = PALETTES[bytes[0]! % PALETTES.length]!;
  const cx = 140 + (bytes[1]! % 232);
  const cy = 130 + (bytes[2]! % 120);
  const r = 60 + (bytes[3]! % 50);
  const wave = (y: number, amplitude: number) => `M0 ${y} Q128 ${y - amplitude} 256 ${y} T512 ${y} V512 H0Z`;
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">',
    `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs>`,
    '<rect width="512" height="512" fill="url(#g)"/>',
    `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${sun}" opacity="0.85"/>`,
    `<path d="${wave(330 + (bytes[4]! % 40), 30 + (bytes[5]! % 30))}" fill="${to}" opacity="0.35"/>`,
    `<path d="${wave(400 + (bytes[6]! % 40), 20 + (bytes[7]! % 30))}" fill="${to}" opacity="0.55"/>`,
    '</svg>',
  ].join('');
}

const SCALE = 60; // px per metre
const PAD = 16;
const HEADER = 36;

export interface MapSvgOptions {
  /** The floor the robot cleans; null when the plan has none (nothing drawn yet). */
  floor: PlanFloor | null;
  /** Rooms cleaned in the last run, filled in. */
  cleaned: readonly string[];
  dock: Point | null;
  /** The robot's own names for rooms (its segments), shown instead of the plan's. */
  roomNames: Readonly<Record<string, string>>;
}

/**
 * The vacuum's map, drawn from a floor of the plan and clearly marked as a
 * demo. Like a robot's own map it shows only the inside: indoor rooms and the
 * walls around them.
 */
export function mapSvg({ floor, cleaned, dock, roomNames }: MapSvgOptions): string {
  const indoor = (floor?.rooms ?? []).filter((room) => room.kind === 'indoor' && room.polygon.length >= 3);
  const margin = Math.max(0.3, ...(floor?.walls ?? []).map((w) => w.thickness / 2 + 0.1));
  const bounds = indoor.length ? polygonBounds(indoor.flatMap((room) => room.polygon)) : null;
  const [minX, minY, maxX, maxY] = bounds ? [bounds[0] - margin, bounds[1] - margin, bounds[2] + margin, bounds[3] + margin] : [0, 0, 6, 4];
  const width = Math.round((maxX - minX) * SCALE + 2 * PAD);
  const height = Math.round((maxY - minY) * SCALE + 2 * PAD + HEADER);
  const px = ([x, y]: Point): [number, number] => [
    Math.round(((x - minX) * SCALE + PAD) * 10) / 10,
    Math.round(((maxY - y) * SCALE + PAD + HEADER) * 10) / 10,
  ];
  const points = (polygon: readonly Point[]) => polygon.map((p) => px(p).join(',')).join(' ');

  const rooms = indoor.map((room) => {
    const fill = cleaned.includes(room.id) ? '#a8dccf' : '#e6edf2';
    const [lx, ly] = px(labelAnchor(room.polygon));
    return [
      `<polygon points="${points(room.polygon)}" fill="${fill}" stroke="#c3ced6" stroke-width="1"/>`,
      `<text x="${lx}" y="${ly}" font-size="12" text-anchor="middle" fill="#4a5a66">${escape(roomNames[room.id] ?? room.name)}</text>`,
    ].join('');
  });

  // Walls as the robot's lidar sees them: solid stretches and windows; doorways are gaps.
  const walls = (floor?.walls ?? []).flatMap((wall) =>
    wallStretches(wall, floor!.openings)
      .filter((s) => !s.opening || s.opening.type === 'window')
      .map((s) => `<polygon points="${points(wallOutline(wall, s.from, s.to))}" fill="${s.opening ? '#9aabb6' : '#5d6d7e'}"/>`),
  );

  const marker = dock
    ? (() => {
        const [dx, dy] = px(dock);
        return [
          `<rect x="${dx - 9}" y="${dy - 6}" width="18" height="12" rx="3" fill="#2f3b44"/>`,
          `<text x="${dx}" y="${dy + 20}" font-size="10" text-anchor="middle" fill="#2f3b44">Dock</text>`,
        ].join('');
      })()
    : '';
  const empty = floor
    ? ''
    : `<text x="${width / 2}" y="${HEADER + (height - HEADER) / 2}" font-size="13" text-anchor="middle" fill="#8a97a0">No floor plan yet</text>`;

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" font-family="system-ui, sans-serif">`,
    `<defs><clipPath id="map"><rect y="${HEADER}" width="${width}" height="${height - HEADER}"/></clipPath></defs>`,
    `<rect width="${width}" height="${height}" fill="#fbfcfd"/>`,
    `<text x="${PAD}" y="24" font-size="14" font-weight="600" fill="#2f3b44">Demo map${floor ? ` · ${escape(floor.name)}` : ''}</text>`,
    `<text x="${width - PAD}" y="24" font-size="11" text-anchor="end" fill="#8a97a0">simulated</text>`,
    `<g clip-path="url(#map)">`,
    ...rooms,
    ...walls,
    '</g>',
    marker,
    empty,
    '</svg>',
  ].join('');
}
