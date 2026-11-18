import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useState } from 'react';
import { PillSlider } from '../../../components/PillSlider';
import { Chip, IconButton } from '../../../components/ui';
import { useT, type TKey } from '../../../i18n';
import { useLayoutMode, useNow, useReducedMotionPref } from '../../../lib/environment';
import { ENTER, EXIT } from '../../../lib/motion';
import { atMinutes, phaseOf, type DayPhase } from '../../../lib/sky';
import { DEFAULT_SITE, sunPosition } from '../../../lib/sun';
import { conditionLabel, type WeatherCondition } from '../../../lib/weather';
import { useSky, useWeather } from '../../../state/hooks';
import { usePrefs, useUi } from '../../../state/ui';
import { useScene } from '../three/sceneStore';

const CONDITIONS: WeatherCondition[] = ['sunny', 'partlycloudy', 'cloudy', 'rainy', 'pouring', 'snowy', 'fog', 'lightning-rainy'];

const PHASE_LABEL: Record<DayPhase, TKey> = {
  dawn: 'scene.skyLab.phase.dawn',
  day: 'scene.skyLab.phase.day',
  dusk: 'scene.skyLab.phase.dusk',
  night: 'scene.skyLab.phase.night',
};
const COMPASS: TKey[] = [
  'scene.skyLab.direction.n',
  'scene.skyLab.direction.ne',
  'scene.skyLab.direction.e',
  'scene.skyLab.direction.se',
  'scene.skyLab.direction.s',
  'scene.skyLab.direction.sw',
  'scene.skyLab.direction.w',
  'scene.skyLab.direction.nw',
];

/** "Play the day": one hour of sky per second, in steps of a few minutes. */
const PLAY_STEP_MS = 50;
const PLAY_MINUTES_PER_STEP = 3;

const pad = (n: number) => String(n).padStart(2, '0');
const clock = (minutes: number) => `${pad(Math.floor(minutes / 60) % 24)}:${pad(Math.floor(minutes % 60))}`;
const minutesOf = (d: Date) => d.getHours() * 60 + d.getMinutes();

/** The slider track: today's sky from midnight to midnight (night, twilight, day), from the sun at home. */
function dayGradient(now: Date, latitude: number, longitude: number): string {
  const stops: string[] = [];
  for (let m = 0; m <= 1440; m += 30) {
    const { altitude, azimuth } = sunPosition(atMinutes(now, m), { latitude, longitude });
    const phase = phaseOf({ altitude, azimuth });
    const color = phase === 'night' ? '#2a3046' : phase === 'day' ? '#cfe0f2' : phase === 'dawn' ? '#f1c6b8' : '#f3c79c';
    stops.push(`${color} ${((m / 1440) * 100).toFixed(1)}%`);
  }
  return `linear-gradient(to right, ${stops.join(', ')})`;
}

/**
 * "Try the surroundings": try the 3D surroundings at any time of day and in any
 * weather, on this screen only. Floats in the free part of the screen so the
 * model stays in view; closing it returns to the real time and weather.
 */
export function SkyLab() {
  const open = useUi((s) => s.skyLabOpen);
  const ambience = usePrefs((s) => s.ambience);
  return <AnimatePresence>{open && ambience && <SkyLabPanel key="sky-lab" />}</AnimatePresence>;
}

