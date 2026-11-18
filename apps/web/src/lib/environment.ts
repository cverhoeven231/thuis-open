import { useEffect, useState, useSyncExternalStore } from 'react';
import { create } from 'zustand';
import { usePrefs, useUi } from '../state/ui';
import { atMinutes } from './sky';
import { DEFAULT_SITE, isDaytime, nextSunChange } from './sun';

export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (cb) => {
      const mql = window.matchMedia(query);
      mql.addEventListener('change', cb);
      return () => mql.removeEventListener('change', cb);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

export type LayoutMode = 'wide' | 'tablet-portrait' | 'phone';

/** Layout adapts structurally (not just scaled) between tablet landscape, tablet portrait and phone. */
export function useLayoutMode(): LayoutMode {
  const wide = useMediaQuery('(min-width: 1000px) and (min-aspect-ratio: 5/4)');
  const tablet = useMediaQuery('(min-width: 700px)');
  return wide ? 'wide' : tablet ? 'tablet-portrait' : 'phone';
}

export function useReducedMotionPref(): boolean {
  return useMediaQuery('(prefers-reduced-motion: reduce)');
}

export function useDocumentVisible(): boolean {
  return useSyncExternalStore(
    (cb) => {
      document.addEventListener('visibilitychange', cb);
      return () => document.removeEventListener('visibilitychange', cb);
    },
    () => document.visibilityState === 'visible',
    () => true,
  );
}

export function useNow(intervalMs = 1000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    // Align ticks to the interval boundary so the clock flips on the minute.
    let timer: number;
    const tick = () => {
      setNow(new Date());
      timer = window.setTimeout(tick, intervalMs - (Date.now() % intervalMs) + 20);
    };
    timer = window.setTimeout(tick, intervalMs - (Date.now() % intervalMs) + 20);
    return () => window.clearTimeout(timer);
  }, [intervalMs]);
  return now;
}

type Theme = 'light' | 'dark';

const HOUR_MS = 3_600_000;
const THEME_COLOR: Record<Theme, string> = { light: '#f5f5f7', dark: '#000000' };

function resolveTheme(now: Date): Theme {
  const { theme, site } = usePrefs.getState();
  if (theme !== 'auto') return theme;
  // A preview of another time of day shows it with that time's theme.
  const previewMinutes = useUi.getState().skyPreview?.minutes ?? null;
  return isDaytime(previewMinutes !== null ? atMinutes(now, previewMinutes) : now, site ?? DEFAULT_SITE) ? 'light' : 'dark';
}

const useTheme = create<{ theme: Theme }>(() => ({ theme: resolveTheme(new Date()) }));
if (typeof document !== 'undefined') document.documentElement.dataset.theme = useTheme.getState().theme;

export function useResolvedTheme(): Theme {
  return useTheme((s) => s.theme);
}

function applyTheme(theme: Theme, animate: boolean) {
  const root = document.documentElement;
  if (root.dataset.theme === theme) return;
  if (animate && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    // A slow cross-fade of colours, only during the switch itself.
    root.classList.add('theme-fade');
    window.setTimeout(() => root.classList.remove('theme-fade'), 1400);
  }
  root.dataset.theme = theme;
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', THEME_COLOR[theme]));
  useTheme.setState({ theme });
}

/**
 * Applies the theme to the document. In 'auto' it follows the sun at home:
 * a timer fires at the next sunrise/sunset, and waking the tablet re-checks
 * (timers don't run while it sleeps).
 */
export function useThemeEffect() {
  const pref = usePrefs((s) => s.theme);
  const latitude = usePrefs((s) => s.site?.latitude);
  const longitude = usePrefs((s) => s.site?.longitude);
  const previewMinutes = useUi((s) => s.skyPreview?.minutes ?? null);
  useEffect(() => {
    let timer: number | undefined;
    const update = () => {
      window.clearTimeout(timer);
      const now = new Date();
      applyTheme(resolveTheme(now), true);
      if (pref !== 'auto') return;
      const next = nextSunChange(now, usePrefs.getState().site ?? DEFAULT_SITE);
      const delay = next ? next.valueOf() - now.valueOf() + 1000 : HOUR_MS;
      timer = window.setTimeout(update, Math.min(Math.max(delay, 1000), HOUR_MS));
    };
    update();
    const onVisible = () => {
      if (document.visibilityState === 'visible') update();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [pref, latitude, longitude, previewMinutes]);
}

export function isStandalone(): boolean {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export function wakeLockSupported(): boolean {
  return 'wakeLock' in navigator;
}

/**
 * Optional "keep screen on" for a wall-mounted tablet. A web app can only hold
 * the lock while it is visible; it cannot wake a sleeping tablet. iPadOS
 * Auto-Lock / Guided Access settings are the reliable way to keep it on.
 */
export function useWakeLockEffect() {
  const keepAwake = usePrefs((s) => s.keepAwake);
  const visible = useDocumentVisible();
  useEffect(() => {
    if (!keepAwake || !visible || !wakeLockSupported()) return;
    let sentinel: WakeLockSentinel | null = null;
    let cancelled = false;
    navigator.wakeLock
      .request('screen')
      .then((s) => {
        if (cancelled) void s.release();
        else sentinel = s;
      })
      .catch(() => {
        // Denied (e.g. low power mode). The settings screen explains the alternatives.
      });
    return () => {
      cancelled = true;
      void sentinel?.release();
    };
  }, [keepAwake, visible]);
}

export function webglAvailable(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return !!(canvas.getContext('webgl2') || canvas.getContext('webgl'));
  } catch {
    return false;
  }
}
