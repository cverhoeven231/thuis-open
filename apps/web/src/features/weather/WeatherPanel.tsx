import type { ForecastStep, RainForecast, WeatherForecast } from '@thuis/shared';
import { useEffect, useState } from 'react';
import { Icon } from '../../components/Icon';
import { IconButton } from '../../components/ui';
import { dateFormat, formatNumber, formatPercent, formatTemp } from '../../lib/format';
import { DEFAULT_SITE, isDaytime } from '../../lib/sun';
import { conditionIcon, conditionLabel, hasRainRadar, isWeatherCondition, rainSummary, windFrom } from '../../lib/weather';
import { t as translate, useT } from '../../i18n';
import { useMode, useWeather } from '../../state/hooks';
import { usePrefs, useUi } from '../../state/ui';
import { api, ApiError } from '../settings/api';
import { RadarMap } from './RadarMap';

/** Refresh while open: Buienradar updates every 5 minutes. */
const REFRESH_MS = 5 * 60_000;

type Load<T> = { status: 'idle' } | { status: 'loading' } | { status: 'ok'; data: T } | { status: 'error'; message: string };

/** Loads and refreshes while mounted; `null` loads nothing. */
function useLoad<T>(fetcher: (() => Promise<T>) | null): Load<T> {
  const [state, setState] = useState<Load<T>>({ status: fetcher ? 'loading' : 'idle' });
  useEffect(() => {
    if (!fetcher) {
      setState({ status: 'idle' });
      return;
    }
    let alive = true;
    const run = () =>
      fetcher().then(
        (data) => alive && setState({ status: 'ok', data }),
        (error: unknown) =>
          alive &&
          setState((s) => (s.status === 'ok' ? s : { status: 'error', message: error instanceof ApiError ? error.message : translate('weather.panel.unavailable') })),
      );
    void run();
    const timer = window.setInterval(run, REFRESH_MS);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [fetcher]);
  return state;
}

/** Just the hour: "14" (or "2 PM" where the locale uses a 12-hour clock). */
function hourLabel(date: Date): string {
  return dateFormat({ hour: 'numeric' })
    .formatToParts(date)
    .filter((p) => p.type === 'hour' || p.type === 'dayPeriod')
    .map((p) => p.value)
    .join(' ');
}

function dayLabel(iso: string, index: number): string {
  if (index === 0) return translate('weather.panel.today');
  if (index === 1) return translate('weather.panel.tomorrow');
  const s = dateFormat({ weekday: 'short' }).format(new Date(iso)).replace('.', '');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * Weather details, opened from the outside temperature: now, rain for the next
 * two hours and the radar map (Buienradar, only for homes in the Netherlands
 * and Belgium, which it covers), the coming hours and days (Home Assistant's
 * forecast). Only what the sources report; nothing is filled in.
 */
export function WeatherPanel({ onClose, inSheet }: { onClose: () => void; inSheet?: boolean }) {
  const t = useT();
  const weather = useWeather();
  const mode = useMode();
  const section = useUi((s) => s.section);
  const radar = hasRainRadar(usePrefs((s) => s.site));
  const forecast = useLoad(api.weatherForecast);
  const rain = useLoad(radar ? api.rain : null);
  const latitude = usePrefs((s) => s.site?.latitude ?? DEFAULT_SITE.latitude);
  const longitude = usePrefs((s) => s.site?.longitude ?? DEFAULT_SITE.longitude);
  const site = { latitude, longitude };
  const now = new Date();
  const condition = weather?.condition ?? null;

  return (
    <article className="weather-panel" aria-labelledby="weather-title">
      <header className="room-panel__header">
        {inSheet ? (
          <span />
        ) : (
          <button type="button" className="back-btn" onClick={onClose}>
            <Icon name="chevronLeft" size={20} />
            {section === 'overview' ? t('room.backToOverview') : t('common.back')}
          </button>
        )}
        {inSheet && <IconButton icon="close" label={t('common.close')} variant="filled" onClick={onClose} />}
      </header>

      <section className="weather-now">
        <h1 id="weather-title" className="weather-now__title">
          {t('weather.title')}
        </h1>
        {weather && weather.temperature !== null ? (
          <div className="weather-now__main">
            {condition && <Icon name={conditionIcon(condition, isDaytime(now, site))} size={56} className="weather-now__icon" />}
            <div>
              <div className="weather-now__temp tabular">{formatTemp(weather.temperature, 0)}</div>
              {condition && <div className="weather-now__condition">{conditionLabel(condition, weather.cloudCoverage)}</div>}
            </div>
          </div>
        ) : (
          <p className="weather-panel__note">{t('weather.panel.noCurrent')}</p>
        )}
        {weather && (
          <dl className="weather-now__facts">
            {weather.humidity !== null && (
              <div>
                <dt>{t('weather.panel.humidity')}</dt>
                <dd className="tabular">{formatPercent(weather.humidity)}</dd>
              </div>
            )}
            {weather.windSpeed !== null && (
              <div>
                <dt>{t('weather.panel.wind')}</dt>
                <dd className="tabular">
                  {formatNumber(weather.windSpeed, 0)} {weather.windSpeedUnit === 'km/h' ? t('weather.panel.kmh') : (weather.windSpeedUnit ?? '')}
                  {weather.windBearing !== null && ` ${t('weather.panel.windFrom', { direction: windFrom(weather.windBearing) })}`}
                </dd>
              </div>
            )}
          </dl>
        )}
      </section>

      {radar && (
        <section className="weather-block" aria-labelledby="rain-title">
          <div className="weather-block__head">
            <h2 id="rain-title">{t('weather.panel.rainTitle')}</h2>
            <span className="weather-block__source">{rain.status === 'ok' && rain.data.simulated ? t('common.simulated') : 'Buienradar'}</span>
          </div>
          {rain.status === 'loading' && <p className="weather-panel__note">{t('common.loading')}</p>}
          {rain.status === 'error' && <p className="weather-panel__note">{rain.message}</p>}
          {rain.status === 'ok' && <RainChart forecast={rain.data} />}
          {mode === 'live' ? <RadarMap site={site} /> : <p className="weather-panel__note">{t('weather.panel.radarLiveOnly')}</p>}
        </section>
      )}

      {forecast.status === 'error' && <p className="weather-panel__note">{forecast.message}</p>}
      {forecast.status === 'ok' && forecast.data.hourly.length > 0 && <Hours forecast={forecast.data} site={site} />}
      {forecast.status === 'ok' && forecast.data.daily.length > 0 && <Days forecast={forecast.data} />}

      <p className="weather-panel__sources">
        {mode === 'demo'
          ? t(radar ? 'weather.panel.sourcesDemo' : 'weather.panel.sourcesDemoForecast')
          : t(radar ? 'weather.panel.sources' : 'weather.panel.sourcesForecast')}
      </p>
    </article>
  );
}

/** Buienradar's 5-minute steps as bars; height on a soft log scale so a drizzle still shows. */
function RainChart({ forecast }: { forecast: RainForecast }) {
  const t = useT();
  const steps = forecast.steps.slice(0, 24);
  const max = Math.log10(1 + 10 * 3);
  const height = (mm: number) => (mm <= 0 ? 0 : Math.max(0.06, Math.min(1, Math.log10(1 + mm * 3) / max)));
  return (
    <div className="rain">
      <p className="rain__summary">{rainSummary(steps)}</p>
      <svg className="rain__chart" viewBox={`0 0 ${steps.length * 10} 64`} preserveAspectRatio="none" role="img" aria-label={rainSummary(steps)}>
        {[0.5, 5].map((mm) => (
          <line key={mm} x1="0" x2={steps.length * 10} y1={64 - height(mm) * 60} y2={64 - height(mm) * 60} className="rain__grid" />
        ))}
        {steps.map((s, i) => {
          const h = height(s.mmPerHour) * 60;
          return <rect key={s.time} x={i * 10 + 1} y={64 - h} width="8" height={h} rx="2" className="rain__bar" />;
        })}
      </svg>
      <div className="rain__times" aria-hidden="true">
        {steps.map((s, i) =>
          i % 6 === 0 ? (
            <span key={s.time} style={{ left: `${((i + 0.5) / steps.length) * 100}%` }}>
              {i === 0 ? t('weather.panel.now') : s.time}
            </span>
          ) : null,
        )}
      </div>
    </div>
  );
}

function stepIcon(step: ForecastStep, daytime: boolean) {
  return step.condition && isWeatherCondition(step.condition) ? conditionIcon(step.condition, daytime) : 'cloud';
}

function Hours({ forecast, site }: { forecast: WeatherForecast; site: { latitude: number; longitude: number } }) {
  const from = Date.now() - 30 * 60_000;
  const hours = forecast.hourly.filter((h) => Date.parse(h.datetime) >= from).slice(0, 24);
  const t = useT();
  return (
    <section className="weather-block" aria-labelledby="hours-title">
      <div className="weather-block__head">
        <h2 id="hours-title">{t('weather.panel.hours')}</h2>
      </div>
      <ol className="hours">
        {hours.map((h, i) => {
          const at = new Date(h.datetime);
          return (
            <li key={h.datetime} className="hours__item">
              <span className="hours__time">{i === 0 ? t('weather.panel.now') : hourLabel(at)}</span>
              <Icon name={stepIcon(h, isDaytime(at, site))} size={24} className="hours__icon" />
              <span className="hours__temp tabular">{formatTemp(h.temperature, 0)}</span>
              <span className="hours__rain tabular">{h.precipitation ? `${formatNumber(h.precipitation, 1)} mm` : ''}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** The chance of rain when the source gives one; otherwise (Met.no) the expected amount. */
function dayRain(d: ForecastStep): string {
  if (d.precipitationProbability !== null) return d.precipitationProbability >= 20 ? formatPercent(d.precipitationProbability) : '';
  return d.precipitation !== null && d.precipitation >= 0.1 ? `${formatNumber(d.precipitation, 1)} mm` : '';
}

function Days({ forecast }: { forecast: WeatherForecast }) {
  const t = useT();
  const days = forecast.daily.slice(0, 7);
  const lows = days.map((d) => d.templow ?? d.temperature ?? 0);
  const highs = days.map((d) => d.temperature ?? 0);
  const min = Math.min(...lows);
  const max = Math.max(...highs);
  const span = Math.max(1, max - min);
  return (
    <section className="weather-block" aria-labelledby="days-title">
      <div className="weather-block__head">
        <h2 id="days-title">{t('weather.panel.days')}</h2>
      </div>
      <ul className="days">
        {days.map((d, i) => {
          const low = d.templow ?? d.temperature;
          return (
            <li key={d.datetime} className="days__row">
              <span className="days__name">{dayLabel(d.datetime, i)}</span>
              <Icon name={stepIcon(d, true)} size={22} className="days__icon" />
              <span className="days__rain tabular">{dayRain(d)}</span>
              <span className="days__low tabular">{formatTemp(low, 0)}</span>
              <span className="days__range" aria-hidden="true">
                <span
                  className="days__range-fill"
                  style={{ left: `${(((low ?? min) - min) / span) * 100}%`, right: `${((max - (d.temperature ?? max)) / span) * 100}%` }}
                />
              </span>
              <span className="days__high tabular">{formatTemp(d.temperature, 0)}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
