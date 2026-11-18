import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { useNow, useReducedMotionPref, useResolvedTheme } from '../../../lib/environment';
import { usePlan, useSky } from '../../../state/hooks';
import { usePrefs, useUi } from '../../../state/ui';
import { useScene } from '../three/sceneStore';
import { CloudLayer, type CloudParams } from './CloudLayer';
import { skyStyle } from './skyStyle';

/** Small deterministic random generator, so the stars and drops don't reshuffle on every render. */
function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

const STARS = (() => {
  const rnd = seeded(7);
  return Array.from({ length: 70 }, () => {
    const size = rnd() < 0.15 ? 1.5 : 1;
    return `${(rnd() * 100).toFixed(1)}vw ${(rnd() * 62).toFixed(1)}vh 0 ${size - 1}px rgba(255, 255, 255, ${(0.35 + rnd() * 0.65).toFixed(2)})`;
  }).join(', ');
})();

/**
 * Behind the 3D home: a sky that follows the time of day and the weather
 * (blue when clear, grey when overcast, a warm horizon and glow towards the sun
 * in the golden hour, indigo in the blue hour, stars on a clear night) with
 * soft clouds in proportion to the cloud cover. Static: colours only change
 * with the sky, with a slow cross-fade.
 */
export function SkyBackdrop() {
  const sky = useSky();
  const theme = useResolvedTheme();
  const cameraAzimuth = useScene((s) => s.cameraAzimuth);
  const previewMinutes = useUi((s) => s.skyPreview?.minutes ?? null);
  const now = useNow(60_000);
  const bearing = usePlan().northBearing;
  const style = useMemo(() => skyStyle(sky, theme, cameraAzimuth, bearing), [sky, theme, cameraAzimuth, bearing]);
  // Minutes into the week: the clouds drift and change shape slowly (and fast while a preview plays the day).
  const minutes = (now.getDay() * 1440 + (previewMinutes ?? now.getHours() * 60 + now.getMinutes())) % 10080;
  const clouds = useMemo<CloudParams>(
    () => ({
      cover: style.cloudCover,
      opacity: style.cloudOpacity,
      light: style.cloudColors.light,
      shade: style.cloudColors.shade,
      rim: style.cloudColors.rim,
      rimAmount: style.cloudColors.rimAmount,
      sun: [(style.glowX - 50) / 42, (50 - style.glowY) / 40],
      time: minutes,
    }),
    [style, minutes],
  );
  return (
    <div
      className="sky"
      aria-hidden="true"
      style={
        {
          '--sky-top': style.top,
          '--sky-bottom': style.bottom,
          '--sky-glow': style.glow,
          '--sky-glow-opacity': style.glowOpacity,
          '--sky-glow-x': `${style.glowX}%`,
          '--sky-glow-y': `${style.glowY}%`,
          '--sky-stars': style.stars,
        } as CSSProperties
      }
    >
      <div className="sky__glow" />
      <div className="sky__stars" style={{ boxShadow: STARS }} />
      <CloudLayer params={clouds} />
    </div>
  );
}

interface Particle {
  left: number;
  delay: number;
  duration: number;
  opacity: number;
  size: number;
}

const MAX_DROPS = 90;
const MAX_FLAKES = 60;

function particles(count: number, seed: number, [minDur, maxDur]: [number, number], [minSize, maxSize]: [number, number]): Particle[] {
  const rnd = seeded(seed);
  return Array.from({ length: count }, () => {
    const duration = minDur + rnd() * (maxDur - minDur);
    return {
      left: rnd() * 110 - 5,
      duration,
      delay: -rnd() * duration,
      opacity: 0.45 + rnd() * 0.55,
      size: minSize + rnd() * (maxSize - minSize),
    };
  });
}

const DROPS = particles(MAX_DROPS, 11, [0.7, 1.15], [12, 24]);
const FLAKES = particles(MAX_FLAKES, 23, [9, 16], [2.5, 5]);

/** A rare, faint flash while it storms (never with reduced motion). */
function useLightning(active: boolean) {
  const [flash, setFlash] = useState(0);
  useEffect(() => {
    if (!active) return;
    let timer: number;
    const next = () => {
      timer = window.setTimeout(() => {
        setFlash((n) => n + 1);
        next();
      }, 18_000 + Math.random() * 27_000);
    };
    next();
    return () => window.clearTimeout(timer);
  }, [active]);
  return flash;
}

/**
 * In front of the 3D home, only in the free part of the screen (never
 * under the glass, so the glass never has to re-blur moving content): rain,
 * snow, haze and the odd lightning flash. Pure CSS animation of a few dozen
 * small elements; off with reduced motion or the Zuinig quality.
 */
export function WeatherEffects() {
  const sky = useSky();
  const theme = useResolvedTheme();
  const insets = useScene((s) => s.insets);
  const reduced = useReducedMotionPref();
  const quality = usePrefs((s) => s.quality);
  const animate = !reduced && quality !== 'low';
  const drops = animate ? Math.round(MAX_DROPS * sky.rain) : 0;
  const flakes = animate ? Math.round(MAX_FLAKES * sky.snow) : 0;
  const flash = useLightning(animate && sky.storm);
  const haze = useMemo(() => skyStyle(sky, theme, 0), [sky, theme]);

  return (
    <div
      className="weather-fx"
      aria-hidden="true"
      style={
        {
          top: insets.top,
          right: insets.right,
          bottom: insets.bottom,
          left: insets.left,
          '--wind': Math.max(0.15, sky.wind),
        } as CSSProperties
      }
    >
      {animate && haze.cloudShadows > 0 && (
        <div className="weather-fx__shadows" style={{ opacity: haze.cloudShadows }}>
          <i />
          <i />
        </div>
      )}
      <div className="weather-fx__haze" style={{ '--haze': haze.haze, opacity: haze.hazeOpacity } as CSSProperties} />
      {drops > 0 && (
        <div className="weather-fx__rain">
          {DROPS.slice(0, drops).map((d, i) => (
            <i
              key={i}
              style={
                {
                  left: `${d.left}%`,
                  height: d.size,
                  opacity: d.opacity,
                  animationDuration: `${d.duration}s`,
                  animationDelay: `${d.delay}s`,
                } as CSSProperties
              }
            />
          ))}
        </div>
      )}
      {flakes > 0 && (
        <div className="weather-fx__snow">
          {FLAKES.slice(0, flakes).map((f, i) => (
            <i
              key={i}
              style={
                {
                  left: `${f.left}%`,
                  width: f.size,
                  height: f.size,
                  opacity: f.opacity,
                  animationDuration: `${f.duration}s`,
                  animationDelay: `${f.delay}s`,
                } as CSSProperties
              }
            />
          ))}
        </div>
      )}
      {flash > 0 && <div key={flash} className="weather-fx__flash" />}
    </div>
  );
}
