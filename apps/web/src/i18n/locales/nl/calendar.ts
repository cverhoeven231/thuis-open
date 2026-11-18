// Namespace 'calendar' (Dutch). Same keys as ../en/calendar.ts.
import type en from '../en/calendar';
import type { Messages } from '../../index';

const nl: Messages<typeof en> = {
  title: 'Agenda',
  today: 'Vandaag',
  tomorrow: 'Morgen',
  allDay: 'Hele dag',
  dayOf: '({day} van {days})',
  from: 'vanaf {time}',
  until: 'tot {time}',
  nothingPlanned: 'Niets gepland',
  unavailable: 'Agenda niet beschikbaar',
  widget: {
    open: 'Agenda openen',
    unavailable: 'Agenda niet beschikbaar.',
    nothingMore: 'Niets meer gepland',
    onlyStill: 'Alleen nog {names}',
    only: 'Alleen {names}',
  },
  screen: {
    previousWeek: 'Vorige week',
    nextWeek: 'Volgende week',
    week: 'Week {week}',
    showCalendars: 'Agenda’s tonen',
    simulated: 'Demo: gesimuleerde agenda’s.',
    partlyRead: 'Niet alles kon worden gelezen',
    allDay: 'hele dag',
    showLess: 'Minder tonen',
  },
};

export default nl;
