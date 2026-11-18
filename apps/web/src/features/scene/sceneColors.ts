import { mix, rgbCss, type RGB } from '../../lib/color';

const COOL: RGB = [126, 168, 186];
const NEUTRAL: RGB = [228, 228, 228];
const WARM: RGB = [232, 140, 96];

/** Subtle floor tint for the climate view: cool below 18 °C, warm above 23 °C. */
export function temperatureTintRgb(celsius: number): RGB {
  if (celsius <= 20) return mix(COOL, NEUTRAL, Math.min(1, Math.max(0, (celsius - 16) / 4)));
  return mix(NEUTRAL, WARM, Math.min(1, Math.max(0, (celsius - 20) / 4)));
}

export function temperatureTint(celsius: number): string {
  return rgbCss(temperatureTintRgb(celsius));
}

export interface ScenePalette {
  background: string;
  floor: string;
  floorWet: string;
  floorUtility: string;
  floorOutdoor: string;
  wall: string;
  wallExterior: string;
  wallCut: string;
  plinth: string;
  glass: string;
  frame: string;
  door: string;
  railing: string;
  block: string;
  selected: string;
  outline: string;
  hemiSky: string;
  hemiGround: string;
  sun: string;
  /** Door thresholds and the slab's top where it shows. */
  threshold: string;
  /** Sky fill: soft light from everywhere above. */
  hemiIntensity: number;
  /** The shadow-casting sun; with the fill it gives walls and floors their shading. */
  sunIntensity: number;
  /** How dark the sun's shadows get (0–1). */
  shadowIntensity: number;
  /** Colour factor at the foot of walls: soft occlusion where they meet the floor. */
  foot: number;
  /** Opacity of the soft contact shadow on the floor along the walls. */
  contact: number;
  /** Floors below the one shown are scenery: their colours move this far towards the background. */
  lowerDim: number;
}

export const PALETTES: Record<'light' | 'dark', ScenePalette> = {
  light: {
    background: '#f5f5f7',
    floor: '#e9e9ea',
    floorWet: '#e1e2e4',
    floorUtility: '#e4e4e5',
    floorOutdoor: '#d5d5d7',
    wall: '#ffffff',
    wallExterior: '#f7f7f8',
    wallCut: '#9c9ca1',
    // The slab's edge is part of the façade: the same colour, so no band between the walls and the building below.
    plinth: '#f7f7f8',
    glass: '#d9e0e4',
    frame: '#8a8a8f',
    door: '#ffffff',
    railing: '#6e6e73',
    block: '#f4f4f5',
    selected: '#ffffff',
    outline: '#1d1d1f',
    hemiSky: '#ffffff',
    // Light bounced up from the floors and the ground: keeps upright faces light.
    hemiGround: '#a9a9ae',
    sun: '#ffffff',
    threshold: '#d2d2d5',
    // Intensities are physical (π = the full colour on a face square to the light).
    hemiIntensity: 2.45,
    sunIntensity: 1.5,
    shadowIntensity: 0.5,
    foot: 0.88,
    contact: 0.13,
    lowerDim: 0.12,
  },
  dark: {
    background: '#000000',
    floor: '#3c3c3f',
    floorWet: '#38393c',
    floorUtility: '#39393c',
    floorOutdoor: '#2a2a2c',
    wall: '#a7a7ac',
    wallExterior: '#949499',
    wallCut: '#4a4a4e',
    plinth: '#949499',
    glass: '#4b5459',
    frame: '#636366',
    door: '#b4b4b8',
    railing: '#7c7c80',
    block: '#98989d',
    selected: '#5c5c60',
    outline: '#f5f5f7',
    hemiSky: '#ffffff',
    hemiGround: '#2c2c2e',
    sun: '#ffffff',
    threshold: '#303033',
    hemiIntensity: 1.25,
    sunIntensity: 0.8,
    shadowIntensity: 0.6,
    foot: 0.8,
    contact: 0.34,
    lowerDim: 0.18,
  },
};
