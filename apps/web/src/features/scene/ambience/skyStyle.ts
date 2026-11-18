import { mix, rgbCss, type RGB } from '../../../lib/color';
import type { Sky } from '../../../lib/sky';

/**
 * Colours of the surroundings of the 3D home: the sky behind it (with
 * clouds and stars) and the haze, rain and cloud shadows in front of it. Close
 * to the neutral theme; time of day and weather tint it.
 */
export interface SkyStyle {
  top: string;
  bottom: string;
  glow: string;
  glowOpacity: number;
  /** Where the glow sits on screen, in percent (towards the sun as seen by the camera). */
  glowX: number;
  glowY: number;
  cloudLight: string;
  cloudShade: string;
  /** The same colours for the cloud shader (0–255), plus the warm rim on the sun side in the golden/blue hour. */
  cloudColors: { light: RGB; shade: RGB; rim: RGB; rimAmount: number };
  /** 0–1: how many of the cloud slots show (see Ambience); 0.05 a couple of wisps, 0.9 a full sky. */
  cloudCover: number;
  cloudOpacity: number;
  stars: number;
  /** Veil over the model (fog, rain): colour and strength. */
  haze: string;
  hazeOpacity: number;
  /** Soft cloud shadows drifting over the model, 0–1 (partly cloudy days only). */
  cloudShadows: number;
}

const DEG = Math.PI / 180;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

const L = {
  top: [236, 237, 241] as RGB,
  bottom: [245, 245, 247] as RGB,
  clearTop: [196, 219, 243] as RGB,
  clearBottom: [234, 241, 248] as RGB,
  dawnTop: [224, 214, 234] as RGB,
  duskTop: [214, 210, 236] as RGB,
  dawnBottom: [252, 214, 208] as RGB,
  duskBottom: [252, 208, 168] as RGB,
  overcastTop: [212, 215, 221] as RGB,
  overcastBottom: [228, 230, 233] as RGB,
  wet: [196, 200, 208] as RGB,
  fog: [238, 239, 241] as RGB,
  dawnGlow: [255, 192, 184] as RGB,
  duskGlow: [255, 190, 132] as RGB,
  noon: [255, 250, 236] as RGB,
  cloud: [255, 255, 255] as RGB,
  cloudShade: [203, 212, 226] as RGB,
  cloudDusk: [255, 232, 214] as RGB,
  overcastCloud: [230, 232, 236] as RGB,
  overcastShade: [184, 189, 198] as RGB,
  wetCloud: [210, 213, 219] as RGB,
  wetShade: [164, 170, 180] as RGB,
  haze: [244, 245, 247] as RGB,
};

const D = {
  top: [6, 8, 14] as RGB,
  bottom: [0, 0, 0] as RGB,
  clearTop: [10, 16, 36] as RGB,
  blueTop: [30, 36, 78] as RGB,
  dawnBottom: [62, 40, 62] as RGB,
  duskBottom: [76, 44, 34] as RGB,
  overcastTop: [18, 18, 22] as RGB,
  overcastBottom: [12, 12, 15] as RGB,
  fog: [28, 28, 32] as RGB,
  dawnGlow: [104, 58, 84] as RGB,
  duskGlow: [128, 68, 36] as RGB,
  cloud: [46, 50, 66] as RGB,
  cloudShade: [22, 24, 34] as RGB,
  blueCloud: [74, 72, 108] as RGB,
  overcastCloud: [38, 39, 45] as RGB,
  overcastShade: [20, 21, 26] as RGB,
  haze: [34, 34, 38] as RGB,
};

