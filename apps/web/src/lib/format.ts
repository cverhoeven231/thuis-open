/**
 * Numbers, dates and durations in the current language (see i18n). The Intl
 * formatters are made once per locale and options, and remade only when the
 * language changes.
 */
import { currentLocale, t } from '../i18n';

const dateFormats = new Map<string, Intl.DateTimeFormat>();
const numberFormats = new Map<string, Intl.NumberFormat>();

/** An Intl.DateTimeFormat for the current language (cached per locale and options). */
export function dateFormat(options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const locale = currentLocale();
  const key = `${locale}|${JSON.stringify(options)}`;
  let fmt = dateFormats.get(key);
  if (!fmt) dateFormats.set(key, (fmt = new Intl.DateTimeFormat(locale, options)));
  return fmt;
}

/** An Intl.NumberFormat for the current language (cached per locale and options). */
export function numberFormat(options: Intl.NumberFormatOptions = {}): Intl.NumberFormat {
  const locale = currentLocale();
  const key = `${locale}|${JSON.stringify(options)}`;
  let fmt = numberFormats.get(key);
  if (!fmt) numberFormats.set(key, (fmt = new Intl.NumberFormat(locale, options)));
  return fmt;
}

const ONE_DECIMAL: Intl.NumberFormatOptions = { minimumFractionDigits: 1, maximumFractionDigits: 1 };
const NO_DECIMAL: Intl.NumberFormatOptions = { maximumFractionDigits: 0 };
const CLOCK_24: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit' };
const CLOCK_12: Intl.DateTimeFormatOptions = { hour: 'numeric', minute: '2-digit' };
const DATE: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long' };
const SHORT_DATE: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' };

/** 21.4 → "21.4" (English) or "21,4" (Dutch) */
export function formatNumber(value: number, decimals = 1): string {
  return numberFormat(decimals === 0 ? NO_DECIMAL : ONE_DECIMAL).format(value);
}

/** 21.4 → "21.4°" */
export function formatTemp(value: number | null | undefined, decimals = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '–';
  return `${formatNumber(value, decimals)}°`;
}

export function formatPercent(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '–';
  return `${numberFormat(NO_DECIMAL).format(value)}%`;
}

/**
 * Hour and minute options for the current language: "09:05" on a 24-hour
 * clock, "9:05 AM" on a 12-hour one. Spread into other date options.
 */
export function clockOptions(): Intl.DateTimeFormatOptions {
  return dateFormat({ hour: 'numeric' }).resolvedOptions().hour12 ? CLOCK_12 : CLOCK_24;
}

export function formatTime(date: Date): string {
  return dateFormat(clockOptions()).format(date);
}

export function formatDate(date: Date): string {
  const s = dateFormat(DATE).format(date);
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function greeting(date: Date): string {
  const h = date.getHours();
  if (h < 6) return t('time.greeting.night');
  if (h < 12) return t('time.greeting.morning');
  if (h < 18) return t('time.greeting.afternoon');
  return t('time.greeting.evening');
}

/** "just now", "4 min ago", "at 14:02", "12 Oct 09:14" */
export function formatSince(iso: string | number | null | undefined, now = Date.now()): string {
  if (iso === null || iso === undefined) return t('time.unknown');
  const ts = typeof iso === 'number' ? iso : Date.parse(iso);
  if (!Number.isFinite(ts)) return t('time.unknown');
  const diff = Math.max(0, now - ts);
  const min = Math.round(diff / 60000);
  if (diff < 45_000) return t('time.justNow');
  if (min < 60) return t('time.minutesAgo', { count: min });
  const d = new Date(ts);
  const sameDay = new Date(now).toDateString() === d.toDateString();
  return sameDay ? t('time.atTime', { time: formatTime(d) }) : `${dateFormat(SHORT_DATE).format(d)} ${formatTime(d)}`;
}

/** Hours as words: "0 hours", "30 min", "2.5 hours", "12 hours" (one decimal under ten hours). */
export function formatHours(h: number): string {
  if (h > 0 && h < 1) return t('time.minutes', { n: Math.round(h * 60) });
  const value = Math.max(0, h);
  return t('time.hours', { count: value, n: formatNumber(value, value > 0 && value < 10 ? 1 : 0) });
}

/** seconds → "3:07" */
export function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds < 0) return '–:––';
  const s = Math.floor(seconds);
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m % 60).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/** The days of the week from Monday, in the current language ("Mon" … or "maandag" …). */
export function weekdayNames(style: 'short' | 'long' = 'short'): string[] {
  const fmt = dateFormat({ weekday: style });
  // 1 January 2024 was a Monday.
  return Array.from({ length: 7 }, (_, i) => fmt.format(new Date(2024, 0, 1 + i)));
}

/** The decimal separator of the current language ("." or ","). */
export function decimalSeparator(): string {
  return numberFormat(ONE_DECIMAL).formatToParts(1.5).find((p) => p.type === 'decimal')?.value ?? '.';
}
