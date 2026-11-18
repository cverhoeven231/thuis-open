/** Colour conversions so demo lights report the same attribute set as Home Assistant. */

export type Rgb = [number, number, number];

const clamp = (v: number, min = 0, max = 255) => Math.min(max, Math.max(min, v));
const round = (v: number, digits = 0) => Number(v.toFixed(digits));

/** Black-body approximation (Tanner Helland), good enough for display colours. */
export function kelvinToRgb(kelvin: number): Rgb {
  const t = kelvin / 100;
  const r = t <= 66 ? 255 : 329.698727446 * (t - 60) ** -0.1332047592;
  const g = t <= 66 ? 99.4708025861 * Math.log(t) - 161.1195681661 : 288.1221695283 * (t - 60) ** -0.0755148492;
  const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  return [Math.round(clamp(r)), Math.round(clamp(g)), Math.round(clamp(b))];
}

export function rgbToHs([r, g, b]: Rgb): [number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
  }
  return [round((h * 60 + 360) % 360, 3), round(max === 0 ? 0 : (d / max) * 100, 3)];
}

export function hsToRgb([h, s]: [number, number]): Rgb {
  const c = s / 100;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const [r, g, b] =
    h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  const m = 1 - c;
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
}

/** sRGB → CIE 1931 xy (what Hue lights report). */
export function rgbToXy(rgb: Rgb): [number, number] {
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c > 0.04045 ? ((c + 0.055) / 1.055) ** 2.4 : c / 12.92;
  }) as Rgb;
  const X = r * 0.4124 + g * 0.3576 + b * 0.1805;
  const Y = r * 0.2126 + g * 0.7152 + b * 0.0722;
  const Z = r * 0.0193 + g * 0.1192 + b * 0.9505;
  const sum = X + Y + Z || 1;
  return [round(X / sum, 4), round(Y / sum, 4)];
}
