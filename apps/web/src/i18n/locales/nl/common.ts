// Namespace 'common' (Dutch). Same keys as ../en/common.ts.
import type en from '../en/common';
import type { Messages } from '../../index';

const nl: Messages<typeof en> = {
  save: 'Bewaren',
  cancel: 'Annuleren',
  close: 'Sluiten',
  done: 'Klaar',
  back: 'Terug',
  delete: 'Verwijderen',
  edit: 'Wijzigen',
  add: 'Toevoegen',
  rename: 'Naam wijzigen',
  retry: 'Opnieuw proberen',
  undo: 'Ongedaan maken',
  redo: 'Opnieuw',
  on: 'Aan',
  off: 'Uit',
  yes: 'Ja',
  no: 'Nee',
  loading: 'Laden…',
  saving: 'Bewaren…',
  saved: 'Bewaard',
  unknown: 'Onbekend',
  none: 'Geen',
  room: 'Kamer',
  rooms: 'Kamers',
  floor: 'Verdieping',
  floors: 'Verdiepingen',
  wholeHome: 'Hele woning',
  noRoom: 'Geen kamer',
  settings: 'Instellingen',
  demo: 'Demo',
  simulated: 'Gesimuleerd',
};

export default nl;
