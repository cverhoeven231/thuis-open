import { attr, type HassEntity } from '@thuis/shared';

export type RGB = [number, number, number];

/** Approximate black-body colour for a colour temperature (Tanner Helland). */
export function kelvinToRgb(kelvin: number): RGB {
  const t = Math.min(40000, Math.max(1000, kelvin)) / 100;
  let r: number;
  let g: number;
  let b: number;
  if (t <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(t) - 161.1195681661;
    b = t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  } else {
    r = 329.698727446 * Math.pow(t - 60, -0.1332047592);
    g = 288.1221695283 * Math.pow(t - 60, -0.0755148492);
    b = 255;
  }
  const c = (v: number) => Math.round(Math.min(255, Math.max(0, v)));
  return [c(r), c(g), c(b)];
}

/** hue 0–360, saturation 0–100, full value. */
export function hsToRgb(h: number, s: number): RGB {
  const sat = Math.min(100, Math.max(0, s)) / 100;
  const k = (n: number) => (n + h / 60) % 6;
  const f = (n: number) => 1 - sat * Math.max(0, Math.min(k(n), 4 - k(n), 1));
  return [Math.round(f(5) * 255), Math.round(f(3) * 255), Math.round(f(1) * 255)];
}

export function rgbCss([r, g, b]: RGB, alpha = 1): string {
  return alpha >= 1 ? `rgb(${r} ${g} ${b})` : `rgb(${r} ${g} ${b} / ${alpha})`;
}

export function mix(a: RGB, b: RGB, t: number): RGB {
  return [0, 1, 2].map((i) => Math.round(a[i]! + (b[i]! - a[i]!) * t)) as RGB;
}

const WARM_WHITE: RGB = kelvinToRgb(2700);

/** Visible colour of a light (what the room glow and swatches use). */
export function lightRgb(entity: HassEntity | undefined): RGB {
  if (!entity || entity.state !== 'on') return WARM_WHITE;
  const mode = attr<string>(entity, 'color_mode');
  const rgb = attr<number[]>(entity, 'rgb_color');
  if (mode && ['hs', 'xy', 'rgb', 'rgbw', 'rgbww'].includes(mode)) {
    const hs = attr<number[]>(entity, 'hs_color');
    if (hs && hs.length === 2) return hsToRgb(hs[0]!, hs[1]!);
    if (rgb && rgb.length === 3) return rgb as RGB;
  }
  const kelvin = attr<number>(entity, 'color_temp_kelvin');
  if (typeof kelvin === 'number') return kelvinToRgb(kelvin);
  if (rgb && rgb.length === 3) return rgb as RGB;
  return WARM_WHITE;
}

/** Soften a light colour towards white so it reads as light, not as a colour cast, on the neutral floors. */
export function glowRgb(entity: HassEntity | undefined): RGB {
  return mix(lightRgb(entity), [255, 255, 255], 0.45);
}

/** Pleasant hue presets for the colour picker (hue, saturation). */
export const COLOR_PRESETS: Array<{ name: string; hs: [number, number] }> = [
  { name: 'Amber', hs: [32, 82] },
  { name: 'Koraal', hs: [12, 70] },
  { name: 'Roze', hs: [338, 55] },
  { name: 'Lavendel', hs: [270, 45] },
  { name: 'Blauw', hs: [215, 70] },
  { name: 'Turquoise', hs: [180, 60] },
  { name: 'Groen', hs: [120, 45] },
  { name: 'Citroen', hs: [55, 70] },
];
