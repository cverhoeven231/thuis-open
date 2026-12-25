import type { SolarProduction } from '@thuis/shared';
import { useEffect, useState } from 'react';
import { api } from '../settings/api';

const REFRESH_MS = 2 * 60_000;

/** Production per day while there is a counter to read; keeps the last answer when the server can't be reached. */
export function useSolar(enabled: boolean): SolarProduction | null {
  const [data, setData] = useState<SolarProduction | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let gone = false;
    const load = () => {
      if (document.visibilityState !== 'visible') return;
      api.solar().then(
        (d) => !gone && setData(d),
        () => undefined,
      );
    };
    load();
    const timer = window.setInterval(load, REFRESH_MS);
    document.addEventListener('visibilitychange', load);
    return () => {
      gone = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', load);
    };
  }, [enabled]);
  return enabled ? data : null;
}