function SkyLabPanel() {
  const t = useT();
  const preview = useUi((s) => s.skyPreview);
  const setPreview = useUi((s) => s.setSkyPreview);
  const setOpen = useUi((s) => s.setSkyLabOpen);
  const insets = useScene((s) => s.insets);
  const latitude = usePrefs((s) => s.site?.latitude ?? DEFAULT_SITE.latitude);
  const longitude = usePrefs((s) => s.site?.longitude ?? DEFAULT_SITE.longitude);
  const reduced = useReducedMotionPref();
  const layout = useLayoutMode();
  const weather = useWeather();
  const sky = useSky();
  const now = useNow(60_000);
  const [playing, setPlaying] = useState(false);
  const minutes = preview?.minutes ?? minutesOf(now);
  const condition = preview?.condition ?? null;
  const track = useMemo(() => dayGradient(now, latitude, longitude), [now, latitude, longitude]);

  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => {
      const current = useUi.getState().skyPreview;
      const from = current?.minutes ?? minutesOf(new Date());
      setPreview({ minutes: (from + PLAY_MINUTES_PER_STEP) % 1440, condition: current?.condition ?? null });
    }, PLAY_STEP_MS);
    return () => window.clearInterval(timer);
  }, [playing, setPreview]);

  const setMinutes = (m: number) => setPreview({ minutes: m, condition });
  const altitude = Math.round(sky.sun.altitude);
  const where = t(COMPASS[Math.round(sky.sun.azimuth / 45) % 8]!);

  return (
    <motion.section
      className="sky-lab"
      aria-label={t('scene.skyLab.title')}
      style={
        // In the free area next to the widgets; on phones (where that's a strip at the top) above the tab bar instead.
        layout === 'phone'
          ? { left: 10, right: 10, bottom: 'calc(var(--safe-bottom) + 84px)' }
          : { left: insets.left, bottom: insets.bottom, width: `min(460px, calc(100vw - ${insets.left + insets.right}px))` }
      }
      initial={reduced ? { opacity: 0 } : { opacity: 0, transform: 'translateY(8px)' }}
      animate={{ opacity: 1, transform: 'translateY(0px)', transition: ENTER }}
      exit={reduced ? { opacity: 0, transition: EXIT } : { opacity: 0, transform: 'translateY(8px)', transition: EXIT }}
    >
      <header className="sky-lab__head">
        <div>
          <h2 className="sky-lab__title">{t('scene.skyLab.title')}</h2>
          <p className="sky-lab__sub">{t('scene.skyLab.sub')}</p>
        </div>
        <IconButton icon="close" label={t('common.close')} variant="ghost" size="sm" onClick={() => setOpen(false)} />
      </header>

      <div className="sky-lab__row">
        <span className="sky-lab__label">{t('scene.skyLab.time')}</span>
        <span className="sky-lab__time tabular">{clock(minutes)}</span>
        <span className="sky-lab__sun">
          {t(altitude >= 0 ? 'scene.skyLab.sunAbove' : 'scene.skyLab.sunBelow', {
            degrees: Math.abs(altitude),
            direction: where,
            phase: t(PHASE_LABEL[sky.phase]),
          })}
        </span>
      </div>
      <div className="sky-lab__slider">
        <PillSlider
          value={Math.round(minutes)}
          min={0}
          max={1439}
          step={5}
          label={t('scene.skyLab.timeOfDay')}
          valueText={clock(minutes)}
          variant="thumb"
          track={track}
          onChange={(m) => {
            setPlaying(false);
            setMinutes(m);
          }}
          onCommit={setMinutes}
        />
      </div>
      <div className="sky-lab__actions">
        <Chip icon={playing ? 'pause' : 'play'} selected={playing} onClick={() => setPlaying((p) => !p)}>
          {playing ? t('scene.skyLab.pause') : t('scene.skyLab.play')}
        </Chip>
        <Chip
          selected={preview?.minutes == null}
          onClick={() => {
            setPlaying(false);
            setPreview({ minutes: null, condition });
          }}
        >
          {t('scene.skyLab.now')}
        </Chip>
      </div>

      <div className="sky-lab__row">
        <span className="sky-lab__label">{t('scene.skyLab.weather')}</span>
      </div>
      <div className="chip-row" role="group" aria-label={t('scene.skyLab.weather')}>
        <Chip selected={!condition} onClick={() => setPreview({ minutes: preview?.minutes ?? null, condition: null })}>
          {weather?.condition
            ? t('scene.skyLab.real', { condition: conditionLabel(weather.condition, weather.cloudCoverage).toLowerCase() })
            : t('scene.skyLab.realWeather')}
        </Chip>
        {CONDITIONS.map((c) => (
          <Chip key={c} selected={condition === c} onClick={() => setPreview({ minutes: preview?.minutes ?? null, condition: c })}>
            {conditionLabel(c)}
          </Chip>
        ))}
      </div>
    </motion.section>
  );
}
