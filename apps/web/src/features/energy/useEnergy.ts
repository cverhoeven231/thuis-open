import type { EnergyPeriod, EnergyReport } from '@thuis/shared';
import { useEffect, useState } from 'react';
import { api, apiErrorText } from '../settings/api';

const REFRESH_MS = 5 * 60_000;

export interface EnergyState {
  report: EnergyReport | null;
  loading: boolean;
  error: string | null;
}

/** Local day as YYYY-MM-DD. */
const dayOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** A period of Home Assistant's Energy dashboard; the last answer stays on screen while another period loads. */
export function useEnergy(period: EnergyPeriod, from: Date): EnergyState {
  const [state, setState] = useState<EnergyState>({ report: null, loading: true, error: null });
  const date = dayOf(from);
  useEffect(() => {
    let gone = false;
    const load = () => {
      if (document.visibilityState !== 'visible') return;
      api.energy(period, date).then(
        (report) => !gone && setState({ report, loading: false, error: null }),
        (error: unknown) => !gone && setState((s) => ({ ...s, loading: false, error: apiErrorText(error) })),
      );
    };
    setState((s) => ({ ...s, loading: true }));
    load();
    const timer = window.setInterval(load, REFRESH_MS);
    document.addEventListener('visibilitychange', load);
    return () => {
      gone = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', load);
    };
  }, [period, date]);
  return state;
}
