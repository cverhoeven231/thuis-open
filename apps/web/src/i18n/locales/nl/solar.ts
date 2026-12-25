// Namespace 'solar' (Dutch). Same keys as ../en/solar.ts.
import type en from '../en/solar';
import type { Messages } from '../../index';

const nl: Messages<typeof en> = {
  title: 'Zonnepanelen',
  now: 'nu',
  today: 'Vandaag',
  todaySince: 'Vandaag, sinds {time}',
  total: 'In totaal',
  unavailable: 'Niet beschikbaar',
  week: 'Opbrengst per dag',
  weekUnit: 'In kWh.',
  day: '{day}: {value}',
  partial: '{value}, onvolledig',
  noData: 'niet gemeten',
  lastDays: 'Laatste 7 dagen',
  lastDaysPartial: 'Laatste 7 dagen, onvolledig',
  panels: 'Per paneel',
  panelsHint: 'Wat elk paneel het laatst doorgaf.',
};

export default nl;
