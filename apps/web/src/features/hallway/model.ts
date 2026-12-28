import type { SessionInfo } from '@thuis/shared';
import { t } from '../../i18n';
import { dateFormat, formatTime } from '../../lib/format';

/** The hallway screen is the same app at `?view=hallway`, so a small screen can start straight into it. */
export const HALLWAY_QUERY = '?view=hallway';

export function isHallwayView(search: string): boolean {
  return new URLSearchParams(search).get('view') === 'hallway';
}

/**
 * The address to open on the screen itself. Inside Home Assistant the page's
 * own address is a temporary one (ingress), so there it's Thuis' own port.
 */
export function hallwayUrl(baseUri: string, session: Pick<SessionInfo, 'ingress'> | null): string {
  const url = new URL(baseUri);
  return session?.ingress ? `http://${url.hostname}:8099/${HALLWAY_QUERY}` : new URL(`./${HALLWAY_QUERY}`, url).toString();
}

/** "since 14:02", or with the date when that was not today; null when not known. */
export function sinceText(iso: string | null, now: Date): string | null {
  const at = new Date(iso ?? NaN);
  if (Number.isNaN(at.valueOf())) return null;
  const today = at.toDateString() === now.toDateString();
  return t('hallway.since', { time: today ? formatTime(at) : `${dateFormat({ day: 'numeric', month: 'short' }).format(at)} ${formatTime(at)}` });
}

/** Columns for the tiles on a wide screen: one row up to three people, then two rows. */
export function tileColumns(people: number): number {
  return people <= 3 ? Math.max(1, people) : Math.ceil(people / 2);
}
