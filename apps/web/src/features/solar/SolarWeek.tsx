import type { SolarDay } from '@thuis/shared';
import { useT } from '../../i18n';
import { dateFormat, formatNumber } from '../../lib/format';
import { formatEnergy } from './model';

/** Production per day as bars, today last; `height` is the tallest bar's. */
export function SolarWeek({ days, height = 48 }: { days: SolarDay[]; height?: number }) {
  const t = useT();
  const max = Math.max(0.1, ...days.map((d) => d.kwh ?? 0));
  return (
    <ol className="solar__week" aria-label={t('solar.week')}>
      {days.map((d, i) => {
        const date = new Date(d.start);
        const value = d.kwh === null ? t('solar.noData') : formatEnergy(d.kwh);
        const text = t('solar.day', {
          day: dateFormat({ weekday: 'long', day: 'numeric', month: 'long' }).format(date),
          value: d.partial && d.kwh !== null ? t('solar.partial', { value }) : value,
        });
        const classes = ['solar__day', i === days.length - 1 && 'is-today', d.partial && 'is-partial'].filter(Boolean).join(' ');
        return (
          <li key={d.start} className={classes} title={text}>
            <span className="sr-only">{text}</span>
            <span className="solar__track" style={{ height: `${height + 18}px` }} aria-hidden="true">
              <span className="solar__value tabular">{d.kwh === null ? '–' : formatNumber(d.kwh)}</span>
              <span className="solar__bar" style={{ height: `${((d.kwh ?? 0) / max) * height}px` }} />
            </span>
            <span className="solar__weekday" aria-hidden="true">
              {dateFormat({ weekday: 'short' }).format(date)}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
