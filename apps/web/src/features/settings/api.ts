import type {
  CalendarEvents,
  DeviceSession,
  DiscoveryResult,
  HistoryInsights,
  HistoryStatus,
  HistorySummary,
  InsightStep,
  Mapping,
  PresencePerson,
  PresenceSetup,
  PresenceState,
  RadarFrames,
  RainForecast,
  RemoteStatus,
  EnergyPeriod,
  EnergyReport,
  SolarProduction,
  VacuumMapCalibration,
  VacuumMapStatus,
  WeatherForecast,
} from '@thuis/shared';
import { t } from '../../i18n';
import { getState } from '../../state/store';

/** An HTTP error from the Thuis server; status 0 when the server couldn't be reached at all. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

/**
 * What went wrong, in the current language: the common cases (offline, not
 * signed in, only at home) in our own words, otherwise the server's message.
 */
export function apiErrorText(error: unknown): string {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return t('errors.http.offline');
  if (error instanceof ApiError) {
    if (error.status === 0) return t('errors.http.unreachable');
    if (error.status === 401) return t('errors.http.unauthorized');
    if (error.status === 403 && getState().session?.remote) return t('errors.http.homeOnly');
    return error.message || t('errors.http.unknown');
  }
  return error instanceof Error && error.message ? error.message : t('errors.http.unknown');
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      credentials: 'same-origin',
      cache: 'no-store',
      ...init,
      headers: { ...(init?.body ? { 'Content-Type': 'application/json' } : {}), ...init?.headers },
    });
  } catch {
    throw new ApiError(0, t('errors.http.unreachable'));
  }
  const text = await res.text();
  const body = text ? JSON.parse(text) : undefined;
  if (!res.ok) throw new ApiError(res.status, body?.message ?? body?.error ?? `HTTP ${res.status}`, body);
  return body as T;
}

export const api = {
  discovery: () => call<DiscoveryResult>('api/discovery'),
  saveMapping: (mapping: Mapping) => call<Mapping>('api/mapping', { method: 'PUT', body: JSON.stringify(mapping) }),
  presence: () => call<PresenceSetup>('api/presence'),
  savePresence: (people: PresencePerson[]) => call<PresenceSetup>('api/presence', { method: 'PUT', body: JSON.stringify({ people }) }),
  setPresence: (id: string, home: boolean) =>
    call<PresenceState[]>(`api/presence/${encodeURIComponent(id)}`, { method: 'POST', body: JSON.stringify({ home }) }),
  everyoneAway: () => call<PresenceState[]>('api/presence/away', { method: 'POST', body: '{}' }),
  sessions: () => call<DeviceSession[]>('api/sessions'),
  revokeSession: (id: string) => call<unknown>(`api/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  logout: () => call<unknown>('api/logout', { method: 'POST', body: '{}' }),
  reconnect: () => call<unknown>('api/ha/reconnect', { method: 'POST', body: '{}' }),
  remote: () => call<RemoteStatus>('api/remote'),
  calendarEvents: (from: Date, to: Date) =>
    call<CalendarEvents>(`api/calendar/events?${new URLSearchParams({ from: from.toISOString(), to: to.toISOString() })}`),
  signOutRemote: () => call<{ ok: true; count: number }>('api/remote/sessions', { method: 'DELETE' }),
  weatherForecast: () => call<WeatherForecast>('api/weather/forecast'),
  rain: () => call<RainForecast>('api/weather/rain'),
  radarFrames: () => call<RadarFrames>('api/weather/radar/frames'),
  historyStatus: () => call<HistoryStatus>('api/history/status'),
  energy: (period: EnergyPeriod, date: string) => call<EnergyReport>(`api/energy?${new URLSearchParams({ period, date })}`),
  solar: () => call<SolarProduction>(`api/history/solar?${new URLSearchParams({ tz: Intl.DateTimeFormat().resolvedOptions().timeZone })}`),
  historySummary: (days: number) => call<HistorySummary>(`api/history/summary?days=${days}`),
  historyInsights: (q: { from: number; to: number; bucket: InsightStep; resolution: InsightStep; tz: string }) =>
    call<HistoryInsights>(`api/history/insights?${new URLSearchParams({ ...q, from: String(q.from), to: String(q.to) })}`),
  vacuumMap: () => call<VacuumMapStatus>('api/vacuum/map'),
  saveVacuumMap: (calibration: VacuumMapCalibration) => call<VacuumMapStatus>('api/vacuum/map', { method: 'PUT', body: JSON.stringify(calibration) }),
  resetVacuumMap: () => call<VacuumMapStatus>('api/vacuum/map', { method: 'DELETE' }),
  demoFault: (fault: 'none' | 'disconnect' | 'command_failures') =>
    call<unknown>('api/demo/fault', { method: 'POST', body: JSON.stringify({ fault }) }),
};
