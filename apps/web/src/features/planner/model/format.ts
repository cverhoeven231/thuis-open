/**
 * Lengths and areas as people type and read them. Dutch writes "3,5" and
 * English "3.5"; both are accepted everywhere, whatever the language, and a
 * unit may follow ("350 cm", "3.5 m").
 */

/** Metres from typed text; null when it isn't a positive length. */
export function parseLength(text: string): number | null {
  const m = text
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '')
    .match(/^(\d+(?:[.,]\d*)?|[.,]\d+)(mm|cm|m)?$/);
  if (!m) return null;
  const value = Number(m[1]!.replace(',', '.'));
  if (!Number.isFinite(value)) return null;
  const unit = m[2] ?? 'm';
  const metres = unit === 'mm' ? value / 1000 : unit === 'cm' ? value / 100 : value;
  return metres > 0 ? metres : null;
}

/** A plain number from typed text (degrees, metres that may be 0 or negative). */
export function parseNumber(text: string): number | null {
  const cleaned = text.trim().replace(/\s+/g, '').replace(/(m|°)$/i, '').replace(',', '.');
  if (!/^[-+]?(\d+(\.\d*)?|\.\d+)$/.test(cleaned)) return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

const formats = new Map<string, Intl.NumberFormat>();

function numberFormat(locale: string, min: number, max: number): Intl.NumberFormat {
  const key = `${locale}|${min}|${max}`;
  let f = formats.get(key);
  if (!f) formats.set(key, (f = new Intl.NumberFormat(locale, { minimumFractionDigits: min, maximumFractionDigits: max, useGrouping: false })));
  return f;
}

/** "3,45 m" / "3.45 m": centimetre precision, trailing zeros dropped. */
export function formatLength(metres: number, locale: string): string {
  return `${numberFormat(locale, 0, 2).format(Math.round(metres * 100) / 100)} m`;
}

/** The number only, for inputs: "3,45" / "3.45". */
export function formatLengthValue(metres: number, locale: string, digits = 2): string {
  return numberFormat(locale, 0, digits).format(Math.round(metres * 10 ** digits) / 10 ** digits).replace(/\s/g, '');
}

/** "12,4 m²" */
export function formatArea(m2: number, locale: string): string {
  return `${numberFormat(locale, 0, 1).format(Math.round(m2 * 10) / 10)} m²`;
}

/** Wall thickness in centimetres, the way builders say it: "30 cm". */
export function formatCentimetres(metres: number, locale: string): string {
  return `${numberFormat(locale, 0, 1).format(Math.round(metres * 1000) / 10)} cm`;
}
