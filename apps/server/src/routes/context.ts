import type { Config } from '../config';
import type { HomeService } from '../home';
import type { LoginLimiter } from '../auth/loginLimiter';
import type { SessionStore } from '../auth/sessions';
import type { RelayHub } from '../relay/hub';
import type { HistoryService } from '../history/service';
import type { RadarService } from '../weather/radar';
import type { WeatherService } from '../weather/service';
import type { RemoteAccess } from '../remote/tailscale';
import type { CalendarService } from '../calendar/service';
import type { EnergyService } from '../energy/service';
import type { PresenceService } from '../presence/service';

/** Everything route modules need; created once in buildApp. */
export interface RouteContext {
  config: Config;
  home: HomeService;
  sessions: SessionStore;
  limiter: LoginLimiter;
  hub: RelayHub;
  weather: WeatherService;
  radar: RadarService;
  history: HistoryService;
  remote: RemoteAccess;
  calendar: CalendarService;
  energy: EnergyService;
  presence: PresenceService;
}