/** `planUpBearing`: the plan's northBearing, so the glow sits towards the real sun. */
export function skyStyle(sky: Sky, theme: 'light' | 'dark', cameraAzimuth: number, planUpBearing = 0): SkyStyle {
  const overcast = clamp01(sky.cloud * 1.15 - 0.2);
  const wet = Math.max(sky.rain, sky.snow * 0.6);
  const dawn = sky.sun.azimuth < 180;
  const fog = sky.fog;

  let top: RGB;
  let bottom: RGB;
  let glow: RGB;
  let glowOpacity: number;
  let cloudLight: RGB;
  let cloudShade: RGB;

  if (theme === 'light') {
    const clear = (1 - overcast) * sky.daylight;
    top = mix(L.top, L.clearTop, clear * (1 - 0.6 * sky.golden));
    top = mix(top, dawn ? L.dawnTop : L.duskTop, sky.golden * (1 - 0.6 * overcast));
    top = mix(top, L.overcastTop, overcast * (1 - fog));
    top = mix(top, L.wet, 0.7 * wet);
    top = mix(top, L.fog, fog);
    bottom = mix(L.bottom, L.clearBottom, clear);
    bottom = mix(bottom, dawn ? L.dawnBottom : L.duskBottom, 0.9 * sky.golden * (1 - 0.5 * overcast));
    bottom = mix(bottom, L.overcastBottom, overcast * (1 - fog));
    bottom = mix(bottom, L.fog, fog);
    const twilight = 0.7 * sky.golden * (1 - 0.7 * overcast);
    const midday = 0.3 * clear * (1 - sky.golden);
    glow = twilight >= midday ? (dawn ? L.dawnGlow : L.duskGlow) : L.noon;
    glowOpacity = Math.max(twilight, midday) * (1 - fog);
    cloudLight = mix(mix(L.cloud, L.cloudDusk, sky.golden), L.overcastCloud, overcast);
    cloudShade = mix(L.cloudShade, L.overcastShade, overcast);
    cloudLight = mix(cloudLight, L.wetCloud, wet);
    cloudShade = mix(cloudShade, L.wetShade, wet);
  } else {
    top = mix(D.top, D.clearTop, 1 - overcast);
    top = mix(top, D.blueTop, Math.max(sky.blue, 0.7 * sky.golden) * (1 - 0.5 * overcast));
    top = mix(top, D.overcastTop, overcast);
    top = mix(top, D.fog, fog);
    bottom = mix(D.bottom, dawn ? D.dawnBottom : D.duskBottom, Math.max(0.8 * sky.blue, sky.golden) * (1 - 0.6 * overcast));
    bottom = mix(bottom, D.overcastBottom, 0.6 * overcast);
    bottom = mix(bottom, D.fog, fog);
    glow = dawn ? D.dawnGlow : D.duskGlow;
    glowOpacity = (0.8 * sky.golden + 0.5 * sky.blue) * (1 - 0.6 * overcast) * (1 - fog);
    cloudLight = mix(mix(D.cloud, D.blueCloud, sky.blue), D.overcastCloud, overcast);
    cloudShade = mix(D.cloudShade, D.overcastShade, overcast);
  }

  // Sun direction relative to the camera (both in scene space): sideways → x, behind the camera → lower on screen.
  const rel = (sky.sun.azimuth - planUpBearing + cameraAzimuth) * DEG;
  const partlyCloudy = clamp01((sky.cloud - 0.15) / 0.2) * clamp01((0.9 - sky.cloud) / 0.2);

  const twilightRim = theme === 'light' ? 0.8 * sky.golden : 0.6 * sky.golden + 0.45 * sky.blue;

  return {
    top: rgbCss(top),
    bottom: rgbCss(bottom),
    glow: rgbCss(glow),
    glowOpacity,
    glowX: 50 + 42 * Math.sin(rel),
    glowY: 50 - 40 * Math.cos(rel),
    cloudLight: rgbCss(cloudLight),
    cloudShade: rgbCss(cloudShade),
    cloudColors: {
      light: cloudLight,
      shade: cloudShade,
      rim: theme === 'light' ? (dawn ? L.dawnGlow : L.duskGlow) : dawn ? D.dawnGlow : D.duskGlow,
      rimAmount: twilightRim * (1 - 0.6 * overcast) * (1 - fog),
    },
    cloudCover: sky.cloud,
    cloudOpacity: (theme === 'dark' ? 0.75 : 0.95) * (1 - 0.85 * fog),
    stars: theme === 'dark' && sky.daylight < 0.2 ? 0.6 * (1 - sky.cloud) * (1 - fog) * (1 - sky.blue * 0.7) : 0,
    haze: rgbCss(theme === 'dark' ? D.haze : L.haze),
    hazeOpacity: Math.min(0.85, 0.85 * fog + 0.18 * wet),
    cloudShadows: theme === 'light' ? 0.16 * partlyCloudy * sky.daylight * (1 - fog) : 0,
  };
}
